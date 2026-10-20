-- Lock test: creator CRM (creator_relationships, affiliate_campaigns, campaign_creators) + do-not-contact.
-- Proves: every creator gets a relationship record; brands can't see or touch each other's campaigns or
-- relationships; do-not-contact creators can't be added to campaigns or invited; only an owner can lift
-- do-not-contact; the kitchen only reads its own brand.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- plain member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b'; -- owner of B
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; cr_a uuid; cr_a2 uuid; camp_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'crm-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'crm-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'crm-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('CRM Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('CRM Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');
    insert into public.products (org_id, name) values (org_a, 'Dew Drop') returning id into prod_a;
    insert into public.products (org_id, name) values (org_b, 'Other') returning id into prod_b;
    insert into public.brand_creators (org_id, handle) values (org_a, 'glowgirl') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'nothanks') returning id into cr_a2;
    assert (select count(*) from public.creator_relationships where org_id = org_a) = 2, 'FAIL: relationships not created for new creators';

    -- ---- Member of A: campaigns, adding creators, do-not-contact --------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.affiliate_campaigns (org_id, product_id, name, commission_pct, max_commission_pct, sample_cap)
      values (org_a, prod_a, 'November seeding', 15, 20, 10) returning id into camp_a;
    blocked := false;
    begin insert into public.affiliate_campaigns (org_id, product_id, name, commission_pct, max_commission_pct) values (org_a, prod_a, 'Bad', 20, 10);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: max commission below the offer was accepted';
    insert into public.campaign_creators (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a);
    update public.creator_relationships set status = 'do_not_contact', dnc_reason = 'Asked us to stop' where creator_id = cr_a2;
    blocked := false;
    begin insert into public.campaign_creators (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a2);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a do-not-contact creator was added to a campaign';
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, message, brief) values (org_a, cr_a2, prod_a, 'Hi', 'Brief');
    blocked := false;
    begin insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a2, prod_a, 'invited');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a do-not-contact creator was invited';
    blocked := false;
    begin update public.creator_relationships set status = 'prospect' where creator_id = cr_a2;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member lifted do-not-contact';
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'replied');
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage) values (org_a, cr_a, prod_a, 'sample_delivered');

    -- The owner can lift it.
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    update public.creator_relationships set status = 'prospect' where creator_id = cr_a2;
    assert (select status from public.creator_relationships where creator_id = cr_a2) = 'prospect', 'FAIL: owner could not lift do-not-contact';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.affiliate_campaigns) = 0, 'FAIL: B sees A campaigns';
    assert (select count(*) from public.campaign_creators) = 0, 'FAIL: B sees A campaign creators';
    assert (select count(*) from public.creator_relationships) = 0, 'FAIL: B sees A relationships';
    update public.affiliate_campaigns set name = 'Hacked' where id = camp_a;
    update public.creator_relationships set status = 'do_not_contact' where creator_id = cr_a;
    blocked := false;
    begin insert into public.affiliate_campaigns (org_id, product_id, name) values (org_b, prod_a, 'Sneaky');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B made a campaign for A''s product';
    blocked := false;
    begin insert into public.campaign_creators (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a2);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B added a creator to A''s campaign';
    blocked := false;
    begin
      insert into public.affiliate_campaigns (org_id, product_id, name) values (org_b, prod_b, 'B camp');
      insert into public.campaign_creators (org_id, campaign_id, creator_id)
        select org_b, id, cr_a from public.affiliate_campaigns where org_id = org_b limit 1;
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B added A''s creator to its own campaign';

    -- ---- Kitchen reads only its brand ------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.affiliate_campaigns where org_id = org_a) = 0, 'FAIL: kitchen B reads A campaigns';
    assert (select count(*) from public.creator_relationships) = 0, 'FAIL: kitchen B reads A relationships';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.creator_relationships) = 2, 'FAIL: kitchen A should read its relationships';
    blocked := false;
    begin update public.creator_relationships set status = 'active' where creator_id = cr_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen changed a relationship';

    -- A's data is untouched by B.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select name from public.affiliate_campaigns where id = camp_a) = 'November seeding', 'FAIL: B renamed A''s campaign';
    assert (select status from public.creator_relationships where creator_id = cr_a) = 'prospect', 'FAIL: B changed A''s relationship';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.affiliate_campaigns; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads campaigns';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
