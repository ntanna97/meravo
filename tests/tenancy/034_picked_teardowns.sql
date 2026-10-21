-- Lock test: "Break this down" (picked breakdowns). Members pick only videos/ads their own brand found,
-- max 4, kept ads only; picked breakdowns stay private to the brand.
-- Run AFTER supabase/migrations/20261020220000_picked_teardowns.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; col_a uuid; col_b uuid; ads_a uuid;
  v1 uuid; v2 uuid; v3 uuid; v4 uuid; v5 uuid; vb uuid; vslide uuid; ad_kept uuid; ad_gone uuid;
  run1 uuid; td uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'pick-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'pick-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Pick Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Pick Brand B');

    -- Fixtures (as admin): A's collection found v1..v5 and a slideshow; B's found vb. A's Top ads found two ads.
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.content_videos (external_id, url) values ('7400000000000000101', 'https://www.tiktok.com/@a/video/7400000000000000101') returning id into v1;
    insert into public.content_videos (external_id, url) values ('7400000000000000102', 'https://www.tiktok.com/@a/video/7400000000000000102') returning id into v2;
    insert into public.content_videos (external_id, url) values ('7400000000000000103', 'https://www.tiktok.com/@a/video/7400000000000000103') returning id into v3;
    insert into public.content_videos (external_id, url) values ('7400000000000000104', 'https://www.tiktok.com/@a/video/7400000000000000104') returning id into v4;
    insert into public.content_videos (external_id, url) values ('7400000000000000105', 'https://www.tiktok.com/@a/video/7400000000000000105') returning id into v5;
    insert into public.content_videos (external_id, url, is_slideshow) values ('7400000000000000106', 'https://www.tiktok.com/@a/video/7400000000000000106', true) returning id into vslide;
    insert into public.content_videos (external_id, url) values ('7400000000000000107', 'https://www.tiktok.com/@b/video/7400000000000000107') returning id into vb;
    insert into public.content_collections (org_id, name, query_type, terms, per_term) values (org_a, 'A', 'hashtag', array['skincare'], 20) returning id into col_a;
    insert into public.content_collections (org_id, name, query_type, terms, per_term) values (org_b, 'B', 'hashtag', array['skincare'], 20) returning id into col_b;
    insert into public.content_collection_items (org_id, collection_id, video_id) values
      (org_a, col_a, v1), (org_a, col_a, v2), (org_a, col_a, v3), (org_a, col_a, v4), (org_a, col_a, v5), (org_a, col_a, vslide), (org_b, col_b, vb);
    insert into public.content_collections (org_id, name, query_type, terms, per_term, purpose) values (org_a, 'Ads', 'top_ads', array['all'], 20, 'feed_ads_all') returning id into ads_a;
    insert into public.top_ads (external_id, video_path, kept_until) values ('7400000000000009001', '00000000-0000-4000-a000-0000000000f1.mp4', now() + interval '7 days') returning id into ad_kept;
    insert into public.top_ads (external_id) values ('7400000000000009002') returning id into ad_gone;
    insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (org_a, ads_a, ad_kept, 1), (org_a, ads_a, ad_gone, 2);

    -- ---- What a member may pick -----------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[vb]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: A broke down a video only B found';
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[v1, v2, v3, v4, v5]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: more than 4 picks were accepted';
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[v1, v1]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: the same video was picked twice';
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[vslide]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a slideshow was picked';
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_ads) values (org_a, 'picked', array[ad_gone]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an ad whose video is gone was picked';
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind) values (org_a, 'picked'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an empty pick was accepted';
    blocked := false;
    begin insert into public.teardown_runs (org_id, picked_videos) values (org_a, array[v1]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an automatic run carried picks';
    insert into public.teardown_runs (org_id, kind, picked_videos, picked_ads) values (org_a, 'picked', array[v1, v2, v3], array[ad_kept]) returning id into run1;
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[v4]); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two breakdowns ran at once for one brand';

    -- ---- Other brands see and do nothing --------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[v4]); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B started a breakdown for A';
    assert (select count(*) from public.teardown_runs where org_id = org_a) = 0, 'FAIL: B sees A''s breakdown runs';

    -- ---- Kitchen saves picked breakdowns for its own brand --------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.creative_teardowns (org_id, run_id, video_ref, tiktok_id, ad_id, cohort)
      values (org_a, run1, 'a7400000000000009001', null, ad_kept, 'picked') returning id into td;
    insert into public.creative_teardowns (org_id, run_id, video_ref, tiktok_id, video_id, cohort)
      values (org_a, run1, '7400000000000000101', '7400000000000000101', v1, 'picked');
    blocked := false;
    begin insert into public.creative_teardowns (org_id, run_id, video_ref, tiktok_id, cohort) values (org_a, run1, 'a7400000000000009002', null, 'picked');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a breakdown with no source was saved';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.creative_teardowns where org_id = org_a) = 0, 'FAIL: kitchen B sees A''s breakdowns';
    blocked := false;
    begin insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort) values (org_a, '7400000000000000102', '7400000000000000102', 'picked');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B saved a breakdown for A';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creative_teardowns where cohort = 'picked') = 2, 'FAIL: A cannot see its picked breakdowns';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creative_teardowns) = 0, 'FAIL: B sees A''s picked breakdowns';

    -- ---- Demo brand can't ---------------------------------------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.teardown_runs set status = 'completed' where id = run1;
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.teardown_runs (org_id, kind, picked_videos) values (org_a, 'picked', array[v4]); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand broke down a video';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
