-- Step 12: expert review layer for library labels (PRD F2 "refine with expert knowledge").
--
-- * org_reviewers: who in a brand may review, and their credential (owners grant it).
-- * content_tag_reviews: APPEND-ONLY. Every approve / correction / "not usable" is a new row,
--   so the table is itself the review trail. The newest review per (brand, video) wins over
--   the AI's label for that brand. Reviews are private to the brand (other brands keep the
--   AI label), because a brand's experts' opinions are the brand's own know-how.
-- * The rubric (what each label means) lives in code (lib/content/review.ts) with a version
--   number; every review records the rubric_version it was made under.
-- * what_works() replaces content_patterns(): it uses expert labels where they exist and
--   can be limited to expert-checked videos only.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.is_owner(target_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;
revoke all on function private.is_owner(uuid) from public, anon;
grant execute on function private.is_owner(uuid) to authenticated;

-- Did this brand's own collections find this video?
create or replace function private.org_has_video(target_org uuid, target_video uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_collection_items i
    where i.org_id = target_org and i.video_id = target_video
  );
$$;
revoke all on function private.org_has_video(uuid, uuid) from public, anon;
grant execute on function private.org_has_video(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reviewers (one row per brand member who may review)
-- ---------------------------------------------------------------------------
create table public.org_reviewers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  user_id       uuid not null,
  display_name  text not null check (char_length(display_name) between 1 and 80),
  credential    text not null check (credential in
                  ('esthetician', 'dermatologist', 'cosmetic_chemist', 'creative_strategist', 'brand_team', 'other')),
  active        boolean not null default true,
  granted_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, user_id),
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);
create trigger org_reviewers_touch before update on public.org_reviewers
  for each row execute function private.touch_updated_at();
create trigger org_reviewers_audit after insert or update or delete on public.org_reviewers
  for each row execute function private.write_audit_event();

create or replace function private.is_reviewer(target_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_reviewers r
    where r.org_id = target_org and r.user_id = (select auth.uid()) and r.active
  );
$$;
revoke all on function private.is_reviewer(uuid) from public, anon;
grant execute on function private.is_reviewer(uuid) to authenticated;

alter table public.org_reviewers enable row level security;

create policy "members read reviewers" on public.org_reviewers
  for select to authenticated using ((select private.is_member(org_id)));
create policy "owners add reviewers" on public.org_reviewers
  for insert to authenticated
  with check ((select private.is_owner(org_id)) and granted_by = (select auth.uid()));
create policy "owners change reviewers" on public.org_reviewers
  for update to authenticated
  using ((select private.is_owner(org_id)))
  with check ((select private.is_owner(org_id)));
create policy "kitchen reads its brand reviewers" on public.org_reviewers
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.org_reviewers from anon, authenticated, meravo_worker;
grant select on public.org_reviewers to authenticated;
grant insert (org_id, user_id, display_name, credential, active) on public.org_reviewers to authenticated;
grant update (display_name, credential, active) on public.org_reviewers to authenticated;
grant select on public.org_reviewers to meravo_worker;

-- ---------------------------------------------------------------------------
-- Reviews (append-only; newest per brand + video wins)
-- ---------------------------------------------------------------------------
create table public.content_tag_reviews (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity unique, -- tie-breaker for "newest"
  org_id          uuid not null references public.organizations (id) on delete cascade,
  video_id        uuid not null references public.content_videos (id) on delete cascade,
  reviewer_id     uuid references auth.users (id) on delete set null default auth.uid(),
  reviewer_name   text,          -- stamped from org_reviewers at insert
  credential      text,          -- stamped from org_reviewers at insert
  rubric_version  integer not null check (rubric_version >= 1),
  decision        text not null check (decision in ('approve', 'correct', 'unusable')),
  hook_type       text,
  format          text,
  demo_style      text,
  cta             text,
  creator_type    text,
  tone            text,
  claim_types     text[] not null default '{}',
  mentions_price  boolean,
  has_discount    boolean,
  changed_fields  text[] not null default '{}', -- stamped: which labels differ from the AI
  ai_snapshot     jsonb,                        -- stamped: the AI labels at review time
  note            text check (note is null or char_length(note) <= 1000),
  created_at      timestamptz not null default now()
);
create index content_tag_reviews_latest_idx on public.content_tag_reviews (org_id, video_id, seq desc);

-- Stamp who/what at insert so the trail can't be faked by the client.
create or replace function private.stamp_tag_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.content_video_tags%rowtype;
  rv public.org_reviewers%rowtype;
  changed text[] := '{}';
