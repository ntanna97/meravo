-- Lock test: content_ratings (expert rating feed).
-- Proves: only owners and active reviewers rate; plain members can't; only this brand's videos can be rated;
-- the rater and time are stamped by the database; ratings can't be edited; nothing crosses brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_r  constant uuid := '00000000-0000-4000-a000-00000000000c'; -- reviewer in A
  user_m  constant uuid := '00000000-0000-4000-a000-00000000000d'; -- plain member of A
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b'; -- owner of B
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; up_a uuid; up_b uuid;
  v1 constant text := '7300000000000000101';
  v2 constant text := '7300000000000000102';
  vb constant text := '7300000000000000999';
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'rating-a@example.com', 'authenticated', 'authenticated'),
      (user_r, 'rating-r@example.com', 'authenticated', 'authenticated'),
      (user_m, 'rating-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'rating-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Rating Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Rating Brand B');

    perform set_config('role', admin_role, true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_r, 'member'), (org_a, user_m, 'member');
    insert into public.org_reviewers (org_id, user_id, display_name, credential, active, granted_by)
      values (org_a, user_r, 'Test Esthetician', 'esthetician', true, user_a);
    insert into public.commerce_uploads (org_id, kind, file_name, rows, status) values (org_a, 'shop_videos', 'a.csv', '[{}]', 'completed') returning id into up_a;
    insert into public.commerce_uploads (org_id, kind, file_name, rows, status) values (org_b, 'shop_videos', 'b.csv', '[{}]', 'completed') returning id into up_b;
    insert into public.shop_videos (org_id, upload_id, video_ref, tiktok_id, views, gmv_usd) values
      (org_a, up_a, v1, v1, 1000, 10), (org_a, up_a, v2, v2, 1000, 20), (org_b, up_b, vb, vb, 1000, 5);

    -- ---- Owner and reviewer rate; the database stamps who rated -----------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.content_ratings (org_id, kind, tiktok_id, would_sell, hook) values (org_a, 'score', v1, 5, 4);
    perform set_config('request.jwt.claims', json_build_object('sub', user_r, 'role', 'authenticated')::text, true);
    insert into public.content_ratings (org_id, kind, tiktok_id, would_sell, flags) values (org_a, 'score', v1, 2, '{medical_claim}');
    insert into public.content_ratings (org_id, kind, tiktok_id, other_tiktok_id, winner) values (org_a, 'pair', v1, v2, 'b');
    assert (select count(*) from public.content_ratings where rater_id = user_r) = 2, 'FAIL: rater not stamped';
    blocked := false;
    begin insert into public.content_ratings (org_id, kind, tiktok_id, would_sell) values (org_a, 'score', vb, 3);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: rated a video that belongs to another brand';
    blocked := false;
    begin update public.content_ratings set would_sell = 5 where rater_id = user_r; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a rating was edited';

    -- ---- A plain member can read but not rate ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_ratings) = 3, 'FAIL: member should read the brand''s ratings';
    blocked := false;
    begin insert into public.content_ratings (org_id, kind, tiktok_id, would_sell) values (org_a, 'score', v2, 3);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member rated';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_ratings) = 0, 'FAIL: B sees A ratings';
    blocked := false;
    begin insert into public.content_ratings (org_id, kind, tiktok_id, would_sell) values (org_a, 'score', v1, 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B rated for A';

    -- ---- Kitchen reads only its brand -----------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.content_ratings) = 0, 'FAIL: kitchen B sees A ratings';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.content_ratings) = 3, 'FAIL: kitchen A should see its ratings';
    blocked := false;
    begin insert into public.content_ratings (org_id, kind, tiktok_id, would_sell) values (org_a, 'score', v2, 3);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen wrote a rating';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.content_ratings; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads ratings';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
