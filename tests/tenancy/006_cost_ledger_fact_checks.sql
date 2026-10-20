-- Lock test: cost_ledger (AI receipt book) + fact_checks.
-- One self-contained block; everything inside is rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; chk_a uuid; chk_b uuid;
  blocked boolean;
  n integer;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('AI Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.fact_checks (org_id, product_id) values (org_a, prod_a) returning id into chk_a;

    -- Users can't write receipts or fake check results.
    blocked := false;
    begin insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd)
          values (org_a, 'x', 'anthropic', 'm', 0, 0, 0);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could write to the receipt book';
    blocked := false;
    begin update public.fact_checks set status = 'completed', summary = 'all good' where id = chk_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could fake a fact check result';
    blocked := false;
    begin insert into public.fact_checks (org_id, product_id, status) values (org_a, prod_a, 'completed');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user could create an already-completed check';

    -- ---- B ------------------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('AI Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;
    insert into public.fact_checks (org_id, product_id) values (org_b, prod_b) returning id into chk_b;
    assert not exists (select 1 from public.fact_checks where id = chk_a), 'FAIL: B can see A fact check';

    blocked := false;
    begin insert into public.fact_checks (org_id, product_id) values (org_a, prod_a);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B could request a check on A product';
    blocked := false;
    begin insert into public.fact_checks (org_id, product_id) values (org_b, prod_a);
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B could point its check at A product';

    -- ---- Kitchen for A ---------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd)
      values (org_a, 'fact_check', 'anthropic', 'claude-sonnet-5-5', 3000, 800, 0.014);
    update public.fact_checks set status = 'completed', summary = 'ok' where id = chk_a;
    get diagnostics n = row_count;
    assert n = 1, 'FAIL: A job could not finish A check';

    blocked := false;
    begin insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd)
          values (org_b, 'fact_check', 'anthropic', 'm', 1, 1, 9.99);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: A job could bill Brand B';
    update public.fact_checks set status = 'failed' where id = chk_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job changed B check';

    blocked := false;
    begin update public.cost_ledger set cost_usd = 0 where org_id = org_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: receipts can be edited';
    blocked := false;
    begin delete from public.cost_ledger where org_id = org_a;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: receipts can be deleted';

    perform set_config('app.org_id', '', true);
    assert (select count(*) from public.cost_ledger) = 0, 'FAIL: undeclared job can see receipts';

    -- ---- A sees its receipt; B does not ------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.cost_ledger) = 1, 'FAIL: A cannot see its own receipt';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.cost_ledger) = 0, 'FAIL: B can see A receipts';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.cost_ledger; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read receipts';
    blocked := false;
    begin perform 1 from public.fact_checks; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read fact checks';

    perform set_config('role', admin_role, true);
    assert (select status from public.fact_checks where id = chk_b) = 'pending', 'FAIL: B check was changed';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
