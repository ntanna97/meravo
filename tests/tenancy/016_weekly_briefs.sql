-- Lock test: shop_videos (partitioned by month), shop_video_labels, shop_videos_latest(),
-- sales_patterns(), top_sellers(), and weekly-brief runs on the creative-ideas pipeline.
-- Proves: only the kitchen saves videos and labels, only for its own brand; the newest upload wins;
-- the sales-per-1,000-views maths is right; nothing crosses brands (people or kitchen).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; up_old uuid; up_new uuid; run_a uuid;
  r record;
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
    org_a := public.create_organization('Briefs Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Dew Serum') returning id into prod_a;
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, file_path, rows) values (org_a, 'shop_videos', 'v.csv', org_a::text || '/v.csv', '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a video export file could be stored';
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'shop_videos', 'old.csv', '[{}]') returning id into up_old;
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'shop_videos', 'new.csv', '[{}]') returning id into up_new;
    blocked := false;
    begin insert into public.shop_videos (org_id, upload_id, video_ref, views, gmv_usd) values (org_a, up_new, '7300000000000000001', 1, 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote video rows';
    blocked := false;
    begin insert into public.shop_video_labels (org_id, video_ref, source) values (org_a, '7300000000000000001', 'ai');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote labels';
    insert into public.hypothesis_runs (org_id, product_id, kind, week_of) values (org_a, prod_a, 'weekly_brief', '2026-10-19') returning id into run_a;

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Briefs Test Brand B');
    blocked := false;
    begin insert into public.hypothesis_runs (org_id, product_id, kind, week_of) values (org_a, prod_a, 'weekly_brief', '2026-10-19');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B asked for A briefs';

    -- ---- Kitchen for A saves videos + labels ----------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.shop_videos (org_id, upload_id, video_ref, tiktok_id, creator, product_id, views, gmv_usd) values
      (org_a, up_old, '7300000000000000001', '7300000000000000001', 'sam', prod_a, 5000, 50),   -- replaced by the newer upload
      (org_a, up_new, '7300000000000000001', '7300000000000000001', 'sam', prod_a, 10000, 400),
      (org_a, up_new, '7300000000000000002', '7300000000000000002', 'lee', prod_a, 10000, 100);
    insert into public.shop_videos (org_id, upload_id, snapshot_date, video_ref, views, gmv_usd) values (org_a, up_new, '2030-01-01', 'x1a2b3c', 1, 0); -- default sub-table
    insert into public.shop_video_labels (org_id, video_ref, hook_type, source) values
      (org_a, '7300000000000000001', 'problem_callout', 'ai'), (org_a, '7300000000000000002', 'pov', 'library');
    insert into public.creative_hypotheses (org_id, product_id, hypothesis_run_id, rank, title, hypothesis, primary_metric, guard_status, source, brief)
      values (org_a, prod_a, run_a, 1, 'Problem hook', 'Problem hook beats typical GMV per 1k', 'gmv_per_1k_views', 'ok', 'weekly_brief', '{"hook_variants":["Dry by noon?"]}');
    blocked := false;
    begin insert into public.shop_video_labels (org_id, video_ref, source) values (org_b, 'x1', 'ai');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A labelled for B';
    blocked := false;
    begin perform 1 from public.shop_videos_2026_10;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen read a monthly sub-table directly';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.sales_patterns(org_a, 'hook_type')) = 0, 'FAIL: kitchen B computes A sales patterns';
    assert (select count(*) from public.shop_video_labels) = 0, 'FAIL: kitchen B reads A labels';

    -- Make the "old" upload genuinely older (inside one test everything shares one clock).
    perform set_config('role', admin_role, true);
    update public.commerce_uploads set created_at = now() - interval '1 day' where id = up_old;

    -- ---- A's sales maths ---------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select gmv_usd from public.shop_videos_latest(org_a) where video_ref = '7300000000000000001') = 400, 'FAIL: newest upload should win';
    select * into r from public.sales_patterns(org_a, 'hook_type') where value = 'problem_callout';
    assert r.gmv_per_1k = 40 and r.lift = 0.6, 'FAIL: sales per 1k / lift: ' || r.gmv_per_1k || ' / ' || r.lift; -- typical = 500/20000*1000 = 25
    assert (select video_ref from public.top_sellers(org_a, null, 1)) = '7300000000000000001', 'FAIL: top seller';
    assert (select count(*) from public.creative_hypotheses where source = 'weekly_brief') = 1, 'FAIL: A should see its brief';
    blocked := false;
    begin perform 1 from public.shop_videos_default;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user read a sub-table directly';

    -- ---- B sees nothing of A ------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.shop_videos) = 0, 'FAIL: B sees A videos';
    assert (select count(*) from public.shop_video_labels) = 0, 'FAIL: B sees A labels';
    assert (select count(*) from public.shop_videos_latest(org_a)) = 0, 'FAIL: B reads A latest videos';
    assert (select count(*) from public.sales_patterns(org_a, 'hook_type')) = 0, 'FAIL: B computes A patterns';
    assert (select count(*) from public.top_sellers(org_a)) = 0, 'FAIL: B reads A top sellers';
    assert (select count(*) from public.creative_hypotheses) = 0, 'FAIL: B sees A briefs';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.sales_patterns(org_a, 'hook_type'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can run sales patterns';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.shop_videos_default where org_id = org_a) = 1, 'FAIL: far-future snapshot should land in the default sub-table';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
