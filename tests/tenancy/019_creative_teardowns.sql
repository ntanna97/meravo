-- Lock test: teardown_runs, creative_teardowns, teardown_frames and the private "teardown-frames" bucket.
-- Proves: brands only see their own teardowns and frames; people can request a breakdown but can't write
-- results; the kitchen writes only for its own brand; one breakdown at a time; the demo brand can't start one;
-- frame paths must sit in the brand's own folder.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; run_a uuid; td_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Teardown Brand A');
    insert into public.teardown_runs (org_id) values (org_a) returning id into run_a;
    blocked := false;
    begin insert into public.teardown_runs (org_id) values (org_a); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two breakdowns at once';
    blocked := false;
    begin update public.teardown_runs set status = 'completed' where id = run_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user changed a run status';
    blocked := false;
    begin insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort) values (org_a, '7300000000000000001', '7300000000000000001', 'top');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user wrote a teardown';

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Teardown Brand B');
    blocked := false;
    begin insert into public.teardown_runs (org_id) values (org_a); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B requested a breakdown for A';

    -- ---- Kitchen for A writes a teardown and frames ---------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    update public.teardown_runs set status = 'running', planned = 1 where id = run_a;
    insert into public.creative_teardowns (org_id, run_id, video_ref, tiktok_id, cohort, status, themes, beats)
      values (org_a, run_a, '7300000000000000001', '7300000000000000001', 'top', 'completed', '{"hook":{"evidence":[]}}', '[]') returning id into td_a;
    insert into public.teardown_frames (org_id, teardown_id, n, at_s, storage_path) values (org_a, td_a, 0, 0.1, org_a::text || '/' || td_a::text || '/0.jpg');
    blocked := false;
    begin insert into public.teardown_frames (org_id, teardown_id, n, at_s, storage_path) values (org_a, td_a, 1, 1.0, org_b::text || '/' || td_a::text || '/1.jpg');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a frame path outside the brand folder was accepted';
    update public.teardown_runs set status = 'completed', done = 1, findings = '[{"theme":"hook"}]' where id = run_a;
    blocked := false;
    begin update public.teardown_runs set org_id = org_b where id = run_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen moved a run to another brand';
    blocked := false;
    begin insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort) values (org_b, '7300000000000000002', '7300000000000000002', 'top');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen A wrote a teardown for B';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.creative_teardowns) = 0, 'FAIL: kitchen B sees A teardowns';
    assert (select count(*) from public.teardown_frames) = 0, 'FAIL: kitchen B sees A frames';
    assert (select count(*) from public.teardown_runs) = 0, 'FAIL: kitchen B sees A runs';

    -- ---- People ----------------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creative_teardowns) = 1, 'FAIL: A should see its teardown';
    assert (select count(*) from public.teardown_frames) = 1, 'FAIL: A should see its frame';
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.creative_teardowns) = 0, 'FAIL: B sees A teardowns';
    assert (select count(*) from public.teardown_frames) = 0, 'FAIL: B sees A frames';
    assert (select count(*) from public.teardown_runs) = 0, 'FAIL: B sees A runs';

    -- ---- Frame files: B can't read A's folder, and nobody can upload ------------------------------
    perform set_config('role', admin_role, true);
    insert into storage.objects (bucket_id, name) values ('teardown-frames', org_a::text || '/' || td_a::text || '/0.jpg');
    perform set_config('role', 'authenticated', true);
    assert (select count(*) from storage.objects where bucket_id = 'teardown-frames') = 0, 'FAIL: B reads A frame files';
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from storage.objects where bucket_id = 'teardown-frames') = 1, 'FAIL: A cannot read its frame file';
    blocked := false;
    begin insert into storage.objects (bucket_id, name) values ('teardown-frames', org_a::text || '/x/9.jpg');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person uploaded a frame';

    -- ---- Demo brand can't start a breakdown ------------------------------------------------------
    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_b;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.teardown_runs (org_id) values (org_b); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand started a breakdown';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.creative_teardowns; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read teardowns';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
