-- Lock test: sharing approved briefs (brief_shares, public.shared_brief, public.frame_is_shared).
-- Run AFTER supabase/migrations/20261021010000_brief_shares.sql (already applied).
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b constant uuid := '00000000-0000-4000-a000-00000000000b';
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; prod_a uuid; td uuid; rb_id uuid; share_c uuid; share_a uuid; tok_c text; tok_a text; frame text;
  j jsonb; blocked boolean;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (user_a, 'sh-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'sh-b@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com';
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Share Brand A');
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Share Brand B');

    -- Fixtures (as admin): a finished breakdown with one frame and a finished, unblocked brief.
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    insert into public.products (org_id, name) values (org_a, 'Dew Serum') returning id into prod_a;
    insert into public.creative_teardowns (org_id, video_ref, tiktok_id, cohort, status, creator) values (org_a, '7400000000000000301', '7400000000000000301', 'picked', 'completed', 'maya') returning id into td;
    frame := org_a::text || '/' || td::text || '/0.jpg';
    insert into public.teardown_frames (org_id, teardown_id, n, at_s, storage_path) values (org_a, td, 0, 1.5, frame);
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.reference_briefs (org_id, product_id, teardown_ids) values (org_a, prod_a, array[td]) returning id into rb_id;
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.reference_briefs set status = 'completed', guard_status = 'ok', title = 'Glow test',
      brief = '{"title":"Glow test","shot_list":[],"why_it_works":[{"point":"x"}],"creator_profile":"skincare creators"}'::jsonb where id = rb_id;

    -- ---- Only approved briefs can be shared -------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.brief_shares (org_id, brief_id, view) values (org_a, rb_id, 'creator'); exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: an unapproved brief was shared';
    insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'approve');
    insert into public.brief_shares (org_id, brief_id, view) values (org_a, rb_id, 'creator') returning id, token into share_c, tok_c;
    insert into public.brief_shares (org_id, brief_id, view) values (org_a, rb_id, 'agency') returning id, token into share_a, tok_a;
    assert tok_c ~ '^[a-f0-9]{64}$' and tok_c <> tok_a, 'FAIL: share tokens are not random 64-character codes';
    assert (select expires_at between now() + interval '29 days' and now() + interval '31 days' from public.brief_shares where id = share_c), 'FAIL: links don''t expire after 30 days';
    blocked := false;
    begin insert into public.brief_shares (org_id, brief_id, view, token) values (org_a, rb_id, 'creator', repeat('a', 64)); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person chose their own token';
    blocked := false;
    begin update public.brief_shares set expires_at = now() + interval '10 years' where id = share_c; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a person extended a link';

    -- ---- Other brands see and do nothing -------------------------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.brief_shares) = 0, 'FAIL: B sees A''s share links';
    blocked := false;
    begin insert into public.brief_shares (org_id, brief_id, view) values (org_a, rb_id, 'agency'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B shared A''s brief';
    update public.brief_shares set revoked_at = now() where id = share_c; -- RLS: touches nothing
    perform set_config('role', admin_role, true);
    assert (select revoked_at is null from public.brief_shares where id = share_c), 'FAIL: B turned off A''s link';

    -- ---- Someone without a login, holding the link ----------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.brief_shares; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon reads the share links table';
    j := public.shared_brief(tok_c);
    assert j ->> 'view' = 'creator' and j ->> 'title' = 'Glow test', 'FAIL: the creator link did not open';
    assert not (j -> 'brief') ? 'why_it_works' and not (j -> 'brief') ? 'creator_profile' and jsonb_array_length(j -> 'refs') = 0,
      'FAIL: the creator version shows agency-only details';
    j := public.shared_brief(tok_a);
    assert j ->> 'view' = 'agency' and (j -> 'brief') ? 'why_it_works' and jsonb_array_length(j -> 'refs') = 1
      and j -> 'refs' -> 0 ->> 'creator' = 'maya', 'FAIL: the agency link did not open with its references';
    assert public.frame_is_shared(frame), 'FAIL: frames of a shared agency brief are not readable';
    assert not public.frame_is_shared(org_b::text || '/' || td::text || '/0.jpg'), 'FAIL: a frame path for the wrong brand passed';
    assert public.shared_brief(repeat('0', 64)) is null and public.shared_brief('nope') is null, 'FAIL: a made-up token opened something';

    -- ---- Turning off, rejecting and expiry close the links -----------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    update public.brief_shares set revoked_at = now() where id = share_c;
    blocked := false;
    begin update public.brief_shares set revoked_at = null where id = share_c; exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: a turned-off link was turned back on';
    assert public.shared_brief(tok_c) is null, 'FAIL: a turned-off link still opens';
    insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'reject');
    assert public.shared_brief(tok_a) is null, 'FAIL: a rejected brief still opens';
    assert not public.frame_is_shared(frame), 'FAIL: frames stay readable after the brief was rejected';
    insert into public.reference_brief_decisions (org_id, brief_id, decision) values (org_a, rb_id, 'approve');
    assert public.shared_brief(tok_a) is not null, 'FAIL: re-approving did not reopen the live link';
    perform set_config('role', admin_role, true);
    perform set_config('request.jwt.claims', '', true);
    update public.brief_shares set expires_at = now() - interval '1 minute' where id = share_a;
    assert public.shared_brief(tok_a) is null and not public.frame_is_shared(frame), 'FAIL: an expired link still opens';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null;
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
