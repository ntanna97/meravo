-- Lock test: ad platform connections (Google, Meta, LinkedIn, Reddit) and their synced Skills reports.
-- Proves: only the owner starts / finishes / picks accounts / disconnects; nobody can read codes, tokens or the
-- attempt id; another brand can't see or finish A's connection; the kitchen only reads and saves its own
-- brand's tokens; account choices must be accounts the login can reach (one per kind); people can't save
-- "synced" reports, the kitchen can (for its own brand only); the demo brand can't connect.
-- Run AFTER pasting supabase/migrations/20261108000000_ad_connections.sql.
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
      (user_a, 'ads-a@example.com', 'authenticated', 'authenticated'),
      (user_m, 'ads-m@example.com', 'authenticated', 'authenticated'),
      (user_b, 'ads-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Ads Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Ads Brand B');
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');

    -- ---- Only the owner starts; nobody else finishes ---------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.begin_ad_connection(org_a, 'google', state_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member started a connection';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.begin_ad_connection(org_a, 'tiktok', state_a); exception when others then blocked := true; end;
    assert blocked, 'FAIL: an unknown platform was accepted';
    perform public.begin_ad_connection(org_a, 'google', state_a);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform * from public.complete_ad_connection(state_a, 'google', 'code123'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: someone else finished A''s approval';
    blocked := false;
    begin perform public.begin_ad_connection(org_a, 'meta', repeat('b', 64)); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B started a connection for A';
    assert (select count(*) from public.ad_connections) = 0, 'FAIL: B sees A''s connections';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform * from public.complete_ad_connection(state_a, 'meta', 'code123'); exception when others then blocked := true; end;
    assert blocked, 'FAIL: a Google approval was finished as Meta';
    select attempt_id into att from public.complete_ad_connection(state_a, 'google', 'code123');
    assert (select status from public.ad_connections where org_id = org_a and provider = 'google') = 'checking', 'FAIL: not marked checking';
    blocked := false;
    begin perform * from public.complete_ad_connection(state_a, 'google', 'code123'); exception when others then blocked := true; end;
    assert blocked, 'FAIL: one approval was used twice';
    blocked := false;
    begin perform active_attempt from public.ad_connections; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: people can read the attempt id';
    blocked := false;
    begin perform private.ad_job_secret(org_a, 'google', 'code'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person could read the code';
    blocked := false;
    begin update public.ad_connections set status = 'connected' where org_id = org_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person changed a connection directly';

    -- ---- Kitchen: own brand only ------------------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    blocked := false;
    begin perform private.ad_job_secret(org_a, 'google', 'code'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen B read A''s code';
    assert (select count(*) from public.ad_connections) = 0, 'FAIL: kitchen B sees A''s connections';
    perform set_config('app.org_id', org_a::text, true);
    assert private.ad_job_secret(org_a, 'google', 'code') = 'code123', 'FAIL: kitchen A could not read its code';
    perform private.save_ad_token(org_a, 'google', att, '{"access_token":"ya29.test","refresh_token":"1//r"}');
    assert private.ad_job_secret(org_a, 'google', 'code') is null, 'FAIL: the one-time code was kept after use';
    tok := private.ad_job_secret(org_a, 'google', 'token');
    assert tok like '%ya29.test%', 'FAIL: kitchen A could not read its token';
    assert private.ad_job_secret(org_a, 'meta', 'token') is null, 'FAIL: a token leaked across platforms';
    update public.ad_connections set status = 'connected',
      accounts = '[{"id":"ads:1111111111","name":"US","kind":"ads"},{"id":"ads:2222222222","name":"CA","kind":"ads"},{"id":"ga4:123","name":"Store","kind":"ga4"}]',
      selected = '{ga4:123}' where org_id = org_a and provider = 'google';
    blocked := false;
    begin update public.ad_connections set selected = '{ads:9999999999}' where org_id = org_a and provider = 'google'; exception when others then blocked := true; end;
    assert blocked, 'FAIL: the kitchen chose an account the login can''t reach';
    assert (select count(*) from public.ad_sync_due() d where d.org_id = org_a) = 1, 'FAIL: the daily schedule doesn''t see the connection';

    -- Synced reports: kitchen saves for its own brand only.
    insert into public.skill_datasets (org_id, feed, source, provider, row_count, rows) values (org_a, 'by_device', 'sync', 'google', 1, '[{"device":"Mobile"}]');
    insert into public.skill_datasets (org_id, feed, source, provider, row_count, rows) values (org_a, 'by_device', 'sync', 'google', 0, '[]');
    insert into public.skill_datasets (org_id, feed, source, provider, row_count, rows) values (org_a, 'by_device', 'sync', 'google', 0, '[]');
    assert private.prune_skill_syncs(org_a) = 1, 'FAIL: older synced copies were not pruned';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, provider, row_count, rows) values (org_b, 'by_device', 'sync', 'google', 0, '[]');
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: kitchen A saved a report for B';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, file_name, row_count, rows) values (org_a, 'by_device', 'upload', 'x.csv', 1, '[{}]');
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: the kitchen saved an "upload"';
    blocked := false;
    begin perform private.prune_skill_syncs(org_b); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A pruned B''s reports';

    -- ---- People: pick accounts (owner only, known accounts only), can't fake a sync, disconnect -------
    perform set_config('role', 'authenticated', true);
    perform set_config('app.org_id', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.ad_connections where org_id = org_a) = 1, 'FAIL: a member cannot see the connection';
    blocked := false;
    begin perform public.choose_ad_accounts(org_a, 'google', '{ads:1111111111}'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a member chose accounts';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, provider, row_count, rows) values (org_a, 'by_device', 'sync', 'google', 0, '[]');
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: a person saved a "synced" report';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin perform public.choose_ad_accounts(org_a, 'google', '{ads:1111111111,ads:2222222222}'); exception when others then blocked := true; end;
    assert blocked, 'FAIL: two Ads accounts were chosen at once';
    perform public.choose_ad_accounts(org_a, 'google', '{ads:2222222222,ga4:123}');
    assert (select selected from public.ad_connections where org_id = org_a and provider = 'google') = '{ads:2222222222,ga4:123}', 'FAIL: the owner''s choice was not saved';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.skill_datasets where org_id = org_a) = 0, 'FAIL: B sees A''s synced reports';
    blocked := false;
    begin perform public.disconnect_ad_connection(org_a, 'google'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B disconnected A';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    perform public.disconnect_ad_connection(org_a, 'google');
    assert (select status from public.ad_connections where org_id = org_a and provider = 'google') = 'disconnected', 'FAIL: disconnect';
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    assert private.ad_job_secret(org_a, 'google', 'token') is null, 'FAIL: the token survived a disconnect';

    -- ---- Anonymous visitors and the demo brand ---------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('app.org_id', '', true);
    blocked := false;
    begin perform 1 from public.ad_connections; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitors can read connections';
    perform set_config('role', admin_role, true);
    update public.memberships set role = 'owner' where org_id = 'de300000-0000-4000-a000-000000000001' and user_id = user_a;
    insert into public.memberships (org_id, user_id, role) select 'de300000-0000-4000-a000-000000000001', user_a, 'owner'
      where exists (select 1 from public.organizations where id = 'de300000-0000-4000-a000-000000000001')
      and not exists (select 1 from public.memberships where org_id = 'de300000-0000-4000-a000-000000000001' and user_id = user_a);
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    if exists (select 1 from public.organizations where id = 'de300000-0000-4000-a000-000000000001') then
      blocked := false;
      begin perform public.begin_ad_connection('de300000-0000-4000-a000-000000000001', 'google', repeat('c', 64)); exception when sqlstate 'P0D01' then blocked := true; end;
      assert blocked, 'FAIL: the demo brand could connect an ad account';
    end if;

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
