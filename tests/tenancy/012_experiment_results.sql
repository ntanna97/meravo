-- Lock test: experiment_uploads, experiment_daily_results (partitioned by month),
-- experiment_readouts, experiment_outcomes.
-- Proves: results only for approved tests of your own brand; only the kitchen saves rows and
-- readouts, only for its own brand; monthly sub-tables can't be reached directly; the kitchen
-- can move a test's status but not its locked plan; outcomes are append-only.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; run_a uuid; idea_a uuid; exp_a uuid; exp_draft uuid;
  up_a uuid; readout_a uuid; out_a uuid;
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
    org_a := public.create_organization('Results Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.hypothesis_runs (org_id, product_id) values (org_a, prod_a) returning id into run_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Results Test Brand B');

    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 1, 'Texture demo', 'Texture demo beats review on CTR', 'ctr', 'ok') returning id into idea_a;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_a, 'approve');
    insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days, start_date)
      values (org_a, prod_a, idea_a, 50, 10, '2026-11-02') returning id into exp_a;
    insert into public.experiments (org_id, product_id, hypothesis_id, daily_budget_per_variant_usd, days)
      values (org_a, prod_a, idea_a, 50, 10) returning id into exp_draft;
    insert into public.experiment_approvals (org_id, experiment_id) values (org_a, exp_a);

    -- ---- Uploads -----------------------------------------------------------------------------
    blocked := false;
    begin insert into public.experiment_uploads (org_id, experiment_id, file_name, rows) values (org_a, exp_draft, 'x.csv', '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: results uploaded for an unapproved plan';
    insert into public.experiment_uploads (org_id, experiment_id, file_name, rows) values (org_a, exp_a, 'report.csv', '[{}]') returning id into up_a;

    blocked := false;
    begin update public.experiment_uploads set status = 'completed' where id = up_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user faked an upload result';
    blocked := false;
    begin insert into public.experiment_daily_results (org_id, experiment_id, upload_id, variant, day, spend_usd, impressions)
      values (org_a, exp_a, up_a, 'A', '2026-11-02', 50, 6000);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote result rows';
    blocked := false;
    begin insert into public.experiment_readouts (org_id, experiment_id, upload_id, verdict, readout) values (org_a, exp_a, up_a, 'b_wins', '{}');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote a readout';

    -- ---- Kitchen for A saves rows (incl. a far-future date into the default sub-table) -------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.experiment_daily_results (org_id, experiment_id, upload_id, variant, day, spend_usd, impressions, clicks) values
      (org_a, exp_a, up_a, 'A', '2026-11-02', 50, 6000, 60),
      (org_a, exp_a, up_a, 'B', '2026-11-02', 50, 6000, 84),
      (org_a, exp_a, up_a, 'B', '2030-01-01', 1, 10, 0);
    insert into public.experiment_readouts (org_id, experiment_id, upload_id, verdict, readout)
      values (org_a, exp_a, up_a, 'too_early', '{}') returning id into readout_a;
    update public.experiment_uploads set status = 'completed', saved_rows = 3 where id = up_a;
    update public.experiments set status = 'running' where id = exp_a;
    get diagnostics n = row_count;
    assert n = 1, 'FAIL: kitchen could not move test status';
    blocked := false;
    begin update public.experiments set days = 30 where id = exp_a;
    exception when check_violation or insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen changed a locked plan';

    blocked := false;
    begin insert into public.experiment_daily_results (org_id, experiment_id, upload_id, variant, day, spend_usd, impressions)
      values (org_b, exp_a, up_a, 'A', '2026-11-03', 1, 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A wrote rows for B';
    blocked := false;
    begin perform 1 from public.experiment_daily_results_2026_11;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen read a monthly sub-table directly';

    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.experiment_daily_results) = 0, 'FAIL: kitchen B reads A rows';
    assert (select count(*) from public.experiment_readouts) = 0, 'FAIL: kitchen B reads A readouts';
    update public.experiments set status = 'completed' where id = exp_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: kitchen B changed A test status';

    -- ---- A reads results and records the next move ---------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.experiment_daily_results) = 3, 'FAIL: A should see its rows';
    blocked := false;
    begin perform 1 from public.experiment_daily_results_2026_11;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user read a monthly sub-table directly';
    insert into public.experiment_outcomes (org_id, experiment_id, readout_id, decision, note)
      values (org_a, exp_a, readout_a, 'retest', 'Too early, rerun') returning id into out_a;
    blocked := false;
    begin insert into public.experiment_outcomes (org_id, experiment_id, readout_id, decision) values (org_a, exp_draft, readout_a, 'scale');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: outcome tied to the wrong test';
    blocked := false;
    begin update public.experiment_outcomes set decision = 'scale' where id = out_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: outcome edited';
    blocked := false;
    begin delete from public.experiment_outcomes where id = out_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: outcome deleted';
    blocked := false;
    begin insert into public.experiment_outcomes (org_id, experiment_id, readout_id, decision, decided_by) values (org_a, exp_a, readout_a, 'stop', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: outcome in someone else''s name';

    -- ---- B sees and touches nothing of A -------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.experiment_uploads) = 0, 'FAIL: B sees A uploads';
    assert (select count(*) from public.experiment_daily_results) = 0, 'FAIL: B sees A rows';
    assert (select count(*) from public.experiment_readouts) = 0, 'FAIL: B sees A readouts';
    assert (select count(*) from public.experiment_outcomes) = 0, 'FAIL: B sees A outcomes';
    blocked := false;
    begin insert into public.experiment_uploads (org_id, experiment_id, file_name, rows) values (org_a, exp_a, 'b.csv', '[{}]');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B uploaded results for A';
    blocked := false;
    begin insert into public.experiment_uploads (org_id, experiment_id, file_name, rows) values (org_b, exp_a, 'b.csv', '[{}]');
    exception when check_violation or foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A test to its own upload';
    blocked := false;
    begin insert into public.experiment_outcomes (org_id, experiment_id, readout_id, decision) values (org_a, exp_a, readout_a, 'stop');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B recorded an outcome for A';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.experiment_daily_results; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read results';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.experiment_daily_results_default where org_id = org_a) = 1, 'FAIL: far-future row should land in the default sub-table';
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'experiment_outcomes') = 1,
      'FAIL: outcome missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
