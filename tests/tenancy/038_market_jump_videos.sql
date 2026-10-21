-- Lock test: Step 45, sales jumps matched to videos (market_product_videos / market_jump_searches /
-- market_video_credits / market_match_runs), and the library lock that lets approved accounts see ONLY the
-- public videos the tracker linked to a product.
-- Run AFTER supabase/migrations/20261021030000_market_jump_videos.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_ok constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_wait constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  prod uuid; vid uuid; other uuid; blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_ok, 'mj-ok@example.com', 'authenticated', 'authenticated'),
      (user_wait, 'mj-wait@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email = 'mj-ok@example.com';

    -- ---- Only the kitchen writes (no brand declared) --------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', '', true);
    insert into public.market_products (external_id, title) values ('1729527313880399101', 'Test Jump Serum') returning id into prod;
    insert into public.content_videos (external_id, url, views) values ('7399000000000000101', 'https://www.tiktok.com/@a/video/7399000000000000101', 50000) returning id into vid;
    insert into public.content_videos (external_id, url, views) values ('7399000000000000102', 'https://www.tiktok.com/@b/video/7399000000000000102', 10) returning id into other;
    insert into public.market_product_videos (product_id, video_id, link_type, matched_query) values (prod, vid, 'anchor', 'test jump serum');
    insert into public.market_jump_searches (product_id, jump_date, videos_found) values (prod, date '2026-10-20', 1);
    insert into public.market_video_credits (product_id, video_id, jump_date, extra_units, share, est_units, confidence, candidates)
      values (prod, vid, date '2026-10-20', 400, 1, 400, 'high', 1);
    insert into public.market_match_runs (status) values ('completed');
    blocked := false;
    begin insert into public.market_jump_searches (product_id, jump_date) values (prod, date '2026-10-20'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: the same jump was searched twice';
    blocked := false;
    begin insert into public.market_video_credits (product_id, video_id, jump_date, extra_units, share, est_units, confidence, candidates)
      values (prod, other, date '2026-10-20', 400, 1.5, 600, 'high', 1); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a video got more than 100% of a jump';
    blocked := false;
    begin insert into public.market_product_videos (product_id, video_id, link_type) values (prod, other, 'guess'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a video was linked without a real match type';

    -- ---- Approved accounts read the matches and see ONLY linked videos -------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_ok, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.market_video_credits where product_id = prod) = 1, 'FAIL: an approved account cannot read credits';
    assert (select count(*) from public.market_product_videos where product_id = prod) = 1, 'FAIL: an approved account cannot read video links';
    assert (select count(*) from public.content_videos where id = vid) = 1, 'FAIL: an approved account cannot see a linked video';
    assert (select count(*) from public.content_videos where id = other) = 0, 'FAIL: an approved account sees a video that is not linked to any product';
    blocked := false;
    begin insert into public.market_product_videos (product_id, video_id, link_type) values (prod, other, 'search'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person linked a video to a product';
    blocked := false;
    begin update public.market_video_credits set est_units = 99999 where product_id = prod; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed a credit';
    blocked := false;
    begin insert into public.market_match_runs (status) values ('completed'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person recorded a matching run';

    perform set_config('request.jwt.claims', json_build_object('sub', user_wait, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.market_video_credits) = 0 and (select count(*) from public.market_product_videos) = 0
      and (select count(*) from public.content_videos where id = vid) = 0,
      'FAIL: an account waiting for approval can read matches or linked videos';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.market_video_credits; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads credits';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
