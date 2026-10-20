-- Lock test: creator contacts + email outreach.
-- Proves: contacts are private per brand and validated; only owners set email settings; an email can only be
-- queued for an approved message to that creator's own current email, when sending is on, never to
-- do-not-contact, and once per address; people can't read the secret tokens; an unsubscribe link works without
-- signing in and stops outreach for that brand only; the kitchen's webhook lookups are narrow.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a'; -- owner of A
  user_m constant uuid := '00000000-0000-4000-a000-00000000000d'; -- member of A
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; cr_x uuid; appr_a uuid; mail_a uuid; mail_x uuid; send_a uuid; tok text; rtok text;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'em-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'em-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'em-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Email Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Email Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'other') returning id into cr_x;

    -- ---- Contacts --------------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.creator_contacts (org_id, creator_id, channel, value, source) values (org_a, cr_a, 'email', 'maya@studio.com', 'creator_bio') returning id into mail_a;
    insert into public.creator_contacts (org_id, creator_id, channel, value, source) values (org_a, cr_x, 'email', 'other@studio.com', 'creator_bio') returning id into mail_x;
    blocked := false;
    begin insert into public.creator_contacts (org_id, creator_id, channel, value, source) values (org_a, cr_a, 'whatsapp', '555-0100', 'creator_bio');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a malformed WhatsApp number was saved';

    -- ---- Settings: owners only; sending must be on --------------------------------------------------
    blocked := false;
    begin insert into public.email_settings (org_id, from_name, from_email, reply_domain, postal_address, enabled)
      values (org_a, 'Sam', 'sam@dewco.com', 'abc.resend.app', '1 Main St, Boston MA', true);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member changed email settings';
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, message, brief) values (org_a, cr_a, prod_a, 'Hi Maya!', 'Brief') returning id into appr_a;
    blocked := false;
    begin insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_a, 'invitation'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an email was queued while sending is off';

    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.email_settings (org_id, from_name, from_email, reply_domain, postal_address, enabled)
      values (org_a, 'Sam', 'sam@dewco.com', 'abc.resend.app', '1 Main St, Boston MA', true);

    -- ---- Sends --------------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_x, 'invitation'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a message was queued to a different creator''s email';
    insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_a, 'invitation') returning id into send_a;
    blocked := false;
    begin insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_a, 'invitation'); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: the same message was queued twice to one address';
    blocked := false;
    begin perform unsubscribe_token from public.email_sends where id = send_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person could read the unsubscribe token';
    blocked := false;
    begin update public.email_sends set status = 'sent' where id = send_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed a send status';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creator_contacts) = 0, 'FAIL: B sees A contacts';
    assert (select count(*) from public.email_sends) = 0, 'FAIL: B sees A sends';
    assert (select count(*) from public.email_settings) = 0, 'FAIL: B sees A email settings';
    blocked := false;
    begin insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_a, 'follow_up'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B queued an email for A';

    -- ---- Kitchen: narrow lookups --------------------------------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    select unsubscribe_token, reply_token into tok, rtok from public.email_sends where id = send_a;
    perform set_config('role', 'meravo_worker', true);
    perform set_config('app.org_id', '', true);
    assert (select count(*) from public.email_sends) = 0, 'FAIL: the kitchen sees sends without a brand';
    assert (select org_id from public.email_send_by_reply_token(rtok)) = org_a, 'FAIL: reply lookup';
    assert (select count(*) from public.email_send_by_reply_token('nope')) = 0, 'FAIL: bad token matched';
    perform set_config('app.org_id', org_b::text, true);
    perform public.email_suppress(cr_a, 'test'); -- B's kitchen can't suppress A's creator
    perform set_config('app.org_id', org_a::text, true);
    assert (select status from public.creator_relationships where creator_id = cr_a) <> 'do_not_contact', 'FAIL: kitchen B suppressed A''s creator';

    -- ---- Unsubscribe link works without signing in, for that brand only -----------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    assert public.email_unsubscribe('0000000000000000000000000000000000000000000000000000000000000000') is null, 'FAIL: a fake link worked';
    assert public.email_unsubscribe(tok) = 'Email Brand A', 'FAIL: unsubscribe link did not work';
    blocked := false;
    begin perform 1 from public.creator_contacts; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads contacts';
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    assert (select status from public.creator_relationships where creator_id = cr_a) = 'do_not_contact', 'FAIL: unsubscribe did not stop outreach';
    assert (select status from public.creator_relationships where creator_id = cr_x) = 'prospect', 'FAIL: unsubscribe affected another creator';

    -- After unsubscribing, nothing more can be queued.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.email_sends (org_id, approval_id, contact_id, kind) values (org_a, appr_a, mail_a, 'follow_up'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an email was queued after unsubscribing';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