begin
  select * into rv from public.org_reviewers where org_id = new.org_id and user_id = new.reviewer_id;
  new.reviewer_name := rv.display_name;
  new.credential := rv.credential;
  new.created_at := now();

  select * into t from public.content_video_tags where video_id = new.video_id;
  if found then
    new.ai_snapshot := jsonb_build_object(
      'hook_type', t.hook_type, 'format', t.format, 'demo_style', t.demo_style, 'cta', t.cta,
      'creator_type', t.creator_type, 'tone', t.tone, 'claim_types', to_jsonb(t.claim_types),
      'mentions_price', t.mentions_price, 'has_discount', t.has_discount,
      'confidence', t.confidence, 'model', t.model, 'tag_version', t.tag_version);
  end if;

  if new.decision = 'approve' then
    if not found then
      raise exception 'There are no AI labels to approve for this video.' using errcode = 'check_violation';
    end if;
    new.hook_type := t.hook_type; new.format := t.format; new.demo_style := t.demo_style;
    new.cta := t.cta; new.creator_type := t.creator_type; new.tone := t.tone;
    new.claim_types := t.claim_types; new.mentions_price := t.mentions_price; new.has_discount := t.has_discount;
  elsif new.decision = 'unusable' then
    new.hook_type := null; new.format := null; new.demo_style := null; new.cta := null;
    new.creator_type := null; new.tone := null; new.claim_types := '{}';
    new.mentions_price := null; new.has_discount := null;
  end if;

  if new.decision = 'correct' then
    if t.video_id is null or new.hook_type is distinct from t.hook_type then changed := array_append(changed, 'hook_type'); end if;
    if t.video_id is null or new.format is distinct from t.format then changed := array_append(changed, 'format'); end if;
    if t.video_id is null or new.demo_style is distinct from t.demo_style then changed := array_append(changed, 'demo_style'); end if;
    if t.video_id is null or new.cta is distinct from t.cta then changed := array_append(changed, 'cta'); end if;
    if t.video_id is null or new.creator_type is distinct from t.creator_type then changed := array_append(changed, 'creator_type'); end if;
    if t.video_id is null or new.tone is distinct from t.tone then changed := array_append(changed, 'tone'); end if;
    if t.video_id is null or (select array_agg(x order by x) from unnest(new.claim_types) x)
                             is distinct from (select array_agg(x order by x) from unnest(t.claim_types) x)
      then changed := array_append(changed, 'claim_types'); end if;
    if t.video_id is null or new.mentions_price is distinct from t.mentions_price then changed := array_append(changed, 'mentions_price'); end if;
    if t.video_id is null or new.has_discount is distinct from t.has_discount then changed := array_append(changed, 'has_discount'); end if;
  end if;
  new.changed_fields := changed;
  return new;
end;
$$;
revoke all on function private.stamp_tag_review() from public, anon, authenticated;

create trigger content_tag_reviews_stamp before insert on public.content_tag_reviews
  for each row execute function private.stamp_tag_review();
create trigger content_tag_reviews_audit after insert on public.content_tag_reviews
  for each row execute function private.write_audit_event();

alter table public.content_tag_reviews enable row level security;

create policy "members read their brand reviews" on public.content_tag_reviews
  for select to authenticated using ((select private.is_member(org_id)));
create policy "reviewers add reviews for videos their brand found" on public.content_tag_reviews
  for insert to authenticated
  with check (
    (select private.is_reviewer(org_id))
    and reviewer_id = (select auth.uid())
    and (select private.org_has_video(org_id, video_id))
  );
create policy "kitchen reads its brand reviews" on public.content_tag_reviews
  for select to meravo_worker using (org_id = (select private.worker_org()));
-- No update or delete policies: reviews are never edited, only superseded.

revoke all on public.content_tag_reviews from anon, authenticated, meravo_worker;
grant select on public.content_tag_reviews to authenticated;
grant insert (org_id, video_id, rubric_version, decision, hook_type, format, demo_style, cta,
              creator_type, tone, claim_types, mentions_price, has_discount, note)
  on public.content_tag_reviews to authenticated;
grant select on public.content_tag_reviews to meravo_worker;

