-- Lock test: creator inbox (inbound replies + reply_suggestions + automatic opt-out).
-- Proves: a pasted reply marks the creator "replied"; only replies can be sorted; people can't write the
-- AI's answer; when a reply is sorted as an opt-out the creator goes on do-not-contact and nothing more can
-- be sent; nothing crosses brands; the demo brand can't use it.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; appr_a uuid; out_a uuid; in_a uuid; sug_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'inbox-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'inbox-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Inbox Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Inbox Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.creator_outreach_approvals (org_id, creator_id, product_id, message, brief)
      values (org_a, cr_a, prod_a, 'Hi Maya!', 'Brief') returning id into appr_a;
    insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'invitation', 'tiktok_im', 'Hi Maya!') returning id into out_a;

    -- ---- A pasted reply marks them "replied"; only replies can be sorted ---------------------------
    insert into public.creator_messages (org_id, creator_id, product_id, direction, kind, channel, body, status)
      values (org_a, cr_a, prod_a, 'in', 'reply', 'tiktok_im', 'Please stop messaging me', 'received') returning id into in_a;
    assert exists (select 1 from public.creator_pipeline_events where creator_id = cr_a and stage = 'replied'), 'FAIL: reply did not mark replied';
    blocked := false;
    begin insert into public.reply_suggestions (org_id, message_id) values (org_a, out_a); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an outbound message was sorted as a reply';
    blocked := false;
    begin insert into public.reply_suggestions (org_id, message_id, intent) values (org_a, in_a, 'interested'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote the AI result';
    insert into public.reply_suggestions (org_id, message_id) values (org_a, in_a) returning id into sug_a;
    assert (select creator_id from public.reply_suggestions where id = sug_a) = cr_a, 'FAIL: suggestion not linked to the creator';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.reply_suggestions) = 0, 'FAIL: B sees A suggestions';
    blocked := false;
    begin insert into public.reply_suggestions (org_id, message_id) values (org_a, in_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B asked to sort A''s reply';
    blocked := false;
    begin insert into public.reply_suggestions (org_id, message_id) values (org_b, in_a); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B pointed a suggestion at A''s message';

    -- ---- Kitchen: sorting as opt-out puts the creator on do-not-contact ---------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    update public.reply_suggestions set status = 'completed', intent = 'interested' where id = sug_a;
    perform set_config('app.org_id', org_a::text, true);
    assert (select intent from public.reply_suggestions where id = sug_a) is null, 'FAIL: kitchen B wrote A''s suggestion';
    update public.reply_suggestions set status = 'completed', intent = 'opt_out' where id = sug_a;
    assert (select status from public.creator_relationships where creator_id = cr_a) = 'do_not_contact', 'FAIL: opt-out did not stop outreach';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.creator_messages (org_id, creator_id, product_id, approval_id, direction, kind, channel, body)
      values (org_a, cr_a, prod_a, appr_a, 'out', 'follow_up', 'tiktok_im', 'Hi Maya!'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a message was recorded after an opt-out';

    -- ---- Demo brand ---------------------------------------------------------------------------------
    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.reply_suggestions (org_id, message_id) values (org_a, in_a); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand used the inbox AI';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.reply_suggestions; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads suggestions';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
