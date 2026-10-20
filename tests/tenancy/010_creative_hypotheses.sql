-- Lock test: hypothesis_runs, creative_hypotheses, hypothesis_decisions, and the kitchen's
-- access to what_works(). Proves: only the kitchen writes ideas, only for its own brand;
-- blocked ideas can't be approved; decisions are append-only and can't be faked;
-- nothing crosses between brands. One self-contained block, rolled back at the end.
-- Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; col_a uuid; v1 uuid;
  run_a uuid; run_b uuid; idea_ok uuid; idea_blocked uuid; dec_a uuid;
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
    org_a := public.create_organization('Ideas Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_a, 'A scan', 'hashtag', array['a'], 10) returning id into col_a;
    insert into public.hypothesis_runs (org_id, product_id) values (org_a, prod_a) returning id into run_a;

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Ideas Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;
    insert into public.hypothesis_runs (org_id, product_id) values (org_b, prod_b) returning id into run_b;

    -- ---- B can't ask for ideas on A's product --------------------------------------------
    blocked := false;
    begin insert into public.hypothesis_runs (org_id, product_id) values (org_a, prod_a);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B requested ideas for A';
    blocked := false;
    begin insert into public.hypothesis_runs (org_id, product_id) values (org_b, prod_a);
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A product to its own request';

    -- ---- Users can't write ideas or fake results --------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 1, 'Fake', 'Fake idea text', 'ctr', 'ok');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote an idea';
    blocked := false;
    begin update public.hypothesis_runs set status = 'completed' where id = run_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user faked a run result';

    -- ---- Kitchen for A: reads What works for A only, writes ideas for A only ----------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.content_videos (external_id, url, views, likes) values ('hx1', 'https://t/hx1', 1000, 100) returning id into v1;
    insert into public.content_collection_items (org_id, collection_id, video_id) values (org_a, col_a, v1);
    insert into public.content_video_tags (video_id, hook_type) values (v1, 'pov');
    assert (select count(*) from public.what_works(org_a, 'hook_type')) = 1, 'FAIL: kitchen A should read A patterns';

    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_a, prod_a, run_a, 1, 'POV texture', 'POV hook beats review on engagement', 'engagement_rate', 'ok') returning id into idea_ok;
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status, guard_findings)
      values (org_a, prod_a, run_a, 2, 'Cures acne', 'Says it cures acne', 'ctr', 'blocked', '[{"level":"block","code":"medical_wording","message":"x"}]') returning id into idea_blocked;
    update public.hypothesis_runs set status = 'completed' where id = run_a;

    blocked := false;
    begin insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status)
      values (org_b, prod_b, run_b, 1, 'Planted', 'Planted idea', 'ctr', 'ok');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A wrote an idea for B';
    update public.hypothesis_runs set status = 'failed' where id = run_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: kitchen A changed B run';
    blocked := false;
    begin update public.creative_hypotheses set guard_status = 'ok' where id = idea_blocked;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen could un-block an idea';

    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.what_works(org_a, 'hook_type')) = 0, 'FAIL: kitchen B reads A patterns';
    assert (select count(*) from public.effective_tags(org_a)) = 0, 'FAIL: kitchen B reads A labels';
    assert (select count(*) from public.creative_hypotheses) = 0, 'FAIL: kitchen B reads A ideas';

    -- ---- A decides ---------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creative_hypotheses) = 2, 'FAIL: A should see its ideas';
    insert into public.hypothesis_decisions (org_id, hypothesis_id, decision, edited_title, note)
      values (org_a, idea_ok, 'approve', 'POV texture shot', 'Love it') returning id into dec_a;
    assert (select decided_by from public.hypothesis_decisions where id = dec_a) = user_a, 'FAIL: decider not stamped';

    blocked := false;
    begin insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_blocked, 'approve');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: approved a blocked idea';
    insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_blocked, 'reject');

    blocked := false;
    begin update public.hypothesis_decisions set decision = 'reject' where id = dec_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: decision could be edited';
    blocked := false;
    begin delete from public.hypothesis_decisions where id = dec_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: decision could be deleted';
    blocked := false;
    begin insert into public.hypothesis_decisions (org_id, hypothesis_id, decision, decided_by) values (org_a, idea_ok, 'reject', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: decision made in someone else''s name';

    -- ---- B sees nothing of A and can't decide for A -----------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.hypothesis_runs where org_id = org_a) = 0, 'FAIL: B sees A runs';
    assert (select count(*) from public.creative_hypotheses) = 0, 'FAIL: B sees A ideas';
    assert (select count(*) from public.hypothesis_decisions) = 0, 'FAIL: B sees A decisions';
    blocked := false;
    begin insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_a, idea_ok, 'reject');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B decided for A';
    blocked := false;
    begin insert into public.hypothesis_decisions (org_id, hypothesis_id, decision) values (org_b, idea_ok, 'reject');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A idea to its own decision';

    -- ---- Strangers ---------------------------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.creative_hypotheses; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read ideas';

    -- ---- Decisions landed in the diary ---------------------------------------------------------
    perform set_config('role', admin_role, true);
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'hypothesis_decisions') = 2,
      'FAIL: decisions missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
