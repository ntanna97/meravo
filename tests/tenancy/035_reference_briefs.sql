-- Lock test: briefs written from breakdowns (reference_briefs + reference_brief_decisions).
-- Run AFTER supabase/migrations/20261021000000_reference_briefs.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; td1 uuid; td2 uuid; td_running uuid; td_b uuid; rb_id uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'rb-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'rb-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Brief Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Brief Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.products (org_id, name) values (org_a, 'Dew Serum') returning id into prod_a;
    insert into public.products (org_id, name) values (org_b, 'Other Serum') returning id into prod_b;
    insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort, status) values (org_a, '7400000000000000201', '7400000000000000201', 'picked', 'completed') returning id into td1;
    insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort, status) values (org_a, '7400000000000000202', '7400000000000000202', 'picked', 'completed') returning id into td2;
    insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort, status) values (org_a, '7400000000000000203', '7400000000000000203', 'picked', 'running') returning id into td_running;
    insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort, status) values (org_b, '7400000000000000204', '7400000000000000204', 'picked', 'completed') returning id into td_b;

    -- ---- What a member may ask for --------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td1, td_b]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: A used B''s breakdown';
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td_running]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unfinished breakdown was used';
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td1, td1]); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: the same breakdown was used twice';
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_b, array[td1]); exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: A wrote a brief for B''s product';
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids, status) values (org_a, prod_a, array[td1], 'completed'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person set the brief''s status';
    insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td1, td2]) returning id into rb_id;
    assert (select status = 'pending' and brief = '{}'::jsonb and requested_by = user_a from public.reference_briefs where id = rb_id), 'FAIL: request not blank/pending';
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td1]); exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two briefs were written at once for one brand';
    blocked := false;
    begin update public.reference_briefs set title = 'Hacked' where id = rb_id; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person edited the AI''s brief';
    blocked := false;
    begin insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'approve'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unfinished brief was approved';

    -- ---- Other brands see and do nothing --------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.reference_briefs) = 0, 'FAIL: B sees A''s briefs';
    blocked := false;
    begin insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'reject'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B decided on A''s brief';

    -- ---- Kitchen writes the result for its own brand only ---------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    update public.reference_briefs set status = 'completed' where id = rb_id;
    perform set_config('app.org_id', org_a::text, true);
    assert (select status from public.reference_briefs where id = rb_id) = 'pending', 'FAIL: kitchen B changed A''s brief';
    update public.reference_briefs set status = 'completed', title = 'Glow test', guard_status = 'blocked', completed_at = now() where id = rb_id;
    blocked := false;
    begin update public.reference_briefs set teardown_ids = array[td1] where id = rb_id; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen changed what the brand asked for';

    -- ---- Decisions: blocked briefs can't be approved; decisions are append-only ------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'approve'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a blocked brief was approved';
    insert into public.reference_brief_decisions (org_id, brief_id, decision, note) values (org_a, rb_id, 'reject', 'Off brand');
    assert (select decided_by from public.reference_brief_decisions where brief_id = rb_id) = user_a, 'FAIL: decision not stamped';
    blocked := false;
    begin update public.reference_brief_decisions set decision = 'approve' where brief_id = rb_id; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a decision was changed afterwards';
    blocked := false;
    begin delete from public.reference_brief_decisions where brief_id = rb_id; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a decision was deleted';

    -- ---- Demo brand can't; anon sees nothing ------------------------------------------------------------
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.reference_briefs set status = 'failed' where id = rb_id;
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td1]); exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand wrote a brief';
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.reference_briefs; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads briefs';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
