-- Lock test: content_video_tags (shared labels), content_tag_runs, content_patterns().
-- Proves: labels follow video visibility; "What works" only aggregates videos you can see;
-- only the kitchen writes labels. One self-contained block, rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; col_a uuid; col_b uuid; v1 uuid; v2 uuid; v3 uuid; run_b uuid;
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
    org_a := public.create_organization('Tags Test Brand A');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_a, 'A scan', 'hashtag', array['a'], 10) returning id into col_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Tags Test Brand B');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_b, 'B scan', 'hashtag', array['b'], 10) returning id into col_b;

    -- Kitchen for A: three videos, three labels (POV hooks do better here).
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.content_videos (external_id, url, views, likes) values ('tt1', 'https://t/1', 1000, 200) returning id into v1;
    insert into public.content_videos (external_id, url, views, likes) values ('tt2', 'https://t/2', 1000, 100) returning id into v2;
    insert into public.content_videos (external_id, url, views, likes) values ('tt3', 'https://t/3', 1000, 20) returning id into v3;
    insert into public.content_collection_items (org_id, collection_id, video_id) values (org_a, col_a, v1), (org_a, col_a, v2), (org_a, col_a, v3);
    insert into public.content_video_tags (video_id, hook_type, format, claim_types) values
      (v1, 'pov', 'routine', array['efficacy']), (v2, 'pov', 'review', array['efficacy', 'sensory']), (v3, 'question', 'review', array['price_value']);

    -- ---- A sees labels + patterns ------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_video_tags) = 3, 'FAIL: A should see its 3 labels';
    assert (select videos from public.content_patterns(org_a, 'hook_type') where value = 'pov') = 2, 'FAIL: pattern count';
    assert (select median_er from public.content_patterns(org_a, 'hook_type') where value = 'pov') = 0.15, 'FAIL: pattern median';
    assert (select best_video_id from public.content_patterns(org_a, 'hook_type') where value = 'pov') = v1, 'FAIL: best example';
    assert (select videos from public.content_patterns(org_a, 'claim_types') where value = 'efficacy') = 2, 'FAIL: array dimension';

    blocked := false;
    begin insert into public.content_video_tags (video_id, hook_type) values (v1, 'faked');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could write labels';
    blocked := false;
    begin update public.content_video_tags set hook_type = 'faked' where video_id = v1;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could edit labels';

    -- ---- B sees none of it ---------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_video_tags) = 0, 'FAIL: B can see A labels';
    assert (select count(*) from public.content_patterns(org_a, 'hook_type')) = 0, 'FAIL: B can compute patterns over A library';
    assert (select count(*) from public.content_patterns(org_b, 'hook_type')) = 0, 'FAIL: B pattern pool should be empty';
    insert into public.content_tag_runs (org_id, collection_id) values (org_b, col_b) returning id into run_b;
    blocked := false;
    begin insert into public.content_tag_runs (org_id, collection_id) values (org_a, col_a);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B could start labelling for A';
    blocked := false;
    begin update public.content_tag_runs set status = 'completed' where id = run_b;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could fake a labelling result';

    -- ---- Kitchen for A can't touch B's tag run ---------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    update public.content_tag_runs set status = 'failed' where id = run_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job changed B tag run';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.content_video_tags; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read labels';
    blocked := false;
    begin perform 1 from public.content_patterns(org_a, 'hook_type'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can run patterns';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
