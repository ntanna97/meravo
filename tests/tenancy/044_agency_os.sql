-- Lock test: Agency OS (guardrails, media plans, change sets, client reports).
-- Proves: a brand only sees and adds its own rows; nothing can be edited or deleted; only owners set guardrails,
-- approve plans and decide change sets; the daily budget limit and client sign-off are enforced by the database;
-- only an approved set can be exported or applied, and only applied once; report links work without a login until
-- they are turned off; the kitchen only reads its own brand; anonymous visitors see nothing; the demo brand is refused.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  user_m  constant uuid := '00000000-0000-4000-a000-00000000000c';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; plan_a uuid; plan_a2 uuid; set_ok uuid; set_big uuid; set_b uuid; set_rej uuid; rep uuid; tok text;
  blocked boolean;
  n integer;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated'),
      (user_m, 'tenancy-test-m@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Agency Test Client A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Agency Test Client B');
    insert into public.change_sets (org_id, platform, title, items) values (org_b, 'google', 'B set', '[{"kind":"status","campaign":"B camp","to":"paused"}]') returning id into set_b;
    insert into public.media_plans (org_id, month, total_usd, channels) values (org_b, '2026-11-01', 100, '[{"channel":"Meta","budget":100}]');
    -- user_m is a plain member (not an owner) of client A.
    perform set_config('role', admin_role, true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_m, 'member');
    perform set_config('role', 'authenticated', true);

    -- ---- Guardrails: owners only; history kept ----------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.client_settings (org_id, max_daily_change_pct) values (org_a, 90);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member changed the guardrails';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.client_settings (org_id, max_daily_change_pct) values (org_b, 90);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: client A''s owner changed client B''s guardrails';
    blocked := false;
    begin insert into public.client_settings (org_id, max_daily_change_pct) values (org_a, 0);
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a 0% limit was saved';

    -- ---- Media plan: versions stamped, sums checked, owner approves ---------------------------------------
    insert into public.media_plans (org_id, month, total_usd, channels, target_roas)
      values (org_a, '2026-11-01', 30000, '[{"channel":"Meta","budget":18000},{"channel":"Google Search","budget":12000}]', 3) returning id into plan_a;
    insert into public.media_plans (org_id, month, total_usd, channels)
      values (org_a, '2026-11-01', 20000, '[{"channel":"Meta","budget":20000}]') returning id into plan_a2;
    assert (select version from public.media_plans where id = plan_a) = 1 and (select version from public.media_plans where id = plan_a2) = 2, 'FAIL: plan versions are not stamped 1, 2';
    assert (select created_by from public.media_plans where id = plan_a) = user_a, 'FAIL: the plan''s author is not stamped';
    blocked := false;
    begin insert into public.media_plans (org_id, month, total_usd, channels) values (org_a, '2026-11-01', 30000, '[{"channel":"Meta","budget":10}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a plan whose channels do not add up was saved';
    blocked := false;
    begin insert into public.media_plans (org_id, month, total_usd, channels) values (org_a, '2026-11-01', 20, '[{"channel":"Meta","budget":10},{"channel":"meta ","budget":10}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a plan with the same channel twice was saved';
    blocked := false;
    begin insert into public.media_plans (org_id, month, total_usd, channels) values (org_a, '2026-11-15', 10, '[{"channel":"Meta","budget":10}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a plan month that is not the first of a month was saved';
    blocked := false;
    begin insert into public.media_plans (org_id, month, total_usd, channels) values (org_b, '2026-12-01', 10, '[{"channel":"Meta","budget":10}]');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: client A wrote a plan for client B';

    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.media_plan_approvals (org_id, plan_id) values (org_a, plan_a);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member approved a media plan';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.media_plan_approvals (org_id, plan_id) values (org_a, plan_a);
    blocked := false;
    begin insert into public.media_plan_approvals (org_id, plan_id) values (org_a, plan_a);
    exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a plan was approved twice';
    blocked := false;
    begin insert into public.media_plan_approvals (org_id, plan_id) values (org_a, (select id from public.media_plans where org_id = org_b limit 1));
    exception when foreign_key_violation or insufficient_privilege or not_null_violation then blocked := true; end;
    assert blocked, 'FAIL: client A approved client B''s plan';
    blocked := false;
    begin update public.media_plans set total_usd = 1 where id = plan_a; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: an approved plan was edited';
    blocked := false;
    begin delete from public.media_plan_approvals where plan_id = plan_a; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plan approval was deleted';

    -- ---- Change sets: shape checked; the member proposes, the owner decides ---------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.change_sets (org_id, platform, title, items)
      values (org_a, 'google', 'Week 46 pacing', '[{"kind":"budget","campaign":"Brand Search","from":100,"to":115},{"kind":"status","campaign":"Old Promo","to":"paused"},{"kind":"negative","campaign":"Brand Search","keyword":"free","match":"exact"}]')
      returning id into set_ok;
    assert (select created_by from public.change_sets where id = set_ok) = user_m, 'FAIL: the proposer is not stamped';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items, created_by) values (org_a, 'google', 'Fake', '[{"kind":"status","campaign":"X","to":"paused"}]', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the proposer could be faked';
    insert into public.change_sets (org_id, platform, title, items) values (org_a, 'meta', 'Too big', '[{"kind":"budget","campaign":"Prospecting","from":100,"to":150}]') returning id into set_big;
    insert into public.change_sets (org_id, platform, title, items) values (org_a, 'meta', 'To reject', '[{"kind":"status","campaign":"X","to":"enabled"}]') returning id into set_rej;
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_a, 'google', 'Bad', '[{"kind":"delete_campaign","campaign":"X"}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unknown kind of change was saved';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_a, 'meta', 'Bad', '[{"kind":"negative","campaign":"X","keyword":"k","match":"exact"}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a negative keyword was saved on Meta';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_a, 'google', 'Bad', '[{"kind":"budget","campaign":"X","from":10,"to":-5}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a negative budget was saved';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_a, 'google', 'Bad', '[]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an empty change set was saved';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_b, 'google', 'Cross', '[{"kind":"status","campaign":"X","to":"paused"}]');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: client A''s member proposed a change for client B';

    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_ok, 'approve');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member approved a change set';
    blocked := false;
    begin insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_ok, 'exported');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a change set was exported before approval';

    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_big, 'approve');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a 50% budget move was approved under the default 20% limit';
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_b, 'approve');
    exception when foreign_key_violation or check_violation or insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: client A decided client B''s change set';
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision, fingerprint) values (org_a, set_ok, 'approve', 'fake');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person supplied their own approval fingerprint';
    insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_ok, 'approve');
    assert (select fingerprint ~ '^[a-f0-9]{64}$' and created_by = user_a and max_daily_change_pct = 20 from public.change_set_decisions where set_id = set_ok), 'FAIL: the approval is not stamped by the database';
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_ok, 'reject');
    exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a change set was decided twice';
    insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_rej, 'reject');
    blocked := false;
    begin insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_rej, 'applied');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a rejected change set was marked applied';

    -- A wider limit lets the bigger move through; sign-off then needs a name.
    insert into public.client_settings (org_id, max_daily_change_pct, client_signoff) values (org_a, 50, true);
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_big, 'approve');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a change was approved without the client''s recorded sign-off';
    insert into public.change_set_decisions (org_id, set_id, decision, client_ok_by) values (org_a, set_big, 'approve', '  Dana at Client A ');
    assert (select client_ok_by = 'Dana at Client A' and max_daily_change_pct = 50 from public.change_set_decisions where set_id = set_big), 'FAIL: sign-off or the limit used is not recorded';
    assert (select count(*) from public.client_settings where org_id = org_a) = 1, 'FAIL: the guardrails were not saved';

    -- ---- Export and apply: members, approved sets only, applied once ----------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_ok, 'exported');
    insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_ok, 'exported');
    blocked := false;
    begin insert into public.change_set_events (org_id, set_id, kind, applied_on) values (org_a, set_ok, 'applied', '2020-01-01');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the apply date could be chosen';
    insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_ok, 'applied');
    assert (select applied_on = (now() at time zone 'America/New_York')::date from public.change_set_events where set_id = set_ok and kind = 'applied'), 'FAIL: the apply date is not stamped';
    blocked := false;
    begin insert into public.change_set_events (org_id, set_id, kind) values (org_a, set_ok, 'applied');
    exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: a change set was marked applied twice';
    blocked := false;
    begin update public.change_sets set items = '[]' where id = set_ok; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: an approved change set was edited';
    blocked := false;
    begin delete from public.change_set_decisions where set_id = set_ok; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a decision was deleted';
    blocked := false;
    begin delete from public.change_set_events where set_id = set_ok; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the change history was deleted';

    -- ---- Read isolation ----------------------------------------------------------------------------------------
    assert (select count(*) from public.change_sets) = 3 and (select count(*) from public.media_plans) = 2, 'FAIL: client A''s member sees the wrong rows';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.change_sets) = 1 and (select count(*) from public.media_plans) = 1
       and (select count(*) from public.change_set_decisions) = 0 and (select count(*) from public.change_set_events) = 0
       and (select count(*) from public.client_settings) = 0 and (select count(*) from public.media_plan_approvals) = 0, 'FAIL: client B sees client A''s plans, changes or guardrails';

    -- ---- Client report link ------------------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    insert into public.client_reports (org_id, week_to, body) values (org_a, '2026-11-08', '{"headline":"hello"}') returning id, token into rep, tok;
    assert tok ~ '^[a-f0-9]{64}$', 'FAIL: the report link is not a random token';
    blocked := false;
    begin insert into public.client_reports (org_id, week_to, body, token) values (org_a, '2026-11-08', '{}', repeat('a', 64));
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person chose their own report token';
    blocked := false;
    begin insert into public.client_reports (org_id, week_to, body) values (org_b, '2026-11-08', '{}');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: client A made a report for client B';
    blocked := false;
    begin update public.client_reports set body = '{"headline":"changed"}' where id = rep; get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a sent report was edited';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.client_reports) = 0, 'FAIL: client B sees client A''s reports';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '', true);
    assert (public.shared_client_report(tok) -> 'body' ->> 'headline') = 'hello', 'FAIL: the report link does not open';
    assert (public.shared_client_report(tok) ->> 'brand') = 'Agency Test Client A', 'FAIL: the report does not name the client';
    assert public.shared_client_report(repeat('b', 64)) is null and public.shared_client_report('x') is null, 'FAIL: a wrong link opened something';
    blocked := false;
    begin perform 1 from public.client_reports; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitors can read the reports table';
    blocked := false;
    begin perform 1 from public.change_sets; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitors can read change sets';
    blocked := false;
    begin perform 1 from public.media_plans; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitors can read media plans';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_m, 'role', 'authenticated')::text, true);
    assert (select open_count from public.client_reports where id = rep) = 2, 'FAIL: opens are not counted';
    update public.client_reports set revoked_at = '2000-01-01' where id = rep;
    assert (select revoked_at > now() - interval '1 minute' from public.client_reports where id = rep), 'FAIL: the turn-off time could be faked';
    blocked := false;
    begin update public.client_reports set revoked_at = null where id = rep;
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a turned-off link was turned back on';
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '', true);
    assert public.shared_client_report(tok) is null, 'FAIL: a turned-off link still opens';

    -- ---- Kitchen for A reads only A and can't write --------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.change_sets) = 3 and (select count(*) from public.media_plans) = 2 and (select count(*) from public.client_reports) = 1, 'FAIL: the kitchen for A sees the wrong rows';
    blocked := false;
    begin insert into public.change_set_decisions (org_id, set_id, decision) values (org_a, set_rej, 'approve');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen approved a change set';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values (org_a, 'google', 'K', '[{"kind":"status","campaign":"X","to":"paused"}]');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen proposed a change';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.change_sets) = 1, 'FAIL: the kitchen for B sees client A';
    perform set_config('app.org_id', '', true);

    -- ---- The demo brand can't plan, change or report ---------------------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true); -- no signed-in person: the guard itself must refuse
    blocked := false;
    begin insert into public.media_plans (org_id, month, total_usd, channels) values ('de300000-0000-4000-a000-000000000001', '2026-11-01', 10, '[{"channel":"Meta","budget":10}]');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand saved a media plan';
    blocked := false;
    begin insert into public.change_sets (org_id, platform, title, items) values ('de300000-0000-4000-a000-000000000001', 'google', 'D', '[{"kind":"status","campaign":"X","to":"paused"}]');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand saved a change set';
    blocked := false;
    begin insert into public.client_reports (org_id, week_to, body) values ('de300000-0000-4000-a000-000000000001', '2026-11-08', '{}');
    exception when sqlstate 'P0D01' or insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the demo brand made a report link';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
