-- Kitchen (background job) lock test: the meravo_worker login can only ever act for the
-- one brand a job declares, and sees nothing if it forgets to declare one.
-- One self-contained block; everything inside is rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid;
  blocked boolean;
  n integer;
begin
  -- The worker login must never have master powers.
  assert (select not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb
          from pg_roles where rolname = 'meravo_worker'),
    'FAIL: meravo_worker has master powers';

  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    -- Two brands, one product each, created the normal way.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Kitchen Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Kitchen Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;

    -- ---- Kitchen job that FORGETS to say which brand -------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', '', true);
    assert (select count(*) from public.organizations) = 0, 'FAIL: undeclared job can see brands';
    assert (select count(*) from public.products) = 0, 'FAIL: undeclared job can see products';
    blocked := false;
    begin
      insert into public.products (org_id, name) values (org_a, 'sneaky');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: undeclared job could add a product';

    -- ---- Kitchen job working for Brand A -------------------------------------
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.organizations) = 1, 'FAIL: A job should see exactly 1 brand';
    assert (select count(*) from public.products) = 1, 'FAIL: A job should see exactly 1 product';
    assert not exists (select 1 from public.products where id = prod_b), 'FAIL: A job can see B product';

    -- It can do its real work on A...
    insert into public.products (org_id, name) values (org_a, 'Imported Serum A2');
    update public.products set size = '30 ml' where id = prod_a;
    get diagnostics n = row_count;
    assert n = 1, 'FAIL: A job could not update its own product';

    -- ...but never touch B.
    blocked := false;
    begin
      insert into public.products (org_id, name) values (org_b, 'planted in B');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: A job could add a product to Brand B';

    update public.products set name = 'hacked' where id = prod_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job changed a B product';
    delete from public.products where id = prod_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job deleted a B product';

    blocked := false;
    begin
      update public.products set org_id = org_b where id = prod_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: A job could move a product into Brand B';

    -- No back doors: can't make brands, can't touch the diary, can't read the user list.
    blocked := false;
    begin perform public.create_organization('kitchen brand'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen could create a brand';
    blocked := false;
    begin insert into public.audit_events (org_id, table_name, action) values (org_a, 'x', 'insert');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen could forge audit history';
    blocked := false;
    begin perform 1 from auth.users; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen can read the user list';

    -- Switching brands mid-job switches what it sees (no leftovers from A).
    perform set_config('app.org_id', org_b::text, true);
    assert not exists (select 1 from public.products where org_id = org_a), 'FAIL: B job can see A products';

    -- Admin view: B's product is untouched.
    perform set_config('role', admin_role, true);
    assert (select name from public.products where id = prod_b) = 'Serum B', 'FAIL: B product was changed';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
