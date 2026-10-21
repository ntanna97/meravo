-- Lock test: the public skincare sales tracker (market_products / market_snapshots / market_runs).
-- Shared market data (no brand in it): approved accounts read, only the kitchen writes, nobody else.
-- Run AFTER supabase/migrations/20261021020000_market_sales_tracker.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_ok constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_wait constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  prod uuid; blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_ok, 'mk-ok@example.com', 'authenticated', 'authenticated'),
      (user_wait, 'mk-wait@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email = 'mk-ok@example.com';

    -- ---- Only the kitchen writes (no brand declared) --------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', '', true);
    insert into public.market_products (external_id, title, latest_sold_count) values ('1729527313880399001', 'Test Glow Serum', 1000) returning id into prod;
    insert into public.market_snapshots (product_id, snapshot_date, sold_count) values (prod, date '2026-10-20', 1000), (prod, date '2026-10-21', 1100);
    insert into public.market_runs (snapshot_date) values (date '2030-01-01');
    blocked := false;
    begin insert into public.market_runs (snapshot_date) values (date '2030-01-01'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two snapshots were taken on the same day';
    blocked := false;
    begin insert into public.market_snapshots (product_id, snapshot_date, sold_count) values (prod, date '2026-10-22', -5); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a negative sold count was saved';

    -- ---- Approved accounts read; waiting accounts and anon see nothing -----------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_ok, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.market_products where id = prod) = 1, 'FAIL: an approved account cannot read products';
    assert (select count(*) from public.market_snapshots where product_id = prod) = 2, 'FAIL: an approved account cannot read snapshots';
    blocked := false;
    begin insert into public.market_products (external_id, title) values ('1729527313880399002', 'Fake'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person added a market product';
    blocked := false;
    begin update public.market_snapshots set sold_count = 999999 where product_id = prod; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed a sold count';
    blocked := false;
    begin insert into public.market_runs (snapshot_date) values (date '2030-01-02'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person recorded a tracker run';
    blocked := false;
    begin perform 1 from public.market_snapshots_2026_10; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person read a monthly sub-table directly';

    perform set_config('request.jwt.claims', json_build_object('sub', user_wait, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.market_products) = 0 and (select count(*) from public.market_snapshots) = 0,
      'FAIL: an account waiting for approval can read market data';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.market_products; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads market data';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
