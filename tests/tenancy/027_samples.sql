-- Lock test: samples (sample_requests + sample_events).
-- Proves: requests start "awaiting approval" and can't be edited directly; only owners approve; the campaign
-- cap is enforced; one sample per creator × product, ever (zero duplicate shipments); statuses only move along
-- allowed steps; an order needs an ID, a TikTok sample's order stays in TikTok Shop, and an order ID can't be
-- reused; shipping and delivery update the creator pipeline; do-not-contact creators get nothing; nothing
-- crosses brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; cr_b uuid; cr_c uuid; cr_dnc uuid; camp_a uuid; s1 uuid; s2 uuid; s3 uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'smp-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'smp-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'smp-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Sample Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Sample Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'zoe') returning id into cr_b;
    insert into public.brand_creators (org_id, handle) values (org_a, 'cleo') returning id into cr_c;
    insert into public.brand_creators (org_id, handle) values (org_a, 'stopplease') returning id into cr_dnc;
    update public.creator_relationships set status = 'do_not_contact' where creator_id = cr_dnc;

    -- ---- A member requests; requests start empty and can't be edited ------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.affiliate_campaigns (org_id, product_id, name, sample_cap, sample_budget_usd) values (org_a, prod_a, 'Seeding', 1, 20) returning id into camp_a;
    insert into public.sample_requests (org_id, creator_id, product_id, campaign_id, path, product_cost_usd, shipping_cost_usd)
      values (org_a, cr_a, prod_a, camp_a, 'tiktok_native', 10, 5) returning id into s1;
    assert (select status from public.sample_requests where id = s1) = 'awaiting_approval', 'FAIL: request not awaiting approval';
    blocked := false;
    begin insert into public.sample_requests (org_id, creator_id, product_id, path, status) values (org_a, cr_b, prod_a, 'gifted', 'delivered');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a request was created with a status';
    blocked := false;
    begin update public.sample_requests set status = 'delivered' where id = s1; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a sample status was edited directly';
    blocked := false;
    begin insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_a, prod_a, 'gifted'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a second sample for the same creator and product';
    blocked := false;
    begin insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_dnc, prod_a, 'gifted'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a sample for a do-not-contact creator';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'approved'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member approved a sample';
    insert into public.sample_requests (org_id, creator_id, product_id, campaign_id, path, product_cost_usd) values (org_a, cr_b, prod_a, camp_a, 'gifted', 1) returning id into s2;

    -- ---- Owner approves within the cap; steps must make sense -------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'approved');
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s2, 'approved'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: the campaign sample cap was ignored';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'delivered'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a sample jumped from approved to delivered';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'order_created'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an order without an ID';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status, external_order_id, source_system) values (org_a, s1, 'order_created', 'SH1000', 'shopify');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a TikTok sample got a second order outside TikTok Shop';
    insert into public.sample_events (org_id, sample_id, status, external_order_id) values (org_a, s1, 'order_created', 'TT1000');
    assert (select source_system from public.sample_requests where id = s1) = 'tiktok_shop', 'FAIL: order not recorded in TikTok Shop';
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'shipped');
    assert exists (select 1 from public.creator_pipeline_events where creator_id = cr_a and stage = 'sample_sent'), 'FAIL: shipping did not update the pipeline';
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s1, 'delivered');
    assert exists (select 1 from public.creator_pipeline_events where creator_id = cr_a and stage = 'sample_delivered'), 'FAIL: delivery did not update the pipeline';
    blocked := false;
    begin insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_a, prod_a, 'gifted'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a second shipment after delivery';
    -- An order ID can't be reused by another sample.
    insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_a, cr_c, prod_a, 'tiktok_native') returning id into s3;
    insert into public.sample_events (org_id, sample_id, status) values (org_a, s3, 'approved');
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status, external_order_id) values (org_a, s3, 'order_created', 'TT1000'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: an order ID was reused';
    blocked := false;
    begin update public.sample_events set status = 'lost' where sample_id = s1; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the sample history was edited';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.sample_requests) = 0, 'FAIL: B sees A samples';
    assert (select count(*) from public.sample_events) = 0, 'FAIL: B sees A sample history';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s3, 'cancelled'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B changed A''s sample';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_b, s3, 'cancelled'); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B pointed an event at A''s sample';
    blocked := false;
    begin insert into public.sample_requests (org_id, creator_id, product_id, path) values (org_b, cr_c, prod_a, 'gifted');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B requested a sample with A''s creator and product';

    -- ---- Kitchen reads only its brand, writes nothing ---------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.sample_requests) = 0, 'FAIL: kitchen B sees A samples';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.sample_requests) = 3, 'FAIL: kitchen A should see its samples';
    blocked := false;
    begin insert into public.sample_events (org_id, sample_id, status) values (org_a, s3, 'cancelled'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen changed a sample';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.sample_requests; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads samples';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
