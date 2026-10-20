-- Lock test: product_imports + the private "imports" spreadsheet bucket.
-- One self-contained block; everything inside is rolled back at the end.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; imp_a uuid; imp_b uuid;
  blocked boolean;
  n integer;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    -- ---- A: brand, import request, spreadsheet upload ------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Import Test Brand A');
    insert into public.product_imports (org_id, file_name, file_path, rows, total_rows)
      values (org_a, 'a.csv', org_a::text || '/a.csv', '[{"name":"Serum A"}]', 1)
      returning id into imp_a;
    insert into storage.objects (bucket_id, name) values ('imports', org_a::text || '/a.csv');

    assert (select status from public.product_imports where id = imp_a) = 'pending', 'FAIL: new import not pending';

    -- A can't mark its own import done or fake its results.
    blocked := false;
    begin
      update public.product_imports set status = 'completed', added_count = 999 where id = imp_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: user could fake import results';
    blocked := false;
    begin
      insert into public.product_imports (org_id, file_name, rows, total_rows, status)
        values (org_a, 'x.csv', '[{"name":"x"}]', 1, 'completed');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: user could create an already-completed import';

    -- ---- B tries to reach A ----------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Import Test Brand B');
    insert into public.product_imports (org_id, file_name, rows, total_rows)
      values (org_b, 'b.csv', '[{"name":"Serum B"}]', 1) returning id into imp_b;

    assert not exists (select 1 from public.product_imports where id = imp_a), 'FAIL: B can see A import';
    assert (select count(*) from public.product_imports) = 1, 'FAIL: B should see only its own import';

    blocked := false;
    begin
      insert into public.product_imports (org_id, file_name, rows, total_rows)
        values (org_a, 'planted.csv', '[{"name":"planted"}]', 1);
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could create an import for Brand A';

    blocked := false;
    begin
      insert into public.product_imports (org_id, file_name, file_path, rows, total_rows)
        values (org_b, 'sneaky.csv', org_a::text || '/sneaky.csv', '[{"name":"x"}]', 1);
    exception when check_violation then blocked := true;
    end;
    assert blocked, 'FAIL: B import could point at a file in Brand A folder';

    -- Spreadsheet freezer: B can't upload into or read A's folder.
    blocked := false;
    begin
      insert into storage.objects (bucket_id, name) values ('imports', org_a::text || '/planted.csv');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: B could upload into Brand A folder';
    assert not exists (select 1 from storage.objects where bucket_id = 'imports' and name like org_a::text || '/%'),
      'FAIL: B can see Brand A spreadsheets';
    insert into storage.objects (bucket_id, name) values ('imports', org_b::text || '/b.csv'); -- own folder is fine

    -- ---- Kitchen working for A --------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    assert exists (select 1 from public.product_imports where id = imp_a), 'FAIL: A job cannot see A import';
    assert not exists (select 1 from public.product_imports where id = imp_b), 'FAIL: A job can see B import';
    update public.product_imports set status = 'completed', added_count = 1 where id = imp_a;
    get diagnostics n = row_count;
    assert n = 1, 'FAIL: A job could not finish A import';
    update public.product_imports set status = 'failed' where id = imp_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: A job changed B import';
    blocked := false;
    begin
      update public.product_imports set rows = '[]', total_rows = 0 where id = imp_a;
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: kitchen could rewrite the uploaded rows';

    -- ---- Signed-out visitor --------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.product_imports; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read imports';
    blocked := false;
    begin
      blocked := not exists (select 1 from storage.objects where bucket_id = 'imports');
    exception when insufficient_privilege then blocked := true;
    end;
    assert blocked, 'FAIL: anon can see spreadsheets';

    perform set_config('role', admin_role, true);
    assert (select status from public.product_imports where id = imp_b) = 'pending', 'FAIL: B import was changed';
    assert (select public from storage.buckets where id = 'imports') = false, 'FAIL: imports bucket is public';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