-- ---------------------------------------------------------------------------
-- Labels as this brand sees them: newest expert review if any, else the AI's.
-- SECURITY INVOKER: callers only see what RLS lets them see.
-- ---------------------------------------------------------------------------
create or replace function public.effective_tags(p_org uuid, p_collection uuid default null)
returns table (
  video_id        uuid,
  engagement_rate numeric,
  views           bigint,
  ai_confidence   numeric,
  hook_type       text,
  format          text,
  demo_style      text,
  cta             text,
  creator_type    text,
  tone            text,
  claim_types     text[],
  skin_concerns   text[],
  mentions_price  boolean,
  has_discount    boolean,
  review_decision text,
  reviewed_at     timestamptz
)
language sql stable security invoker set search_path = '' as $$
  with vids as (
    select distinct i.video_id
    from public.content_collection_items i
    where i.org_id = p_org and (p_collection is null or i.collection_id = p_collection)
  )
  select
    v.id, v.engagement_rate, v.views, t.confidence,
    case when r.id is null then t.hook_type else r.hook_type end,
    case when r.id is null then t.format else r.format end,
    case when r.id is null then t.demo_style else r.demo_style end,
    case when r.id is null then t.cta else r.cta end,
    case when r.id is null then t.creator_type else r.creator_type end,
    case when r.id is null then t.tone else r.tone end,
    case when r.id is null then coalesce(t.claim_types, '{}') else r.claim_types end,
    coalesce(t.skin_concerns, '{}'),
    case when r.id is null then t.mentions_price else r.mentions_price end,
    case when r.id is null then t.has_discount else r.has_discount end,
    r.decision, r.created_at
  from vids
  join public.content_videos v on v.id = vids.video_id
  left join public.content_video_tags t on t.video_id = v.id
  left join lateral (
    select * from public.content_tag_reviews x
    where x.org_id = p_org and x.video_id = v.id
    order by x.seq desc limit 1
  ) r on true
  where t.video_id is not null or r.id is not null;
$$;
revoke all on function public.effective_tags(uuid, uuid) from public, anon;
grant execute on function public.effective_tags(uuid, uuid) to authenticated;

-- "What works", now expert-aware. New name instead of replacing content_patterns() so no
-- function is dropped (the old one is no longer used by the app; remove it in a later cleanup).
create or replace function public.what_works(
  p_org uuid, p_dimension text, p_collection uuid default null, p_expert_only boolean default false
)
returns table (
  value            text,
  videos           integer,
  expert_checked   integer,
  median_er        numeric,
  median_views     numeric,
  lift_vs_library  numeric,
  best_video_id    uuid
)
language sql stable security invoker set search_path = '' as $$
  with pool as (
    select * from public.effective_tags(p_org, p_collection) e
    where e.engagement_rate is not null
      and e.review_decision is distinct from 'unusable'
      and (not p_expert_only or e.review_decision is not null)
  ),
  base as (select percentile_cont(0.5) within group (order by engagement_rate) as med from pool),
  exploded as (
    select p.video_id, p.engagement_rate, p.views, p.review_decision,
      case p_dimension
        when 'hook_type' then p.hook_type
        when 'format' then p.format
        when 'demo_style' then p.demo_style
        when 'cta' then p.cta
        when 'creator_type' then p.creator_type
        when 'tone' then p.tone
        when 'mentions_price' then p.mentions_price::text
        when 'has_discount' then p.has_discount::text
      end as value
    from pool p
    where p_dimension in ('hook_type', 'format', 'demo_style', 'cta', 'creator_type', 'tone', 'mentions_price', 'has_discount')
    union all
    select p.video_id, p.engagement_rate, p.views, p.review_decision,
      unnest(case p_dimension when 'claim_types' then p.claim_types when 'skin_concerns' then p.skin_concerns end)
    from pool p
    where p_dimension in ('claim_types', 'skin_concerns')
  )
  select
    e.value,
    count(*)::integer,
    count(*) filter (where e.review_decision is not null)::integer,
    round(percentile_cont(0.5) within group (order by e.engagement_rate)::numeric, 6),
    round(percentile_cont(0.5) within group (order by e.views)::numeric, 0),
    round((percentile_cont(0.5) within group (order by e.engagement_rate) / nullif((select med from base), 0) - 1)::numeric, 4),
    (array_agg(e.video_id order by e.engagement_rate desc))[1]
  from exploded e
  where e.value is not null
  group by e.value
  order by 4 desc nulls last;
$$;
revoke all on function public.what_works(uuid, text, uuid, boolean) from public, anon;
grant execute on function public.what_works(uuid, text, uuid, boolean) to authenticated;

-- Review queue: this brand's labelled videos, least-confident AI labels first.
create or replace function public.review_queue(p_org uuid, p_done boolean default false, p_limit integer default 50)
returns table (
  video_id        uuid,
  caption         text,
  author_handle   text,
  engagement_rate numeric,
  views           bigint,
  ai_confidence   numeric,
  hook_type       text,
  format          text,
  review_decision text,
  reviewed_at     timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select e.video_id, v.caption, v.author_handle, e.engagement_rate, e.views, e.ai_confidence,
         e.hook_type, e.format, e.review_decision, e.reviewed_at
  from public.effective_tags(p_org, null) e
  join public.content_videos v on v.id = e.video_id
  where (e.review_decision is not null) = p_done
  order by
    case when p_done then null else e.ai_confidence end asc nulls first,
    case when p_done then e.reviewed_at end desc,
    e.views desc nulls last
  limit least(greatest(p_limit, 1), 200);
$$;
revoke all on function public.review_queue(uuid, boolean, integer) from public, anon;
grant execute on function public.review_queue(uuid, boolean, integer) to authenticated;
