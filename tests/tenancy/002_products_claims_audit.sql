-- Cross-tenant leakage test: products, product_claims, audit_events.
-- Runs in a transaction and ROLLS BACK. Any FAIL raises an error.

begin;

insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-4000-a000-00000000000a', 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-a000-00000000000b', 'tenancy-test-b@example.com', 'authenticated', 'authenticated');

create temp table _ids (k text primary key, v uuid) on commit drop;
grant all on _ids to authenticated;

set local role authenticated;

-- ---- A: brand, product, claim ---------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);
insert into _ids values ('org_a', public.create_organization('Tenancy Brand A'));
with x as (
  insert into public.products (org_id, name, price_cents)
  values ((select v from _ids where k = 'org_a'), 'Serum A', 2800)
  returning id
)
insert into _ids select 'prod_a', id from x;
with x as (
  insert into public.product_claims (org_id, product_id, claim_text)
  values ((select v from _ids where k = 'org_a'), (select v from _ids where k = 'prod_a'), 'Hydrates for 24 hours')
  returning id
)
insert into _ids select 'claim_a', id from x;

do $$
declare
  claim_a uuid := (select v from _ids where k = 'claim_a');
  blocked boolean;
begin
  assert (select count(*) from public.products) = 1, 'FAIL: A should see 1 product';
  assert (select count(*) from public.product_claims) = 1, 'FAIL: A should see 1 claim';
  assert (select status from public.product_claims where id = claim_a) = 'unverified',
    'FAIL: new claims must start unverified';

  -- No source → cannot be verified.
  blocked := false;
  begin
    update public.product_claims set status = 'verified' where id = claim_a;
  exception when check_violation then blocked := true;
  end;
  assert blocked, 'FAIL: claim was verified without a source';

  -- With a source → verified, and stamped with who/when.
  update public.product_claims
    set status = 'verified', source_type = 'lab_report', source_url = 'https://example.com/lab.pdf'
    where id = claim_a;
  assert (select verified_by from public.product_claims where id = claim_a)
    = '00000000-0000-4000-a000-00000000000a', 'FAIL: verified_by not stamped';

  -- Diary recorded it, and A can read it but never change it.
  assert (select count(*) from public.audit_events) >= 3, 'FAIL: audit history missing events';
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
    insert into public.audit_events (org_id, table_name, action) values (gen_random_uuid(), 'x', 'insert');
  exception when insufficient_privilege then blocked := true;
  end;
  assert blocked, 'FAIL: A could forge audit history';
end $$;

-- ---- B: tries everything against A ----------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
insert into _ids values ('org_b', public.create_organization('Tenancy Brand B'));
with x as (
  insert into public.products (org_id, name)
  values ((select v from _ids where k = 'org_b'), 'Serum B')
  returning id
)
insert into _ids select 'prod_b', id from x;

do $$
declare
  org_a   uuid := (select v from _ids where k = 'org_a');
  org_b   uuid := (select v from _ids where k = 'org_b');
  prod_a  uuid := (select v from _ids where k = 'prod_a');
  claim_a uuid := (select v from _ids where k = 'claim_a');
  blocked boolean;
  n integer;
begin
  -- Can't see.
  assert (select count(*) from public.products) = 1, 'FAIL: B should see only its own product';
  assert not exists (select 1 from public.products where id = prod_a), 'FAIL: B can see A product';
  assert not exists (select 1 from public.product_claims where id = claim_a), 'FAIL: B can see A claim';
  assert not exists (select 1 from public.audit_events where org_id = org_a), 'FAIL: B can see A audit history';

  -- Can't add into A.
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

  -- Can't attach own claim to A's product (same-brand guarantee).
  blocked := false;
  begin
    insert into public.product_claims (org_id, product_id, claim_text) values (org_b, prod_a, 'smuggled');
  exception when foreign_key_violation then blocked := true;
  end;
  assert blocked, 'FAIL: B could attach a claim to Brand A product';

  -- Can't move own product into A.
  blocked := false;
  begin
    update public.products set org_id = org_a where org_id = org_b;
  exception when insufficient_privilege then blocked := true;
  end;
  assert blocked, 'FAIL: B could move a product into Brand A';

  -- Can't change or delete A's rows (invisible → 0 rows touched).
  update public.products set name = 'hacked' where id = prod_a;
  get diagnostics n = row_count;
  assert n = 0, 'FAIL: B updated A product';
  delete from public.product_claims where id = claim_a;
  get diagnostics n = row_count;
  assert n = 0, 'FAIL: B deleted A claim';
end $$;

-- ---- Confirm A's data untouched (as admin) ---------------------------------
reset role;
do $$
begin
  assert (select name from public.products where id = (select v from _ids where k = 'prod_a')) = 'Serum A',
    'FAIL: A product was changed by B';
  assert exists (select 1 from public.product_claims where id = (select v from _ids where k = 'claim_a')),
    'FAIL: A claim was deleted by B';
end $$;

-- ---- Signed-out visitor ----------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare blocked boolean;
begin
  blocked := false;
  begin perform 1 from public.products; exception when insufficient_privilege then blocked := true; end;
  assert blocked, 'FAIL: anon can read products';
  blocked := false;
  begin perform 1 from public.product_claims; exception when insufficient_privilege then blocked := true; end;
  assert blocked, 'FAIL: anon can read claims';
  blocked := false;
  begin perform 1 from public.audit_events; exception when insufficient_privilege then blocked := true; end;
  assert blocked, 'FAIL: anon can read audit history';
end $$;

-- ---- Every public table must have RLS on ----------------------------------
reset role;
do $$
declare unlocked text;
begin
  select string_agg(tablename, ', ') into unlocked
  from pg_tables where schemaname = 'public' and not rowsecurity;
  assert unlocked is null, 'FAIL: tables without RLS: ' || coalesce(unlocked, '');
end $$;

select 'ALL TENANCY TESTS PASSED' as result;

rollback;
