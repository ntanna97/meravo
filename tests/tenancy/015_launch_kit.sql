-- Lock test: listing_drafts + listing_approvals (launch kit).
-- Proves: only the kitchen writes drafts, only for its own brand; only finished, unblocked drafts
-- can be approved; approvals are append-only and can't be faked; nothing crosses brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; prod_b uuid; d_ok uuid; d_blocked uuid; d_pending uuid; d_b uuid; ap uuid;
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
    org_a := public.create_organization('Launch Test Brand A');
    insert into public.products (org_id, name) values (org_a, 'Serum A') returning id into prod_a;
    insert into public.listing_drafts (org_id, product_id) values (org_a, prod_a) returning id into d_ok;
    insert into public.listing_drafts (org_id, product_id) values (org_a, prod_a) returning id into d_blocked;
    insert into public.listing_drafts (org_id, product_id) values (org_a, prod_a) returning id into d_pending;
    blocked := false;
    begin update public.listing_drafts set status = 'completed', guard_status = 'ok' where id = d_ok;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: user faked a finished draft';

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Launch Test Brand B');
    insert into public.products (org_id, name) values (org_b, 'Serum B') returning id into prod_b;
    insert into public.listing_drafts (org_id, product_id) values (org_b, prod_b) returning id into d_b;
    blocked := false;
    begin insert into public.listing_drafts (org_id, product_id) values (org_a, prod_a);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B requested a listing for A';
    blocked := false;
    begin insert into public.listing_drafts (org_id, product_id) values (org_b, prod_a);
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A product';

    -- ---- Kitchen for A finishes two drafts --------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    update public.listing_drafts set status = 'completed', guard_status = 'ok', listing = '{"title":"t"}' where id = d_ok;
    update public.listing_drafts set status = 'completed', guard_status = 'blocked', listing = '{"title":"t"}' where id = d_blocked;
    update public.listing_drafts set status = 'failed' where id = d_b;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: kitchen A changed B draft';
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description) values (org_a, d_ok, 't', 'd');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen approved a listing';
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.listing_drafts where org_id = org_a) = 0, 'FAIL: kitchen B reads A drafts';

    -- ---- A approves -------------------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.listing_approvals (org_id, draft_id, final_title, final_description, final_points)
      values (org_a, d_ok, 'Dew Serum 30 ml', 'A light serum.', array['Hydrates']) returning id into ap;
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description) values (org_a, d_blocked, 't', 'd');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: approved a blocked draft';
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description) values (org_a, d_pending, 't', 'd');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: approved an unfinished draft';
    blocked := false;
    begin update public.listing_approvals set final_title = 'x' where id = ap;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval edited';
    blocked := false;
    begin delete from public.listing_approvals where id = ap;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval deleted';
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description, approved_by) values (org_a, d_ok, 't', 'd', user_b);
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: approval in someone else''s name';

    -- ---- B sees and touches nothing of A ----------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.listing_drafts where org_id = org_a) = 0, 'FAIL: B sees A drafts';
    assert (select count(*) from public.listing_approvals) = 0, 'FAIL: B sees A approvals';
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description) values (org_a, d_ok, 't', 'd');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B approved A listing';
    blocked := false;
    begin insert into public.listing_approvals (org_id, draft_id, final_title, final_description) values (org_b, d_ok, 't', 'd');
    exception when check_violation or foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B attached A draft to its own approval';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.listing_drafts; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read drafts';

    perform set_config('role', admin_role, true);
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'listing_approvals') = 1,
      'FAIL: approval missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
