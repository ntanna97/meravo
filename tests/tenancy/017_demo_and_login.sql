-- Lock test: the demo brand, anonymous demo visitors, and the TRUNCATE fix.
-- Proves: demo visitors only ever see the demo brand; they can't create brands, start AI, collection or
-- imports, or reset the demo; non-members get the normal "no access" (nothing leaks about the demo);
-- only the demo's owner can reset it; nobody can flip a brand into a demo or empty a table with TRUNCATE.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a'; -- a real brand's owner
  user_o  constant uuid := '00000000-0000-4000-a000-00000000000c'; -- the demo's owner
  user_v  constant uuid := '00000000-0000-4000-a000-00000000000d'; -- an anonymous demo visitor
  demo    constant uuid := '00000000-0000-4000-a000-0000000de300';
  admin_role constant text := current_user;
  org_a uuid; prod_demo uuid; got uuid;
  blocked boolean;
  code text;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role, is_anonymous) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated', false),
      (user_o, 'tenancy-test-o@example.com', 'authenticated', 'authenticated', false),
      (user_v, null, 'authenticated', 'authenticated', true);
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)
    insert into public.organizations (id, name, created_by, is_demo) values (demo, 'Test Demo Brand', user_o, true);
    insert into public.memberships (org_id, user_id, role) values (demo, user_o, 'owner');
    insert into public.products (id, org_id, name) values (gen_random_uuid(), demo, 'Demo Serum') returning id into prod_demo;
    insert into private.demo_seed (id, org_id, org_name, base_date, steps) values (1, demo, 'Test Demo Brand', '2026-10-19', '[]')
      on conflict (id) do update set org_id = excluded.org_id, org_name = excluded.org_name, steps = excluded.steps;

    -- ---- A real brand owner -------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated', 'is_anonymous', false)::text, true);
    org_a := public.create_organization('Demo Test Brand A');
    assert (select count(*) from public.organizations where id = demo) = 0, 'FAIL: non-member sees the demo brand';
    blocked := false; code := null;
    begin insert into public.hypothesis_runs (org_id, product_id) values (demo, prod_demo);
    exception when others then blocked := true; code := sqlstate; end;
    assert blocked and code = '42501', 'FAIL: non-member should get plain "no access" on the demo, got ' || coalesce(code, 'success');
    blocked := false;
    begin update public.organizations set is_demo = true where id = org_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a user could flip their brand into a demo';
    blocked := false;
    begin truncate public.product_claims;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a user could TRUNCATE product_claims (wipes every brand)';
    blocked := false;
    begin perform public.reset_demo();
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a non-owner reset the demo';

    -- ---- An anonymous demo visitor ------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_v, 'role', 'authenticated', 'is_anonymous', true)::text, true);
    got := public.join_demo();
    assert got = demo, 'FAIL: join_demo should return the demo brand';
    perform public.join_demo(); -- twice is fine
    assert (select count(*) from public.organizations) = 1, 'FAIL: demo visitor sees more than the demo brand';
    assert (select count(*) from public.organizations where id = org_a) = 0, 'FAIL: demo visitor sees a real brand';
    assert (select count(*) from public.products where org_id = demo) = 1, 'FAIL: demo visitor should see demo products';
    blocked := false;
    begin perform public.create_organization('Sneaky Brand');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitor created a brand';
    blocked := false;
    begin insert into public.hypothesis_runs (org_id, product_id) values (demo, prod_demo);
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: demo visitor started AI ideas';
    blocked := false;
    begin insert into public.listing_drafts (org_id, product_id) values (demo, prod_demo);
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: demo visitor started an AI listing';
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, rows) values (demo, 'shop_videos', 'v.csv', '[{}]');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: demo visitor started an import';
    blocked := false;
    begin insert into public.fact_checks (org_id, product_id) values (demo, prod_demo);
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: demo visitor started a fact check';
    blocked := false;
    begin perform public.reset_demo();
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: demo visitor reset the demo';

    -- ---- The kitchen for the demo brand can tell it's a demo (the AI doorway refuses) -----------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', demo::text, true);
    assert (select is_demo from public.organizations where id = demo), 'FAIL: kitchen cannot see the demo flag';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.organizations where id = demo) = 0, 'FAIL: kitchen A sees the demo brand';

    -- ---- The demo owner resets it: visitors are removed, the owner stays -----------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_o, 'role', 'authenticated', 'is_anonymous', false)::text, true);
    assert public.reset_demo() = demo, 'FAIL: owner reset';
    perform set_config('role', admin_role, true);
    assert not exists (select 1 from public.memberships where org_id = demo and user_id = user_v), 'FAIL: reset should remove demo visitors';
    assert exists (select 1 from public.memberships where org_id = demo and user_id = user_o and role = 'owner'), 'FAIL: reset should keep the owner';
    assert (select is_demo from public.organizations where id = demo), 'FAIL: demo flag lost on reset';
    assert exists (select 1 from public.organizations where id = org_a), 'FAIL: reset touched a real brand';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform public.join_demo(); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can call join_demo';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
