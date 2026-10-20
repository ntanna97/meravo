-- Lock test: creator_posts and post_checks (posted-video check).
-- Proves: a link can only be added once the creator is marked "Posted"; brands can't see or add to each
-- other's posts and checks; people can't write a verdict themselves (only the kitchen can); the demo
-- brand can't start checks; the kitchen reads and fills only its own brand.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; post_a uuid; check_a uuid;
  link constant text := 'https://www.tiktok.com/@glowgirl/video/7412345678901234567';
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'post-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'post-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Post Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Post Brand B');

    perform set_config('role', admin_role, true);
    insert into public.products (org_id, name) values (org_a, 'Dew Drop') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'glowgirl') returning id into cr_a;

    -- ---- A link needs the creator to be marked "Posted" first --------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.creator_posts (org_id, creator_id, product_id, url) values (org_a, cr_a, prod_a, link);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a link was added before the creator was marked posted';
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'posted');
    insert into public.creator_posts (org_id, creator_id, product_id, url) values (org_a, cr_a, prod_a, link) returning id into post_a;
    assert (select tiktok_id from public.creator_posts where id = post_a) = '7412345678901234567', 'FAIL: video id not read from the link';
    blocked := false;
    begin insert into public.creator_posts (org_id, creator_id, product_id, url) values (org_a, cr_a, prod_a, 'https://evil.com/x');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a non-TikTok link was accepted';

    -- ---- Requests start empty: nobody can write a verdict by hand ------------------------------
    insert into public.post_checks (org_id, post_id) values (org_a, post_a) returning id into check_a;
    blocked := false;
    begin insert into public.post_checks (org_id, post_id, verdict) values (org_a, post_a, 'pass');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote a verdict';
    blocked := false;
    begin update public.post_checks set verdict = 'pass' where id = check_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed a verdict';
    blocked := false;
    begin insert into public.post_checks (org_id, post_id) values (org_a, post_a); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two checks ran at once for one video';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creator_posts) = 0, 'FAIL: B sees A posts';
    assert (select count(*) from public.post_checks) = 0, 'FAIL: B sees A checks';
    blocked := false;
    begin insert into public.post_checks (org_id, post_id) values (org_a, post_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B started a check for A';
    blocked := false;
    begin insert into public.post_checks (org_id, post_id) values (org_b, post_a); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B pointed a check at A''s video';
    blocked := false;
    begin insert into public.creator_posts (org_id, creator_id, product_id, url) values (org_b, cr_a, prod_a, link || '9');
    exception when foreign_key_violation or check_violation then blocked := true; end;
    assert blocked, 'FAIL: B added a post for A''s creator';

    -- ---- Kitchen reads and fills only its brand --------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.post_checks) = 0, 'FAIL: kitchen B sees A checks';
    update public.post_checks set verdict = 'pass' where id = check_a;
    perform set_config('app.org_id', org_a::text, true);
    assert (select verdict from public.post_checks where id = check_a) is null, 'FAIL: kitchen B changed A''s check';
    update public.post_checks set status = 'completed', verdict = 'fix' where id = check_a;
    assert (select verdict from public.post_checks where id = check_a) = 'fix', 'FAIL: kitchen A should fill its check';
    blocked := false;
    begin insert into public.post_checks (org_id, post_id) values (org_a, post_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen started a check';

    -- ---- Demo brand can't start checks ----------------------------------------------------------
    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.post_checks (org_id, post_id) values (org_a, post_a); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand started a paid check';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.post_checks; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads checks';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
