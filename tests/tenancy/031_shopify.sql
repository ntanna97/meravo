-- Lock test: Shopify connection (owner-only start/finish/disconnect, tokens only for the brand's own kitchen)
-- and synced products/stock (kitchen writes, members read, nothing crosses brands).
-- Run AFTER pasting supabase/migrations/20261020190000_shopify_connection.sql.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; att uuid; tok text;
  state_a constant text := repeat('a', 64);
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'shop-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'shop-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'shop-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Shop Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Shop Brand B');
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');

    -- ---- Only the owner starts and finishes -----------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.begin_shopify_connection(org_a, 'dewco.myshopify.com', state_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member started a Shopify connection';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.begin_shopify_connection(org_a, 'evil.com', state_a); exception when others then blocked := true; end;
    assert blocked, 'FAIL: a non-Shopify domain was accepted';
    perform public.begin_shopify_connection(org_a, 'dewco.myshopify.com', state_a);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform * from public.complete_shopify_connection(state_a, 'dewco.myshopify.com', 'code123'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: someone else finished A''s approval';
    blocked := false;
    begin perform public.begin_shopify_connection(org_a, 'dewco.myshopify.com', repeat('b', 64)); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B started a connection for A';
    assert (select count(*) from public.shopify_connections) = 0, 'FAIL: B sees A''s Shopify connection';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform * from public.complete_shopify_connection(state_a, 'other.myshopify.com', 'code123'); exception when others then blocked := true; end;
    assert blocked, 'FAIL: the approval was finished for a different shop';
    select attempt_id into att from public.complete_shopify_connection(state_a, 'dewco.myshopify.com', 'code123');
    assert (select status from public.shopify_connections where org_id = org_a) = 'checking', 'FAIL: connection not marked checking';
    blocked := false;
    begin perform active_attempt from public.shopify_connections; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: people can read the attempt id';
    blocked := false;
    begin perform private.shopify_job_secret(org_a, 'code'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person could read the Shopify code';

    -- ---- Kitchen: own brand only ----------------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    blocked := false;
    begin perform private.shopify_job_secret(org_a, 'code'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B read A''s Shopify code';
    perform set_config('app.org_id', org_a::text, true);
    assert private.shopify_job_secret(org_a, 'code') = 'code123', 'FAIL: kitchen A could not read its code';
    perform private.save_shopify_token(org_a, att, '{"access_token":"shpat_test"}');
    assert private.shopify_job_secret(org_a, 'code') is null, 'FAIL: the one-time code was kept after use';
    tok := private.shopify_job_secret(org_a, 'token');
    assert tok like '%shpat_test%', 'FAIL: kitchen A could not read its token';
    assert public.shopify_org_by_shop('dewco.myshopify.com') = org_a, 'FAIL: webhook routing';
    insert into public.shopify_variants (org_id, variant_gid, product_gid, product_title, inventory_quantity)
      values (org_a, 'gid://shopify/ProductVariant/1', 'gid://shopify/Product/1', 'Lip Dew', 12);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.shopify_variants) = 0, 'FAIL: kitchen B sees A''s products';

    -- ---- People: members read products; nobody else writes them --------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select inventory_quantity from public.shopify_variants where org_id = org_a) = 12, 'FAIL: member cannot read stock';
    blocked := false;
    begin insert into public.shopify_variants (org_id, variant_gid, product_gid, product_title) values (org_a, 'gid://shopify/ProductVariant/2', 'gid://shopify/Product/2', 'Fake');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote Shopify products';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.shopify_variants) = 0, 'FAIL: B sees A''s products';

    -- ---- Disconnect removes the token -----------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    perform public.disconnect_shopify(org_a);
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    assert private.shopify_job_secret(org_a, 'token') is null, 'FAIL: the token survived disconnecting';

    -- ---- Demo brand can't connect -------------------------------------------------------------------
    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.begin_shopify_connection(org_a, 'dewco.myshopify.com', repeat('c', 64)); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand connected Shopify';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.shopify_variants; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads Shopify products';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
