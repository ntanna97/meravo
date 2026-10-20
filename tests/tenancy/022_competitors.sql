-- Lock test: brand_competitors and competitor links on collections and teardowns.
-- Proves: which competitors a brand watches stays private; nobody can point a collection or teardown at
-- another brand's competitor; the kitchen reads only its own brand's competitors.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; comp_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'comp-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'comp-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Competitor Brand A');
    insert into public.brand_competitors (org_id, name, handle) values (org_a, 'Rival', 'rivalbrand') returning id into comp_a;
    blocked := false;
    begin insert into public.brand_competitors (org_id, name, handle) values (org_a, 'Bad', 'not a handle!'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an invalid handle was accepted';
    insert into public.content_collections (org_id, competitor_id, name, query_type, terms, per_term, sort, date_range, depth)
      values (org_a, comp_a, 'Competitor: Rival', 'profile', '{rivalbrand}', 30, 'most_liked', 'all', 'standard');

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Competitor Brand B');
    assert (select count(*) from public.brand_competitors) = 0, 'FAIL: B sees which competitors A watches';
    blocked := false;
    begin insert into public.content_collections (org_id, competitor_id, name, query_type, terms, per_term, sort, date_range, depth)
      values (org_b, comp_a, 'Sneaky', 'profile', '{rivalbrand}', 30, 'most_liked', 'all', 'standard');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B pointed a collection at A''s competitor';
    blocked := false;
    begin insert into public.teardown_runs (org_id, competitor_id) values (org_b, comp_a); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B pointed a teardown at A''s competitor';
    blocked := false;
    begin update public.brand_competitors set name = 'Hacked' where id = comp_a; exception when insufficient_privilege then blocked := true; end;
    assert (select count(*) from public.brand_competitors) = 0, 'FAIL: B changed A''s competitor';

    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.brand_competitors) = 0, 'FAIL: kitchen B reads A competitors';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.brand_competitors) = 1, 'FAIL: kitchen A should read its competitor';
    blocked := false;
    begin insert into public.brand_competitors (org_id, name, handle) values (org_a, 'K', 'kitchenadd'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen added a competitor';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select name from public.brand_competitors where id = comp_a) = 'Rival', 'FAIL: A''s competitor was changed by B';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.brand_competitors; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads competitors';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
