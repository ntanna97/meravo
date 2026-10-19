-- Cross-tenant leakage test: Brand A must never see or touch Brand B.
-- Runs inside a transaction and ROLLS BACK, so it leaves no data behind.
-- Any failed check raises an error and the whole run fails loudly.
-- Run with: Supabase SQL editor, or `psql "$DATABASE_URL" -f tests/tenancy/<file>.sql`.

begin;

-- Two pretend people.
insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-4000-a000-00000000000a', 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-a000-00000000000b', 'tenancy-test-b@example.com', 'authenticated', 'authenticated');

-- ---- Person A signs in and creates Brand A -------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);

create temp table if not exists _ids (k text primary key, v uuid) on commit drop;
grant all on _ids to authenticated;
insert into _ids values ('org_a', public.create_organization('Tenancy Test Brand A'));

do $$
begin
  assert (select count(*) from public.organizations) = 1,
    'FAIL: A should see exactly 1 brand (their own)';
  assert (select count(*) from public.memberships) = 1,
    'FAIL: A should see exactly 1 membership';
  assert (select role from public.memberships) = 'owner',
    'FAIL: creator should be owner';
end $$;

-- ---- Person B signs in and creates Brand B -------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000000b","role":"authenticated"}', true);
insert into _ids values ('org_b', public.create_organization('Tenancy Test Brand B'));

do $$
declare
  org_a uuid := (select v from _ids where k = 'org_a');
  org_b uuid := (select v from _ids where k = 'org_b');
  blocked boolean;
begin
  -- B sees only B.
  assert (select count(*) from public.organizations) = 1,
    'FAIL: B should see exactly 1 brand';
  assert not exists (select 1 from public.organizations where id = org_a),
    'FAIL: B can see Brand A';
  assert not exists (select 1 from public.memberships where org_id = org_a),
    'FAIL: B can see Brand A memberships';

  -- B cannot sneak into Brand A.
  blocked := false;
  begin
    insert into public.memberships (org_id, user_id, role)
    values (org_a, '00000000-0000-4000-a000-00000000000b', 'owner');
  exception when insufficient_privilege then blocked := true;
  end;
  assert blocked, 'FAIL: B could add themselves to Brand A';

  -- B cannot rename or delete Brand A (rows are invisible, so 0 rows change).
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
end $$;

-- ---- Signed-out visitor sees nothing -------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare blocked boolean := false;
begin
  begin
    perform 1 from public.organizations;
  exception when insufficient_privilege then blocked := true;
  end;
  assert blocked, 'FAIL: signed-out visitor can read organizations';

  blocked := false;
  begin
    perform public.create_organization('anon brand');
  exception when insufficient_privilege then blocked := true;
  end;
  assert blocked, 'FAIL: signed-out visitor can create a brand';
end $$;

-- ---- Every public table must have RLS on ---------------------------------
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
