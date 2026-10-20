-- Lock test: follow_up_drafts (event-based follow-ups).
-- Proves: one draft per event; no drafts for do-not-contact creators; people can only dismiss (never write
-- the message); nothing crosses brands; the kitchen fills only its own brand; the demo brand can't use it.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; cr_a uuid; cr_dnc uuid; fu_a uuid;
  blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'fu-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'fu-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Follow-up Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Follow-up Brand B');

    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.products (org_id, name) values (org_a, 'Lip Dew') returning id into prod_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'maya') returning id into cr_a;
    insert into public.brand_creators (org_id, handle) values (org_a, 'stopplease') returning id into cr_dnc;
    update public.creator_relationships set status = 'do_not_contact' where creator_id = cr_dnc;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key, why)
      values (org_a, cr_a, prod_a, 'delivered', 'delivered:s1', 'Delivered') returning id into fu_a;
    assert (select status from public.follow_up_drafts where id = fu_a) = 'pending', 'FAIL: draft not pending';
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_a, cr_a, prod_a, 'delivered', 'delivered:s1');
    exception when unique_violation then blocked := true; end;
    assert blocked, 'FAIL: two drafts for one event';
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_a, cr_dnc, prod_a, 'no_reply', 'no_reply:x');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a follow-up for a do-not-contact creator';
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key, message) values (org_a, cr_a, prod_a, 'posted', 'posted:x', 'Fake');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person wrote the message';
    blocked := false;
    begin update public.follow_up_drafts set message = 'changed' where id = fu_a; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person edited the drafted message';

    -- ---- Brand B sees and touches nothing of A ---------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.follow_up_drafts) = 0, 'FAIL: B sees A follow-ups';
    update public.follow_up_drafts set dismissed_at = now() where id = fu_a;
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_a, cr_a, prod_a, 'posted', 'posted:b');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B asked for A''s follow-up';
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_b, cr_a, prod_a, 'posted', 'posted:b');
    exception when foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B used A''s creator';

    -- ---- Kitchen ----------------------------------------------------------------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    update public.follow_up_drafts set message = 'hacked' where id = fu_a;
    perform set_config('app.org_id', org_a::text, true);
    assert (select message from public.follow_up_drafts where id = fu_a) is null, 'FAIL: kitchen B wrote A''s follow-up';
    update public.follow_up_drafts set status = 'completed', message = 'Hope you love it!' where id = fu_a;
    assert (select message from public.follow_up_drafts where id = fu_a) = 'Hope you love it!', 'FAIL: kitchen A should fill its follow-up';
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_a, cr_a, prod_a, 'posted', 'posted:k');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: the kitchen created a follow-up';

    -- ---- A dismisses; B's earlier attempt didn't --------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    assert (select dismissed_at from public.follow_up_drafts where id = fu_a) is null, 'FAIL: B dismissed A''s follow-up';
    update public.follow_up_drafts set dismissed_at = now() where id = fu_a;
    assert (select dismissed_at from public.follow_up_drafts where id = fu_a) is not null, 'FAIL: A could not dismiss';

    perform set_config('role', admin_role, true);
    update public.organizations set is_demo = true where id = org_a;
    perform set_config('role', 'authenticated', true);
    blocked := false;
    begin insert into public.follow_up_drafts (org_id, creator_id, product_id, kind, trigger_key) values (org_a, cr_a, prod_a, 'posted', 'posted:demo');
    exception when sqlstate 'P0D01' then blocked := true; end;
    assert blocked, 'FAIL: the demo brand used the follow-up writer';

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.follow_up_drafts; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads follow-ups';

    perform set_config('role', admin_role, true);
    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
