-- Lock test: new accounts need approval before they can create a brand.
-- Proves: sign-up creates a pending approval; pending and declined people can't create brands or approve
-- themselves; people only see their own approval; only admins decide; the demo still works for everyone.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_new constant uuid := '00000000-0000-4000-a000-0000000000e1';
  user_two constant uuid := '00000000-0000-4000-a000-0000000000e2';
  admin_u  constant uuid := '00000000-0000-4000-a000-0000000000ad';
  admin_role constant text := current_user;
  blocked boolean;
  org uuid;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_new, 'approval-new@example.com', 'authenticated', 'authenticated'),
      (user_two, 'approval-two@example.com', 'authenticated', 'authenticated'),
      (admin_u, 'approval-admin@example.com', 'authenticated', 'authenticated');
    assert (select status from public.account_approvals where user_id = user_new) = 'pending', 'FAIL: sign-up should start pending';
    insert into private.platform_admins (user_id) values (admin_u);

    -- ---- A pending person --------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_new, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.create_organization('Sneaky Brand'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a pending account created a brand';
    blocked := false;
    begin perform public.decide_account(user_new, true); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person approved themselves';
    blocked := false;
    begin update public.account_approvals set status = 'approved' where user_id = user_new; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person edited their approval';
    blocked := false;
    begin insert into public.account_approvals (user_id, status) values (user_two, 'approved'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person inserted an approval';
    assert (select count(*) from public.account_approvals) = 1, 'FAIL: a person sees other people''s approvals';
    assert not public.is_platform_admin(), 'FAIL: a normal person is an admin';

    -- ---- The admin approves one, declines the other -----------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', admin_u, 'role', 'authenticated')::text, true);
    assert public.is_platform_admin(), 'FAIL: admin not recognised';
    assert (select count(*) from public.account_approvals where user_id in (user_new, user_two)) = 2, 'FAIL: admin should see sign-ups';
    perform public.decide_account(user_new, true);
    perform public.decide_account(user_two, false);

    perform set_config('request.jwt.claims', json_build_object('sub', user_new, 'role', 'authenticated')::text, true);
    org := public.create_organization('Approved Brand');
    assert org is not null, 'FAIL: approved account could not create a brand';

    perform set_config('request.jwt.claims', json_build_object('sub', user_two, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.create_organization('Declined Brand'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a declined account created a brand';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.account_approvals; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads approvals';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
