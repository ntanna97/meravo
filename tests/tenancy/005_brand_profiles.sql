-- Lock test: brand_profiles (brand memory).
-- One self-contained block; everything inside is rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prof_a uuid;
  blocked boolean;
  n integer;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    -- ---- A writes its brand memory ---------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Memory Test Brand A');
    insert into public.brand_profiles (org_id, positioning, banned_phrases, updated_by)
      values (org_a, 'Gentle science skincare', array['cure'], user_b) -- tries to blame B
      returning id into prof_a;
    assert (select updated_by from public.brand_profiles where id = prof_a) = user_a,
      'FAIL: updated_by was not stamped with the real editor';
    assert exists (select 1 from public.audit_events where row_id = prof_a), 'FAIL: change not in history';

    blocked := false;
    begin delete from public.brand_profiles where id = prof_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: brand memory could be deleted';

    blocked := false;
    begin insert into public.brand_profiles (org_id, channel_priorities) values (org_a, array['myspace']);
    exception when check_violation or unique_violation then blocked := true; end;
    assert blocked, 'FAIL: bad channel value accepted';

    -- ---- B tries to reach A ------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Memory Test Brand B');
    assert not exists (select 1 from public.brand_profiles where org_id = org_a), 'FAIL: B can see A brand memory';

    update public.brand_profiles set positioning = 'hacked' where org_id = org_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: B changed A brand memory';

    blocked := false;
    begin insert into public.brand_profiles (org_id, positioning) values (org_a, 'planted');
    exception when insufficient_privilege or unique_violation then blocked := true; end;
    assert blocked, 'FAIL: B could write brand memory for A';

    insert into public.brand_profiles (org_id, positioning) values (org_b, 'B memory');
    blocked := false;
    begin update public.brand_profiles set org_id = org_a where org_id = org_b;
    exception when insufficient_privilege or unique_violation then blocked := true; end;
    assert blocked, 'FAIL: B could move its brand memory onto A';

    -- ---- Kitchen ------------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.brand_profiles) = 1, 'FAIL: A job should see exactly 1 brand memory';
    assert not exists (select 1 from public.brand_profiles where org_id = org_b), 'FAIL: A job can see B memory';
    blocked := false;
    begin update public.brand_profiles set positioning = 'kitchen edit' where org_id = org_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen could edit brand memory';
    perform set_config('app.org_id', '', true);
    assert (select count(*) from public.brand_profiles) = 0, 'FAIL: undeclared job can see brand memory';

    -- ---- Signed-out visitor -----------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.brand_profiles; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read brand memory';

    perform set_config('role', admin_role, true);
    assert (select positioning from public.brand_profiles where org_id = org_a) = 'Gentle science skincare',
      'FAIL: A brand memory was changed';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
