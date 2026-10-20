-- Lock test: creator_shortlists, brand_creators, creator_matches, creator_outreach_approvals,
-- creator_pipeline_events.
-- Proves: shortlists only for approved ideas of your own brand; only the kitchen writes creators
-- and matches, only for its own brand; "Invited" needs an approved message and happens once per
-- creator × product; approvals and stage history are append-only; nothing crosses brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; run_a uuid; idea_ok uuid; idea_pending uuid;
  sl_a uuid; cr_a uuid; appr_a uuid; ev_a uuid;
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
    org_a := public.create_organization('Creators Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.hypothesis_runs (org_id, product_id) values (org_a, prod_a) returning id into run_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Creators Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;

    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 1, 'Texture demo', 'Texture demo beats review', 'ctr', 'ok') returning id into idea_ok;
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 2, 'GRWM', 'GRWM beats review', 'ctr', 'ok') returning id into idea_pending;

    -- ---- Shortlist requests -------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_ok, 'approve');
    blocked := false;
    begin insert into public.creator_shortlists (org_id, product_id, hypothesis_id) values (org_a, prod_a, idea_pending);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: shortlist for an idea nobody approved';
    insert into public.creator_shortlists (org_id, product_id, hypothesis_id) values (org_a, prod_a, idea_ok) returning id into sl_a;

    blocked := false;
    begin update public.creator_shortlists set status = 'completed' where id = sl_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user faked a shortlist result';
    blocked := false;
    begin insert into public.brand_creators (org_id, handle) values (org_a, 'planted');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user added a creator directly';

    -- ---- Kitchen for A scores and saves ----------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.brand_creators (org_id, handle, followers) values (org_a, 'skinwithsam', 42000) returning id into cr_a;
    insert into public.brand_creators (org_id, handle, followers) values (org_a, 'skinwithsam', 43000)
      on conflict (org_id, platform, handle) do update set followers = excluded.followers, refreshed_at = now();
    insert into public.creator_matches (org_id, shortlist_id, creator_id, rank, score, tier) values (org_a, sl_a, cr_a, 1, 80, 'micro');
    update public.creator_shortlists set status = 'completed', matched = 1 where id = sl_a;
    blocked := false;
    begin insert into public.brand_creators (org_id, handle) values (org_b, 'planted');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A added a creator for B';
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'reviewed');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen moved a creator stage';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.brand_creators) = 0, 'FAIL: kitchen B reads A creators';
    assert (select count(*) from public.creator_matches) = 0, 'FAIL: kitchen B reads A matches';

    -- ---- A works the pipeline ------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select followers from public.brand_creators where id = cr_a) = 43000, 'FAIL: creator refresh';
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, hypothesis_id, stage) values (org_a, cr_a, prod_a, idea_ok, 'reviewed') returning id into ev_a;
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'invited');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: invited without an approved message';
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, hypothesis_id, message, brief)
      values (org_a, cr_a, prod_a, idea_ok, 'Hi Sam!', 'Brief') returning id into appr_a;
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'invited');
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'invited');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: same creator invited twice for the same product';
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'accepted');

    blocked := false;
    begin update public.creator_pipeline_events set stage = 'measured' where id = ev_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: stage history edited';
    blocked := false;
    begin delete from public.creator_outreach_approvals where id = appr_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval deleted';
    blocked := false;
    begin insert into public.creator_outreach_approvals (org_id, creator_id, product_id, message, brief, approved_by) values (org_a, cr_a, prod_a, 'x', 'y', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval in someone else''s name';
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, actor) values (org_a, cr_a, prod_a, 'posted', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: stage moved in someone else''s name';

    -- ---- B sees and touches nothing of A ------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creator_shortlists) = 0, 'FAIL: B sees A shortlists';
    assert (select count(*) from public.brand_creators) = 0, 'FAIL: B sees A creators';
    assert (select count(*) from public.creator_matches) = 0, 'FAIL: B sees A matches';
    assert (select count(*) from public.creator_outreach_approvals) = 0, 'FAIL: B sees A messages';
    assert (select count(*) from public.creator_pipeline_events) = 0, 'FAIL: B sees A pipeline';
    blocked := false;
    begin insert into public.creator_shortlists (org_id, product_id, hypothesis_id) values (org_a, prod_a, idea_ok);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B requested a shortlist for A';
    blocked := false;
    begin insert into public.creator_shortlists (org_id, product_id, hypothesis_id) values (org_b, prod_b, idea_ok);
    exception when check_violation or foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B used A idea';
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'declined');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B moved A creator';
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_b, cr_a, prod_b, 'reviewed');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A creator to its own pipeline';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.brand_creators; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read creators';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'creator_pipeline_events') = 3,
      'FAIL: stage changes missing from audit history';
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'creator_outreach_approvals') = 1,
      'FAIL: approval missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
