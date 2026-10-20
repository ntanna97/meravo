-- Lock test: commerce_uploads, shop_order_lines + ad_spend_daily (partitioned by month),
-- economics_daily(), economics_by_product(), product unit costs.
-- Proves: only the kitchen saves order/spend rows, only for its own brand; order files are never
-- stored; the newest upload wins; the money maths is right; monthly sub-tables can't be reached
-- directly; nothing crosses brands. One self-contained block, rolled back at the end.
-- Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; up_old uuid; up_new uuid; up_ads uuid;
  r record;
  blocked boolean;
  n integer;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Economics Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Dew Serum') returning id into prod_a;
    update public.products set unit_cost_cents = 500 where id = prod_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Economics Test Brand B');

    -- ---- Uploads --------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, file_path, rows) values (org_a, 'shop_orders', 'o.csv', org_a::text || '/o.csv', '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an orders file (with shopper details) could be stored';
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'shop_orders', 'old.csv', '[{}]') returning id into up_old;
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'shop_orders', 'new.csv', '[{}]') returning id into up_new;
    insert into public.commerce_uploads (org_id, kind, file_name, file_path, rows) values (org_a, 'ad_spend', 'ads.csv', org_a::text || '/ads.csv', '[{}]') returning id into up_ads;

    blocked := false;
    begin update public.commerce_uploads set status = 'completed' where id = up_new;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user faked an upload result';
    blocked := false;
    begin insert into public.shop_order_lines (org_id, upload_id, order_ref, line_no, order_date, status, product_name, quantity, net_sales_usd)
      values (org_a, up_new, 'x', 1, '2026-10-01', 'completed', 'x', 1, 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote order rows';
    blocked := false;
    begin insert into public.ad_spend_daily (org_id, upload_id, day, campaign, spend_usd) values (org_a, up_ads, '2026-10-01', 'c', 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote ad spend rows';

    -- ---- Kitchen for A saves rows ---------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.shop_order_lines (org_id, upload_id, order_ref, line_no, order_date, status, product_id, product_name, quantity, net_sales_usd, refund_usd) values
      (org_a, up_old, 'O1', 1, '2026-10-01', 'completed', prod_a, 'Dew Serum 30ml', 1, 10, 0),   -- replaced by the newer upload
      (org_a, up_new, 'O1', 1, '2026-10-01', 'completed', prod_a, 'Dew Serum 30ml', 2, 56, 0),
      (org_a, up_new, 'O2', 1, '2026-10-01', 'refunded', prod_a, 'Dew Serum 30ml', 1, 28, 28),
      (org_a, up_new, 'O3', 1, '2026-10-01', 'cancelled', prod_a, 'Dew Serum 30ml', 5, 140, 0), -- left out
      (org_a, up_new, 'O4', 1, '2026-10-01', 'completed', null, 'Mystery balm', 1, 12, 0),       -- no cost known
      (org_a, up_new, 'O5', 1, '2030-06-01', 'completed', prod_a, 'Dew Serum 30ml', 1, 28, 0);   -- lands in the default sub-table
    insert into public.ad_spend_daily (org_id, upload_id, day, campaign, spend_usd, gmv_usd) values (org_a, up_ads, '2026-10-01', 'Prospecting', 40, 56);
    update public.commerce_uploads set status = 'completed' where id in (up_old, up_new, up_ads);

    blocked := false;
    begin insert into public.ad_spend_daily (org_id, upload_id, day, campaign, spend_usd) values (org_b, up_ads, '2026-10-02', 'c', 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A wrote spend for B';
    blocked := false;
    begin perform 1 from public.shop_order_lines_2026_10;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen read a monthly sub-table directly';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.shop_order_lines) = 0, 'FAIL: kitchen B reads A orders';

    -- Make the "old" upload genuinely older (inside one test everything shares the same clock).
    perform set_config('role', admin_role, true);
    update public.commerce_uploads set created_at = now() - interval '1 day' where id = up_old;

    -- ---- A's dashboard maths ---------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    select * into r from public.economics_daily(org_a, '2026-10-01', '2026-10-31');
    assert r.orders = 3, 'FAIL: orders (cancelled excluded): ' || r.orders;
    assert r.units = 4, 'FAIL: units: ' || r.units;
    assert r.net_sales = 96, 'FAIL: newest upload should win; sales ' || r.net_sales;
    assert r.refunds = 28, 'FAIL: refunds';
    assert r.cogs = 15, 'FAIL: product costs should be 3 units x $5: ' || r.cogs;
    assert r.cogs_missing_units = 1, 'FAIL: unknown-cost units';
    assert r.ad_spend = 40 and r.ad_gmv = 56, 'FAIL: ad spend';
    assert (select count(*) from public.economics_by_product(org_a, '2026-10-01', '2026-10-31')) = 2, 'FAIL: by product';
    blocked := false;
    begin perform 1 from public.ad_spend_daily_2026_10;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user read a monthly sub-table directly';

    -- ---- B sees and changes nothing of A -------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.commerce_uploads) = 0, 'FAIL: B sees A uploads';
    assert (select count(*) from public.shop_order_lines) = 0, 'FAIL: B sees A orders';
    assert (select count(*) from public.ad_spend_daily) = 0, 'FAIL: B sees A spend';
    assert (select count(*) from public.economics_daily(org_a, '2026-01-01', '2030-12-31')) = 0, 'FAIL: B computes A economics';
    update public.products set unit_cost_cents = 1 where id = prod_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: B changed A product cost';
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'ad_spend', 'b.csv', '[{}]');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B uploaded for A';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.shop_order_lines; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read orders';
    blocked := false;
    begin perform 1 from public.economics_daily(org_a, '2026-01-01', '2026-12-31'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can run economics';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.shop_order_lines_default where org_id = org_a) = 1, 'FAIL: far-future order should land in the default sub-table';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
