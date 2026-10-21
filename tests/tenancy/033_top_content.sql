-- Lock test: Top content feed (settings owner-only, feed collections only by the brand's own kitchen,
-- the shared ad library only visible through a brand's own collections).
-- Run AFTER supabase/migrations/20261020210000_top_content_feed.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; col_a uuid; col_b uuid; ad1 uuid; ad2 uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'top-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'top-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'top-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Top Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Top Brand B');
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');

    -- ---- Settings: owners only, members read, others see nothing --------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.discover_settings (org_id, enabled) values (org_a, true); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member switched on the weekly refresh';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.discover_settings (org_id, category_tags) values (org_a, array['bad tag!']); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a bad hashtag was saved';
    insert into public.discover_settings (org_id, enabled, category_tags, ad_keyword) values (org_a, true, array['skincare'], 'skin care');
    blocked := false;
    begin update public.discover_settings set last_refresh_at = now() where org_id = org_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed the refresh time';
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select enabled from public.discover_settings where org_id = org_a), 'FAIL: member cannot read settings';
    update public.discover_settings set enabled = false where org_id = org_a; -- RLS: member's update touches nothing
    assert (select enabled from public.discover_settings where org_id = org_a), 'FAIL: a member switched the refresh off';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.discover_settings) = 0, 'FAIL: B sees A''s settings';
    blocked := false;
    begin perform public.discover_brands(); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person listed the brands with the feed on';

    -- People can only start manual collections (no "purpose" grant, no Top ads type).
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.content_collections (org_id, name, query_type, terms, per_term, purpose) values (org_a, 'x', 'hashtag', array['skincare'], 20, 'feed_category');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person started a feed collection';
    blocked := false;
    begin insert into public.content_collections (org_id, name, query_type, terms, per_term) values (org_a, 'x', 'top_ads', array['all'], 20);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a person started a Top ads collection';

    -- ---- Kitchen: starts feed collections for its own brand only -------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', '', true);
    assert (select count(*) from public.discover_brands() g where g = org_a) = 1, 'FAIL: the schedule did not find brand A';
    perform set_config('app.org_id', org_b::text, true);
    blocked := false;
    begin insert into public.content_collections (org_id, name, query_type, terms, per_term, purpose, created_by) values (org_a, 'x', 'hashtag', array['skincare'], 20, 'feed_category', null);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B started a collection for A';
    insert into public.content_collections (org_id, name, query_type, terms, per_term, purpose, created_by)
      values (org_b, 'Top ads', 'top_ads', array['all'], 20, 'feed_ads_all', null) returning id into col_b;
    perform set_config('app.org_id', org_a::text, true);
    blocked := false;
    begin insert into public.content_collections (org_id, name, query_type, terms, per_term, created_by) values (org_a, 'x', 'hashtag', array['skincare'], 20, null);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen started a manual collection';
    insert into public.content_collections (org_id, name, query_type, terms, per_term, purpose, created_by)
      values (org_a, 'Top ads', 'top_ads', array['skin care'], 20, 'feed_ads_category', null) returning id into col_a;
    update public.discover_settings set last_refresh_at = now() where org_id = org_a;
    insert into public.top_ads (external_id, brand_name, likes) values ('7400000000000000001', 'Dew Co', 100) returning id into ad1;
    insert into public.top_ads (external_id, brand_name, likes) values ('7400000000000000002', 'Other Co', 50) returning id into ad2;
    insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (org_a, col_a, ad1, 1);
    blocked := false;
    begin insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (org_a, col_b, ad2, 1); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: A linked an ad to B''s collection';
    perform set_config('app.org_id', org_b::text, true);
    insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (org_b, col_b, ad2, 1);
    assert (select count(*) from public.top_ad_items) = 1, 'FAIL: kitchen B sees A''s ad links';
    blocked := false;
    begin insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (org_a, col_a, ad2, 2); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B linked an ad for A';

    -- ---- People see only the ads their own brand found ------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.top_ads) = 1 and (select brand_name from public.top_ads) = 'Dew Co', 'FAIL: A sees the wrong ads';
    assert private.can_see_ad(ad1) and not private.can_see_ad(ad2), 'FAIL: ad video access is wrong for A';
    blocked := false;
    begin perform raw from public.top_ads; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: people can read the raw ad data';
    blocked := false;
    begin insert into public.top_ads (external_id) values ('7400000000000000009'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote to the ad library';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.top_ads) = 1 and (select brand_name from public.top_ads) = 'Other Co', 'FAIL: B sees A''s ads';
    assert (select count(*) from public.content_collections where org_id = org_a) = 0, 'FAIL: B sees A''s collections';

    -- ---- Demo brand can't switch it on; anon sees nothing ---------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.discover_settings set enabled = false where org_id = org_a;
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin update public.discover_settings set enabled = true where org_id = org_a; exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand switched on the weekly refresh';
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.top_ads; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads the ad library';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
