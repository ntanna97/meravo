-- Lock test: experiments + experiment_approvals.
-- Proves: tests only come from approved ideas of your own brand; approval is append-only,
-- stamped by the database, needs risks accepted when there are stop warnings, and freezes the
-- plan (even an admin can't change a locked plan); nothing crosses between brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; run_a uuid;
  idea_ok uuid; idea_pending uuid; exp_a uuid; appr_a uuid;
  e record;
  blocked boolean;
  n integer;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Tests Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.hypothesis_runs (org_id, product_id) values (org_a, prod_a) returning id into run_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Tests Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;

    -- Kitchen writes two ideas for A.
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 1, 'Texture demo', 'Texture demo beats review on CTR', 'ctr', 'ok') returning id into idea_ok;
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 2, 'GRWM', 'GRWM beats review', 'engagement_rate', 'ok') returning id into idea_pending;
    blocked := false;
    begin insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days)
      values (org_a, prod_a, idea_ok, 50, 10);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen created a test';

    -- ---- A plans a test ----------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_ok, 'approve');

    blocked := false;
    begin insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days)
      values (org_a, prod_a, idea_pending, 50, 10);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: test made from an idea nobody approved';

    insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days, feasibility)
      values (org_a, prod_a, idea_ok, 10, 5, '{"verdict":"too_small","warnings":[{"level":"stop","message":"too small"}]}')
      returning id into exp_a;
    select * into e from public.experiments where id = exp_a;
    assert e.status = 'draft' and e.code like 'MRV-%' and e.primary_metric = 'ctr', 'FAIL: test not stamped';

    blocked := false;
    begin update public.experiments set status = 'approved' where id = exp_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user set status directly';
    update public.experiments set days = 7 where id = exp_a; -- drafts can change

    -- ---- Approval ------------------------------------------------------------------------------
    blocked := false;
    begin insert into public.experiment_approvals (org_id, experiment_id) values (org_a, exp_a);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: approved without accepting stop warnings';
    blocked := false;
    begin insert into public.experiment_approvals (org_id, experiment_id, accepted_risks, approved_by) values (org_a, exp_a, true, user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval in someone else''s name';

    insert into public.experiment_approvals (org_id, experiment_id, accepted_risks) values (org_a, exp_a, true) returning id into appr_a;
    select * into e from public.experiments where id = exp_a;
    assert e.status = 'approved' and e.approved_by = user_a and e.manifest_hash is not null, 'FAIL: approval did not lock the plan';
    assert (select max_spend_usd from public.experiment_approvals where id = appr_a) = 140, 'FAIL: max spend should be 10 x 7 x 2';
    assert (select manifest_hash from public.experiment_approvals where id = appr_a) = e.manifest_hash, 'FAIL: fingerprint mismatch';
    assert (select (manifest ->> 'days')::int from public.experiment_approvals where id = appr_a) = 7, 'FAIL: manifest content';

    update public.experiments set days = 30 where id = exp_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: locked plan changed by user';
    blocked := false;
    begin insert into public.experiment_approvals (org_id, experiment_id, accepted_risks) values (org_a, exp_a, true);
    exception when check_violation or unique_violation then blocked := true; end;
    assert blocked, 'FAIL: approved twice';
    blocked := false;
    begin update public.experiment_approvals set max_spend_usd = 1 where id = appr_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval edited';
    blocked := false;
    begin delete from public.experiment_approvals where id = appr_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval deleted';

    -- Even an admin can't change a locked plan.
    perform set_config('role', admin_role, true);
    blocked := false;
    begin update public.experiments set days = 30 where id = exp_a;
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: locked plan changed by admin';

    -- ---- Brand B sees and touches nothing of A ------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.experiments) = 0, 'FAIL: B sees A tests';
    assert (select count(*) from public.experiment_approvals) = 0, 'FAIL: B sees A approvals';
    blocked := false;
    begin insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days) values (org_a, prod_a, idea_ok, 50, 10);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B planned a test for A';
    blocked := false;
    begin insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days) values (org_b, prod_b, idea_ok, 50, 10);
    exception when check_violation or foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B used A idea in its own test';
    blocked := false;
    begin insert into public.experiment_approvals (org_id, experiment_id, accepted_risks) values (org_a, exp_a, true);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B approved A test';

    -- ---- Kitchen reads only its own brand ------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.experiments) = 0, 'FAIL: kitchen B reads A tests';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.experiments) = 1, 'FAIL: kitchen A should read A tests';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.experiments; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read tests';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'experiment_approvals') = 1,
      'FAIL: approval missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
