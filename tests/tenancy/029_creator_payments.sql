-- Lock test: creator_payments (what the brand paid each creator).
-- Proves: members record payments; amounts must be positive except corrections; no future dates; the log
-- can't be edited; nothing crosses brands; the kitchen only reads its own brand.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; cr_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'pay-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'pay-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Pay Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Pay Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_a, cr_a, 'flat_fee', 150);
    insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_a, cr_a, 'correction', -50);
    blocked := false;
    begin insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_a, cr_a, 'flat_fee', -10); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a negative fee was accepted';
    blocked := false;
    begin insert into public.creator_payments (org_id, creator_id, kind, amount_usd, paid_on) values (org_a, cr_a, 'bonus', 10, current_date + 30); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a future payment date was accepted';
    blocked := false;
    begin update public.creator_payments set amount_usd = 1 where creator_id = cr_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a payment was edited';
    assert (select sum(amount_usd) from public.creator_payments) = 100, 'FAIL: payments not recorded';

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creator_payments) = 0, 'FAIL: B sees A payments';
    blocked := false;
    begin insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_a, cr_a, 'bonus', 5); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B recorded a payment for A';
    blocked := false;
    begin insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_b, cr_a, 'bonus', 5); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B used A''s creator';

    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.creator_payments) = 0, 'FAIL: kitchen B reads A payments';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.creator_payments) = 2, 'FAIL: kitchen A should read its payments';
    blocked := false;
    begin insert into public.creator_payments (org_id, creator_id, kind, amount_usd) values (org_a, cr_a, 'bonus', 5); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen recorded a payment';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.creator_payments; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads payments';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
