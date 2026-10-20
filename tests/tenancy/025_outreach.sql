-- Lock test: outreach_drafts + creator_messages (personal outreach writer and message log).
-- Proves: drafts only for creators in the campaign, never for do-not-contact, results written only by the
-- kitchen; a sent message must be exactly an approved one; recording an invitation marks the creator
-- invited, and a second invitation is refused; the message log can't be edited; nothing crosses brands;
-- the demo brand can't use the AI writer.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; cr_x uuid; cr_dnc uuid; camp_a uuid; draft_a uuid; appr_a uuid; appr_dnc uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'out-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'out-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Outreach Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Outreach Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'notincampaign') returning id into cr_x;
    insert into public.brand_creators (org_id, handle) values (org_a, 'stopplease') returning id into cr_dnc;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.affiliate_campaigns (org_id, product_id, name, commission_pct, max_commission_pct)
      values (org_a, prod_a, 'Lip launch', 20, 25) returning id into camp_a;
    insert into public.campaign_creators (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a), (org_a, camp_a, cr_dnc);

    -- ---- Drafts ---------------------------------------------------------------------------------
    insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a) returning id into draft_a;
    assert (select status from public.outreach_drafts where id = draft_a) = 'pending', 'FAIL: draft not pending';
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two drafts ran at once';
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_x); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a draft for a creator outside the campaign';
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id, message) values (org_a, camp_a, cr_a, 'Fake'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote the draft result';
    update public.creator_relationships set status = 'do_not_contact' where creator_id = cr_dnc;
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_dnc); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a draft for a do-not-contact creator';

    -- ---- Sent messages must be exactly approved ones --------------------------------------------
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, campaign_id, message, brief)
      values (org_a, cr_a, prod_a, camp_a, 'Hi Maya, want to try Lip Dew? 20% commission.', 'Brief') returning id into appr_a;
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, 'out', 'invitation', 'tiktok_im', 'Hi Maya'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a message without an approval was recorded as sent';
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'invitation', 'tiktok_im', 'Hi Maya, 40% commission!'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an edited (unapproved) text was recorded as sent';
    insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'invitation', 'tiktok_im', 'Hi Maya, want to try Lip Dew? 20% commission.');
    assert exists (select 1 from public.creator_pipeline_events where creator_id = cr_a and stage = 'invited'), 'FAIL: sending did not mark the creator invited';
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'invitation', 'email', 'Hi Maya, want to try Lip Dew? 20% commission.'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a second invitation was allowed';
    insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'follow_up', 'tiktok_im', 'Hi Maya, want to try Lip Dew? 20% commission.');
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, message, brief)
      values (org_a, cr_dnc, prod_a, 'Hello', 'Brief') returning id into appr_dnc;
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_dnc, prod_a, appr_dnc, 'out', 'invitation', 'tiktok_im', 'Hello'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a message to a do-not-contact creator was recorded';
    blocked := false;
    begin update public.creator_messages set body = 'changed' where creator_id = cr_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the message log was edited';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.outreach_drafts) = 0, 'FAIL: B sees A drafts';
    assert (select count(*) from public.creator_messages) = 0, 'FAIL: B sees A messages';
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B asked for a draft for A';
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, 'in', 'reply', 'tiktok_im', 'fake reply'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B wrote into A''s message log';

    -- ---- Kitchen ----------------------------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.outreach_drafts) = 0, 'FAIL: kitchen B sees A drafts';
    update public.outreach_drafts set message = 'hacked' where id = draft_a;
    perform set_config('app.org_id', org_a::text, true);
    assert (select message from public.outreach_drafts where id = draft_a) is null, 'FAIL: kitchen B wrote A''s draft';
    update public.outreach_drafts set status = 'completed', message = 'Hi Maya' where id = draft_a;
    assert (select message from public.outreach_drafts where id = draft_a) = 'Hi Maya', 'FAIL: kitchen A should fill its draft';
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, 'in', 'reply', 'tiktok_im', 'x'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen wrote a message';

    -- ---- Demo brand can't use the AI writer --------------------------------------------------------
    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.outreach_drafts (org_id, campaign_id, creator_id) values (org_a, camp_a, cr_a); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand used the AI writer';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.creator_messages; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads messages';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
