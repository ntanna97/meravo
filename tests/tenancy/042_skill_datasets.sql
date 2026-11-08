-- Lock test: Skills data feeds (skill_datasets). Proves: a brand only sees and adds its own feeds; feeds can't be
-- edited or deleted; the saver is always the signed-in person; bad shapes are refused; the kitchen only reads its
-- own brand and can't write; anonymous visitors see nothing; the demo brand can't upload.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; ds_a uuid;
  blocked boolean;
  n integer;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Skills Test Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Skills Test Brand B');
    insert into public.skill_datasets (org_id, feed, source, file_name, row_count, rows)
      values (org_b, 'by_geo', 'upload', 'b.csv', 1, '[{"region":"Texas"}]');

    -- ---- Brand A adds its own feed; the saver is stamped ------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.skill_datasets (org_id, feed, source, file_name, row_count, rows, created_by)
      values (org_a, 'by_geo', 'upload', 'a.csv', 2, '[{"region":"Ohio"},{"region":"Utah"}]', user_b) returning id into ds_a;
    assert (select created_by from public.skill_datasets where id = ds_a) = user_a, 'FAIL: the saver could be faked';
    insert into public.skill_datasets (org_id, feed, source) values (org_a, 'by_geo', 'sample');

    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, file_name, row_count, rows) values (org_b, 'by_geo', 'upload', 'x.csv', 1, '[{}]');
    exception when insufficient_privilege or check_violation then blocked := true; end;
    assert blocked, 'FAIL: brand A added a feed to brand B';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, row_count, rows) values (org_a, 'by_geo', 'upload', 3, '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a row count that does not match the rows was saved';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, row_count, rows) values (org_a, 'Bad Feed!', 'upload', 1, '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a bad feed name was saved';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source, row_count, rows) values (org_a, 'by_geo', 'sample', 1, '[{}]');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a sample switch carried rows';

    -- ---- Read isolation; no edits, no deletes --------------------------------------------------------------
    assert (select count(*) from public.skill_datasets where org_id = org_a) = 2, 'FAIL: brand A cannot read its feeds';
    assert (select count(*) from public.skill_datasets where org_id = org_b) = 0, 'FAIL: brand A sees brand B feeds';
    blocked := false;
    begin update public.skill_datasets set file_name = 'x' where id = ds_a;
      get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a feed was edited';
    blocked := false;
    begin delete from public.skill_datasets where id = ds_a;
      get diagnostics n = row_count; blocked := n = 0;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a feed was deleted';

    -- ---- Kitchen for A reads only A and can't write --------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.skill_datasets) = 2, 'FAIL: the kitchen for A sees other brands';
    blocked := false;
    begin insert into public.skill_datasets (org_id, feed, source) values (org_a, 'by_geo', 'sample');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen wrote a feed';

    -- ---- Anonymous visitors see nothing ----------------------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('app.org_id', '', true);
    blocked := false;
    begin perform 1 from public.skill_datasets; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anonymous visitors can read feeds';

    -- ---- The demo brand can't upload ----------------------------------------------------------------------
    blocked := false;
    begin
      perform set_config('role', admin_role, true);
      perform set_config('request.jwt.claims', '', true); -- no signed-in person: the guard itself must refuse
      insert into public.skill_datasets (org_id, feed, source, file_name, row_count, rows) values ('de300000-0000-4000-a000-000000000001', 'by_geo', 'upload', 'demo.csv', 1, '[{}]');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand could upload a feed';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
