-- Cross-tenant leakage test: organizations and memberships.
-- One self-contained block: works in the Supabase SQL Editor, psql, or the connector.
-- Everything happens inside an inner block that is undone at the end, so no data is left behind.
-- Any FAIL raises an error and stops the run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  org_a uuid; org_b uuid;
  blocked boolean;
  n integer;
begin
  begin -- inner block: rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    -- ---- Person A creates Brand A -------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Tenancy Test Brand A');

    assert (select count(*) from public.organizations) = 1, 'FAIL: A should see exactly 1 brand';
    assert (select count(*) from public.memberships) = 1, 'FAIL: A should see exactly 1 membership';
    assert (select role from public.memberships) = 'owner', 'FAIL: creator should be owner';

    -- ---- Person B creates Brand B and tries to reach Brand A ----------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Tenancy Test Brand B');

    assert (select count(*) from public.organizations) = 1, 'FAIL: B should see exactly 1 brand';
    assert not exists (select 1 from public.organizations where id = org_a), 'FAIL: B can see Brand A';
    assert not exists (select 1 from public.memberships where org_id = org_a), 'FAIL: B can see Brand A memberships';

    blocked := false;
    begin
      insert into public.memberships (org_id, user_id, role) values (org_a, user_b, 'owner');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could add themselves to Brand A';

    blocked := false;
    begin
      update public.organizations set name = 'hacked' where id = org_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could run an update on organizations';

    blocked := false;
    begin
      delete from public.organizations where id = org_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could run a delete on organizations';

    -- ---- Signed-out visitor --------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.organizations; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: signed-out visitor can read organizations';
    blocked := false;
    begin perform public.create_organization('anon brand'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: signed-out visitor can create a brand';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- all test data and role changes are now rolled back
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
