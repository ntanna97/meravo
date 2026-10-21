-- Lock test: Shopify sample orders (gifted + approved samples only, members request, the kitchen fills results,
-- order and shipping updates follow the normal sample rules, nothing crosses brands).
-- Run AFTER supabase/migrations/20261020200000_shopify_sample_orders.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; cr_c uuid; cr_d uuid; cr_dnc uuid;
  mail_a uuid; mail_c uuid; s_gift uuid; s_tt uuid; s_new uuid; s_dnc uuid; req uuid; req2 uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'sso-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'sso-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'sso-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Seeding Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Seeding Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'cleo') returning id into cr_c;
    insert into public.brand_creators (org_id, handle) values (org_a, 'dana') returning id into cr_d;
    insert into public.brand_creators (org_id, handle) values (org_a, 'later') returning id into cr_dnc;
    insert into public.creator_contacts (org_id, creator_id, channel, value, source) values (org_a, cr_a, 'email', 'maya@studio.com', 'creator_bio') returning id into mail_a;
    insert into public.creator_contacts (org_id, creator_id, channel, value, source) values (org_a, cr_c, 'email', 'cleo@studio.com', 'creator_bio') returning id into mail_c;
    insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_a, prod_a, 'gifted') returning id into s_gift;
    insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_c, prod_a, 'tiktok_native') returning id into s_tt;
    insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_dnc, prod_a, 'gifted') returning id into s_dnc;
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s_gift, 'approved'), (org_a, s_tt, 'approved'), (org_a, s_dnc, 'approved');

    -- ---- Shopify must be connected first -------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_gift, 'manual'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: ordered in Shopify without a connection';
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.shopify_connections (org_id, shop_domain, status) values (org_a, 'dewco.myshopify.com', 'connected');

    -- ---- Only gifted, approved, contactable samples; the email must be that creator's --------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_tt, 'manual'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a TikTok Shop sample got a second order in Shopify';
    insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_d, prod_a, 'gifted') returning id into s_new;
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_new, 'manual'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unapproved sample was ordered';
    perform set_config('role', admin_role, true);
    update public.creator_relationships set status = 'do_not_contact' where creator_id = cr_dnc;
    perform set_config('role', 'authenticated', true);
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_dnc, 'manual'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a do-not-contact creator was sent a sample order';
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode, contact_id) values (org_a, s_gift, 'invoice', mail_c); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: the checkout link went to another creator''s email';
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_gift, 'invoice'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: invoice mode without an email';

    -- Results start blank whatever the person sends; one live order per sample.
    insert into public.shopify_sample_orders (org_id, sample_id, mode, contact_id) values (org_a, s_gift, 'invoice', mail_a) returning id into req;
    assert (select status = 'pending' and draft_gid is null and requested_by = user_m from public.shopify_sample_orders where id = req), 'FAIL: request not blank/pending';
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_gift, 'manual'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a second Shopify order for the same sample';
    blocked := false;
    begin update public.shopify_sample_orders set status = 'ordered' where id = req; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed the order status';
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode, status) values (org_a, s_gift, 'manual', 'ordered'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person set a result column';

    -- ---- Other brands see and do nothing -------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.shopify_sample_orders) = 0, 'FAIL: B sees A''s Shopify orders';
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_gift, 'manual'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B ordered a sample for A';

    -- ---- Kitchen: fills results for its own brand and records the order + shipping ---------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.shopify_sample_orders) = 0, 'FAIL: kitchen B sees A''s orders';
    update public.shopify_sample_orders set status = 'ordered' where id = req;
    perform set_config('app.org_id', org_a::text, true);
    assert (select status from public.shopify_sample_orders where id = req) = 'pending', 'FAIL: kitchen B changed A''s order';
    update public.shopify_sample_orders set status = 'invoice_sent', draft_gid = 'gid://shopify/DraftOrder/77',
      admin_url = 'https://admin.shopify.com/store/dewco/draft_orders/77' where id = req;
    blocked := false;
    begin update public.shopify_sample_orders set mode = 'manual' where id = req; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen changed the request itself';
    insert into public.sample_events (org_id, sample_id, status, external_order_id, source_system) values (org_a, s_gift, 'order_created', '5550001', 'shopify');
    insert into public.sample_events (org_id, sample_id, status, tracking_ref) values (org_a, s_gift, 'shipped', '1Z999');
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s_gift, 'approved'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: the kitchen skipped the sample rules';
    assert (select status from public.sample_requests where id = s_gift) = 'shipped', 'FAIL: kitchen could not move the sample';
    perform set_config('role', admin_role, true);
    assert exists (select 1 from public.creator_pipeline_events where creator_id = cr_a and stage = 'sample_sent'), 'FAIL: pipeline not updated';
    perform set_config('role', 'meravo_worker', true);
    perform set_config('app.org_id', org_b::text, true);
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s_gift, 'delivered'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B moved A''s sample';

    -- ---- A failed or blocked request frees the sample for a new try -----------------------------------
    perform set_config('role', admin_role, true);
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s_new, 'approved');
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_new, 'manual') returning id into req2;
    assert (select contact_id is null from public.shopify_sample_orders where id = req2), 'FAIL: manual mode kept an email';
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    update public.shopify_sample_orders set status = 'blocked', error = 'No Shopify product is linked' where id = req2;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_new, 'manual');

    -- ---- Demo brand and anon ------------------------------------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.shopify_sample_orders set status = 'failed' where sample_id = s_new;
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.shopify_sample_orders (org_id, sample_id, mode) values (org_a, s_new, 'manual'); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand created a Shopify order';
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.shopify_sample_orders; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads Shopify sample orders';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
