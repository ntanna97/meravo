-- Cross-tenant leakage test: products, product_claims, audit_events.
-- One self-contained block: works in the Supabase SQL Editor, psql, or the connector.
-- Everything happens inside an inner block that is undone at the end, so no data is left behind.
-- Any FAIL raises an error and stops the run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; claim_a uuid;
  blocked boolean;
  n integer;
  admin_role constant text := current_user;
begin
  begin -- inner block: everything in here is rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    -- ---- Person A ---------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);

    org_a := public.create_organization('Tenancy Brand A');
    insert into public.products (org_id, name, price_cents) values (org_a, 'Serum A', 2800) returning id into prod_a;
    insert into public.product_claims (org_id, product_id, claim_text)
      values (org_a, prod_a, 'Hydrates for 24 hours') returning id into claim_a;

    assert (select count(*) from public.products) = 1, 'FAIL: A should see 1 product';
    assert (select count(*) from public.product_claims) = 1, 'FAIL: A should see 1 claim';
    assert (select status from public.product_claims where id = claim_a) = 'unverified',
      'FAIL: new claims must start unverified';

    blocked := false;
    begin
      update public.product_claims set status = 'verified' where id = claim_a;
    exception when check_violation then blocked := true;
    end;
    assert blocked, 'FAIL: claim was verified without a source';

    update public.product_claims
      set status = 'verified', source_type = 'lab_report', source_url = 'https://example.com/lab.pdf'
      where id = claim_a;
    assert (select verified_by from public.product_claims where id = claim_a) = user_a,
      'FAIL: verified_by not stamped';

    assert (select count(*) from public.audit_events where org_id = org_a) >= 3,
      'FAIL: audit history missing events';
    blocked := false;
    begin
      delete from public.audit_events where row_id = claim_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: A could erase audit history';
    blocked := false;
    begin
      update public.audit_events set action = 'insert' where row_id = claim_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: A could rewrite audit history';
    blocked := false;
    begin
      insert into public.audit_events (org_id, table_name, action) values (org_a, 'x', 'insert');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: A could forge audit history';

    -- ---- Person B tries everything against A ------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Tenancy Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;

    assert (select count(*) from public.products) = 1, 'FAIL: B should see only its own product';
    assert not exists (select 1 from public.products where id = prod_a), 'FAIL: B can see A product';
    assert not exists (select 1 from public.product_claims where id = claim_a), 'FAIL: B can see A claim';
    assert not exists (select 1 from public.audit_events where org_id = org_a), 'FAIL: B can see A history';

    blocked := false;
    begin
      insert into public.products (org_id, name) values (org_a, 'planted');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could add a product to Brand A';

    blocked := false;
    begin
      insert into public.product_claims (org_id, product_id, claim_text) values (org_a, prod_a, 'planted');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could add a claim to Brand A';

    blocked := false;
    begin
      insert into public.product_claims (org_id, product_id, claim_text) values (org_b, prod_a, 'smuggled');
    exception when foreign_key_violation then blocked := true;
    end;
    assert blocked, 'FAIL: B could attach a claim to Brand A product';

    blocked := false;
    begin
      update public.products set org_id = org_a where id = prod_b;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could move a product into Brand A';

    update public.products set name = 'hacked' where id = prod_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: B updated A product';
    delete from public.product_claims where id = claim_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: B deleted A claim';

    -- ---- Admin view: A's data untouched ------------------------------------
    perform set_config('role', admin_role, true);
    assert (select name from public.products where id = prod_a) = 'Serum A', 'FAIL: A product was changed by B';
    assert exists (select 1 from public.product_claims where id = claim_a), 'FAIL: A claim was deleted by B';

    -- ---- Signed-out visitor -------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.products; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read products';
    blocked := false;
    begin perform 1 from public.product_claims; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read claims';
    blocked := false;
    begin perform 1 from public.audit_events; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read audit history';

    -- Undo everything above.
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- all test data and role changes are now rolled back
  end;

  -- Every public table must have RLS on.
  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
