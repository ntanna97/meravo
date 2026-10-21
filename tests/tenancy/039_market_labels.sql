-- Lock test: Step 46, "What sells in skincare" (market_label_runs + labels on the videos credited with sales).
-- Approved accounts read the labels of linked videos only; only the kitchen writes; one labelling run at a time.
-- Run AFTER supabase/migrations/20261021040000_market_label_runs.sql (already applied).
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
      (user_ok, 'ml-ok@example.com', 'authenticated', 'authenticated'),
      (user_wait, 'ml-wait@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email = 'ml-ok@example.com';

    -- ---- Kitchen: labels a credited video, records a run; only one run at a time ---------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', '', true);
    insert into public.market_products (external_id, title) values ('1729527313880399201', 'Test Label Serum') returning id into prod;
    insert into public.content_videos (external_id, url, views) values ('7399000000000000201', 'https://www.tiktok.com/@a/video/7399000000000000201', 50000) returning id into vid;
    insert into public.content_videos (external_id, url, views) values ('7399000000000000202', 'https://www.tiktok.com/@b/video/7399000000000000202', 10) returning id into other;
    insert into public.market_product_videos (product_id, video_id, link_type) values (prod, vid, 'anchor');
    insert into public.content_video_tags (video_id, hook_type, format) values (vid, 'before_after', 'routine'), (other, 'pov', 'skit');
    insert into public.market_label_runs (to_label, labelled, cost_usd) values (1, 1, 0.002);
    blocked := false;
    begin insert into public.market_label_runs (to_label) values (1); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two labelling runs ran at once';
    blocked := false;
    begin insert into public.market_label_runs (status, cost_usd) values ('completed', -1); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a negative cost was recorded';

    -- ---- Approved accounts: labels of linked videos only; no writes ---------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_ok, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_video_tags where video_id = vid) = 1, 'FAIL: an approved account cannot read a linked video''s labels';
    assert (select count(*) from public.content_video_tags where video_id = other) = 0, 'FAIL: an approved account reads labels of a video no product is linked to';
    assert (select count(*) from public.market_label_runs) >= 1, 'FAIL: an approved account cannot read labelling runs';
    blocked := false;
    begin update public.content_video_tags set hook_type = 'question' where video_id = vid; exception when insufficient_privilege then blocked := true; end;
    if not blocked then
      assert (select hook_type from public.content_video_tags where video_id = vid) = 'before_after', 'FAIL: a person changed a shared label';
    end if;
    blocked := false;
    begin insert into public.market_label_runs (status) values ('completed'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person recorded a labelling run';

    perform set_config('request.jwt.claims', json_build_object('sub', user_wait, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_video_tags where video_id = vid) = 0 and (select count(*) from public.market_label_runs) = 0,
      'FAIL: an account waiting for approval can read market labels';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.market_label_runs; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads labelling runs';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
