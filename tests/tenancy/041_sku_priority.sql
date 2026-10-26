-- Lock test: Step 52 SKU prioritization: commerce_uploads kinds 'amazon_sales' / 'dtc_sales' and channel_sku_sales
-- (partitioned by month). Proves: only the kitchen saves sales rows, only for its own brand; sales files are never
-- stored; nothing crosses brands; monthly sub-tables can't be reached directly; the demo brand can't upload.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; up_a uuid; up_b uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('SKU Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Dew Serum') returning id into prod_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('SKU Test Brand B');
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_b, 'dtc_sales', 'b.csv', '[{}]') returning id into up_b;

    -- ---- Uploads ----------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, file_path, rows) values (org_a, 'dtc_sales', 's.csv', org_a::text || '/s.csv', '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a website orders file (with shopper details) could be stored';
    insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_a, 'amazon_sales', 'a.csv', '[{}]') returning id into up_a;
    blocked := false;
    begin insert into public.commerce_uploads (org_id, kind, file_name, rows) values (org_b, 'amazon_sales', 'x.csv', '[{}]');
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: a person uploaded sales into another brand';
    blocked := false;
    begin insert into public.channel_sku_sales (org_id, upload_id, channel, period_start, period_end, row_key, product_name, units, sales_usd)
      values (org_a, up_a, 'amazon', '2026-09-01', '2026-09-30', 'x', 'x', 1, 1);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote sales rows';
    assert (select count(*) from public.commerce_uploads where id = up_b) = 0, 'FAIL: brand A sees brand B uploads';

    -- ---- Kitchen for A saves rows for A only ------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.channel_sku_sales (org_id, upload_id, channel, period_start, period_end, row_key, sku, asin, product_name, product_id, units, sales_usd, sessions)
      values (org_a, up_a, 'amazon', '2026-09-01', '2026-09-30', 'dew-30', 'DEW-30', 'B0DEWSERUM', 'Dew Serum 30ml', prod_a, 300, 8400, 1200);
    blocked := false;
    begin insert into public.channel_sku_sales (org_id, upload_id, channel, period_start, period_end, row_key, product_name, units, sales_usd)
      values (org_b, up_b, 'dtc', '2026-09-01', '2026-09-30', 'x', 'x', 1, 1);
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: the kitchen for brand A wrote sales for brand B';
    blocked := false;
    begin insert into public.channel_sku_sales (org_id, upload_id, channel, period_start, period_end, row_key, product_name, units, sales_usd)
      values (org_a, up_a, 'amazon', '2026-09-30', '2026-09-01', 'y', 'y', 1, 1);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a period that ends before it starts was saved';
    blocked := false;
    begin insert into public.channel_sku_sales (org_id, upload_id, channel, period_start, period_end, row_key, product_name, units, sales_usd)
      values (org_a, up_a, 'tiktok', '2026-09-01', '2026-09-30', 'z', 'z', 1, 1);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unknown channel was saved';

    -- ---- People read only their own brand ---------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('app.org_id', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.channel_sku_sales where org_id = org_a) = 1, 'FAIL: brand A cannot read its own sales';
    blocked := false;
    begin perform 1 from public.channel_sku_sales_2026_09; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a monthly sub-table can be read directly';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.channel_sku_sales) = 0, 'FAIL: brand B can read brand A sales';

    -- ---- The demo brand can't upload ----------------------------------------------------------------------
    blocked := false;
    begin
      perform set_config('role', admin_role, true);
      perform set_config('request.jwt.claims', '', true); -- no signed-in person: the guard itself must refuse
      insert into public.commerce_uploads (org_id, kind, file_name, rows) values ('de300000-0000-4000-a000-000000000001', 'amazon_sales', 'demo.csv', '[{}]');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand could upload sales';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
