-- Lock test: org_reviewers, content_tag_reviews, effective_tags(), what_works(), review_queue().
-- Proves: only owners add reviewers; only active reviewers review, and only videos their own
-- brand found; reviews are append-only and stamped by the database (not the browser);
-- an expert's answer beats the AI for that brand only; nothing leaks across brands.
-- One self-contained block, rolled back at the end. Paste into the Supabase SQL Editor and Run.

do $$
declare
  user_a  constant uuid := '00000000-0000-4000-a000-00000000000a';
  user_b  constant uuid := '00000000-0000-4000-a000-00000000000b';
  user_c  constant uuid := '00000000-0000-4000-a000-00000000000c'; -- plain member of A
  admin_role constant text := current_user;
  org_a uuid; org_b uuid; col_a uuid; col_b uuid; v1 uuid; v2 uuid; v3 uuid; v4 uuid; rev_a uuid; rev_row uuid;
  blocked boolean;
  n integer;
  r record;
begin
  begin -- rolled back at the end
    insert into auth.users (id, email, aud, role) values
      (user_a, 'tenancy-test-a@example.com', 'authenticated', 'authenticated'),
      (user_b, 'tenancy-test-b@example.com', 'authenticated', 'authenticated'),
      (user_c, 'tenancy-test-c@example.com', 'authenticated', 'authenticated');
    update public.account_approvals set status = 'approved' where email like '%@example.com'; -- test users count as approved (rolled back)

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    org_a := public.create_organization('Review Test Brand A');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_a, 'A scan', 'hashtag', array['a'], 10) returning id into col_a;
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    org_b := public.create_organization('Review Test Brand B');
    insert into public.content_collections (org_id, name, query_type, terms, per_term)
      values (org_b, 'B scan', 'hashtag', array['b'], 10) returning id into col_b;

    perform set_config('role', admin_role, true);
    insert into public.memberships (org_id, user_id, role) values (org_a, user_c, 'member');

    -- Kitchen for A: four videos; v1-v3 have AI labels, v4 has none.
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_a::text, true);
    insert into public.content_videos (external_id, url, views, likes) values ('rv1', 'https://t/1', 1000, 200) returning id into v1;
    insert into public.content_videos (external_id, url, views, likes) values ('rv2', 'https://t/2', 1000, 100) returning id into v2;
    insert into public.content_videos (external_id, url, views, likes) values ('rv3', 'https://t/3', 1000, 20) returning id into v3;
    insert into public.content_videos (external_id, url, views, likes) values ('rv4', 'https://t/4', 1000, 50) returning id into v4;
    insert into public.content_collection_items (org_id, collection_id, video_id) values
      (org_a, col_a, v1), (org_a, col_a, v2), (org_a, col_a, v3), (org_a, col_a, v4);
    insert into public.content_video_tags (video_id, hook_type, format, claim_types, confidence) values
      (v1, 'pov', 'routine', array['efficacy'], 0.40), (v2, 'pov', 'review', array['sensory'], 0.90), (v3, 'question', 'review', '{}', 0.60);

    -- ---- Who may review ----------------------------------------------------------------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', user_c, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.org_reviewers (org_id, user_id, display_name, credential) values (org_a, user_c, 'C', 'other');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: a plain member made themselves a reviewer';

    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    blocked := false;
    begin insert into public.org_reviewers (org_id, user_id, display_name, credential) values (org_a, user_b, 'B', 'other');
    exception when insufficient_privilege or foreign_key_violation then blocked := true; end;
    assert blocked, 'FAIL: B added a reviewer to A';

    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    insert into public.org_reviewers (org_id, user_id, display_name, credential) values (org_a, user_a, 'Ana', 'esthetician') returning id into rev_a;

    -- Queue before reviewing: least-confident AI first, unlabelled v4 not in the queue.
    assert (select count(*) from public.review_queue(org_a, false, 50)) = 3, 'FAIL: queue size';
    assert (select video_id from public.review_queue(org_a, false, 1)) = v1, 'FAIL: least-confident first';

    -- ---- Reviews -----------------------------------------------------------------------
    insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision, hook_type, format, claim_types)
      values (org_a, v1, 1, 'correct', 'question', 'routine', array['efficacy']) returning id into rev_row;
    insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision, hook_type)
      values (org_a, v2, 1, 'approve', 'faked');       -- label ignored on approve
    insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision)
      values (org_a, v3, 1, 'unusable');

    select * into r from public.content_tag_reviews where id = rev_row;
    assert r.reviewer_name = 'Ana' and r.credential = 'esthetician', 'FAIL: reviewer not stamped';
    assert r.changed_fields = array['hook_type'], 'FAIL: changed fields: ' || r.changed_fields::text;
    assert r.ai_snapshot ->> 'hook_type' = 'pov', 'FAIL: AI snapshot missing';
    assert (select hook_type from public.content_tag_reviews where video_id = v2) = 'pov', 'FAIL: approve did not copy AI labels';

    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_a, v4, 1, 'approve');
    exception when check_violation then blocked := true; end;
    assert blocked, 'FAIL: approved a video with no AI labels';

    -- Append-only + stamped by the database.
    blocked := false;
    begin update public.content_tag_reviews set decision = 'approve' where id = rev_row;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: review could be edited';
    blocked := false;
    begin delete from public.content_tag_reviews where id = rev_row;
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: review could be deleted';
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision, reviewer_name) values (org_a, v1, 1, 'unusable', 'Dr Fake');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: browser could set reviewer name';
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, reviewer_id, rubric_version, decision) values (org_a, v1, user_c, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: reviewed in someone else''s name';

    -- Expert beats AI; unusable is left out.
    assert (select hook_type from public.effective_tags(org_a) where video_id = v1) = 'question', 'FAIL: expert label did not win';
    assert (select videos from public.what_works(org_a, 'hook_type') where value = 'question') = 1, 'FAIL: question count';
    assert (select expert_checked from public.what_works(org_a, 'hook_type') where value = 'pov') = 1, 'FAIL: pov expert count';
    assert (select count(*) from public.what_works(org_a, 'hook_type', null, true)) = 2, 'FAIL: expert-only filter';
    assert (select count(*) from public.review_queue(org_a, false, 50)) = 0, 'FAIL: queue not cleared';
    assert (select count(*) from public.review_queue(org_a, true, 50)) = 3, 'FAIL: reviewed list';

    -- Plain member can read but not review.
    perform set_config('request.jwt.claims', json_build_object('sub', user_c, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_tag_reviews) = 3, 'FAIL: member should read brand reviews';
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_a, v1, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: non-reviewer saved a review';

    -- Paused reviewer can't review.
    perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
    update public.org_reviewers set active = false where id = rev_a;
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_a, v1, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: paused reviewer saved a review';

    -- ---- Brand B sees and changes nothing of A ------------------------------------------
    perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.content_tag_reviews) = 0, 'FAIL: B sees A reviews';
    assert (select count(*) from public.org_reviewers) = 0, 'FAIL: B sees A reviewers';
    assert (select count(*) from public.effective_tags(org_a)) = 0, 'FAIL: B sees A effective labels';
    assert (select count(*) from public.what_works(org_a, 'hook_type')) = 0, 'FAIL: B computes A patterns';
    assert (select count(*) from public.review_queue(org_a, true, 50)) = 0, 'FAIL: B sees A queue';
    update public.org_reviewers set active = true where id = rev_a;
    get diagnostics n = row_count;
    assert n = 0, 'FAIL: B changed A reviewer';
    insert into public.org_reviewers (org_id, user_id, display_name, credential) values (org_b, user_b, 'Bea', 'brand_team');
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_b, v1, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B reviewed a video its brand never found';
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_a, v1, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: B reviewed for A';

    -- ---- Kitchen: reads only its own brand, never writes reviews ---------------------------
    perform set_config('role', 'meravo_worker', true);
    perform set_config('request.jwt.claims', '', true);
    perform set_config('app.org_id', org_b::text, true);
    assert (select count(*) from public.content_tag_reviews where org_id = org_a) = 0, 'FAIL: B job reads A reviews';
    perform set_config('app.org_id', org_a::text, true);
    assert (select count(*) from public.content_tag_reviews) = 3, 'FAIL: A job should read A reviews';
    blocked := false;
    begin insert into public.content_tag_reviews (org_id, video_id, rubric_version, decision) values (org_a, v1, 1, 'unusable');
    exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: kitchen wrote a review';

    -- ---- Strangers -------------------------------------------------------------------------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    blocked := false;
    begin perform 1 from public.content_tag_reviews; exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can read reviews';
    blocked := false;
    begin perform 1 from public.what_works(org_a, 'hook_type'); exception when insufficient_privilege then blocked := true; end;
    assert blocked, 'FAIL: anon can run what_works';

    -- ---- Every review landed in the diary ---------------------------------------------------
    perform set_config('role', admin_role, true);
    assert (select count(*) from public.audit_events where org_id = org_a and table_name = 'content_tag_reviews') = 3,
      'FAIL: reviews missing from audit history';

    raise exception using errcode = 'TTEST', message = 'rollback';
  exception when sqlstate 'TTEST' then
    null; -- everything above is undone
  end;

  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
    'FAIL: tables without RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity);
end $$;

select 'ALL TENANCY TESTS PASSED' as result;
