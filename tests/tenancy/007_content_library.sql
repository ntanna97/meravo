-- Lock test: shared content library (content_videos) + per-brand collections/items.
-- Proves: brands only see videos their own searches found, never what other brands searched;
-- only the kitchen writes the library. One self-contained block, rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; col_a uuid; col_b uuid; vid uuid; vid_a_only uuid;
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
    org_a := public.create_organization('Library Test Brand A');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_a, 'A secret competitor scan', 'hashtag', array['competitorbrand'], 10) returning id into col_a;

    -- Users can't write the library or fake collection results.
    blocked := false;
    begin insert into public.content_videos (external_id, url) values ('fake', 'https://x');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could write to the shared library';
    blocked := false;
    begin update public.content_collections set status = 'completed', found_count = 999 where id = col_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could fake collection results';

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Library Test Brand B');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_b, 'B scan', 'keyword', array['serum'], 10) returning id into col_b;
    assert not exists (select 1 from public.content_collections where id = col_a), 'FAIL: B can see A searches';
    blocked := false;
    begin insert into public.content_collections (org_id, name, query_type, terms, per_term)
          values (org_a, 'planted', 'hashtag', array['x'], 10);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B could create a collection for A';

    -- ---- Kitchen for A: adds two videos to the shared library, links both to A --------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.content_videos (external_id, url, views, likes) values ('t-shared', 'https://t/1', 1000, 100) returning id into vid;
    insert into public.content_videos (external_id, url, views) values ('t-a-only', 'https://t/2', 500) returning id into vid_a_only;
    insert into public.content_collection_items (org_id, collection_id, video_id) values (org_a, col_a, vid), (org_a, col_a, vid_a_only);
    assert (select engagement_rate from public.content_videos where id = vid) = 0.1, 'FAIL: engagement rate maths';
    update public.content_collections set status = 'completed', found_count = 2 where id = col_a;
    get diagnostics n = row_count;
    assert n = 1, 'FAIL: A job could not finish A collection';

    blocked := false;
    begin insert into public.content_collection_items (org_id, collection_id, video_id) values (org_b, col_b, vid);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: A job could add videos to B collection';
    blocked := false;
    begin insert into public.content_collection_items (org_id, collection_id, video_id) values (org_a, col_b, vid);
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: A job could attach A items to B collection';
    update public.content_collections set status = 'failed' where id = col_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job changed B collection';

    -- ---- B sees nothing yet -------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_videos) = 0, 'FAIL: B can see videos from A searches';

    -- ---- Kitchen for B finds the same public video ---------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    insert into public.content_collection_items (org_id, collection_id, video_id) values (org_b, col_b, vid);
    assert not exists (select 1 from public.content_collection_items where collection_id = col_a), 'FAIL: B job sees A items';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_videos) = 1, 'FAIL: B should now see exactly the 1 video it found';
    assert not exists (select 1 from public.content_videos where id = vid_a_only), 'FAIL: B sees an A-only video';
    assert not exists (select 1 from public.content_collection_items where collection_id = col_a), 'FAIL: B sees that A also found it';

    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_videos) = 2, 'FAIL: A should see its 2 videos';

    -- ---- Signed-out visitor ----------------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.content_videos; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read the library';
    blocked := false;
    begin perform 1 from public.content_collections; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read collections';

    perform set_config('role', admin_role, true);
    assert (select status from public.content_collections where id = col_b) = 'pending', 'FAIL: B collection was changed';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
