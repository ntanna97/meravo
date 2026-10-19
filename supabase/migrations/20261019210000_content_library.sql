-- Step 10: content library (PRD F2 inputs) fed by Apify's public TikTok scraper.
-- DELIBERATE EXCEPTION (Neil, 2026-10-19): the PRD lists automated TikTok scraping as a
-- non-goal; Neil chose to collect public data via Apify with these guardrails:
--   * public metadata + subtitles/comments text only, never video files;
--   * every row labelled source = 'apify_public' so it never mixes with authorized data;
--   * commenter identities dropped; per-brand monthly spend cap; costs in cost_ledger.
--
-- Shape: ONE shared video library (no org_id, deduplicated across brands), but each brand
-- only SEES videos its own collections found. Which searches a brand ran stays private,
-- so a brand can't discover what its competitors are researching.

-- Allow Apify receipts in the cost ledger.
alter table public.cost_ledger drop constraint cost_ledger_provider_check;
alter table public.cost_ledger add constraint cost_ledger_provider_check
  check (provider in ('anthropic', 'google', 'apify'));

-- ---------------------------------------------------------------------------
-- Shared library: one row per public video.
-- ---------------------------------------------------------------------------
create table public.content_videos (
  id                  uuid primary key default gen_random_uuid(),
  platform            text not null default 'tiktok' check (platform in ('tiktok')),
  external_id         text not null,
  source              text not null default 'apify_public' check (source in ('apify_public')),
  url                 text not null,
  caption             text,
  language            text,
  posted_at           timestamptz,
  duration_s          numeric(8, 2),
  is_ad               boolean,
  is_sponsored        boolean,
  is_slideshow        boolean,
  has_shop_product    boolean,
  location            text,
  hashtags            text[] not null default '{}',
  mentions            text[] not null default '{}',
  effects             text[] not null default '{}',
  author_handle       text,
  author_name         text,
  author_verified     boolean,
  author_followers    bigint,
  author_total_likes  bigint,
  author_video_count  integer,
  author_is_seller    boolean,
  author_bio          text,
  music_name          text,
  music_author        text,
  music_original      boolean,
  views               bigint,
  likes               bigint,
  comments            bigint,
  shares              bigint,
  saves               bigint,
  engagement_rate     numeric(10, 6) generated always as (
    case when coalesce(views, 0) > 0
         then (coalesce(likes, 0) + coalesce(comments, 0) + coalesce(shares, 0) + coalesce(saves, 0))::numeric / views
    end
  ) stored,
  transcript          text,
  transcript_source   text check (transcript_source in ('subtitles', 'ai_transcription')),
  top_comments        jsonb not null default '[]'::jsonb, -- [{ text, likes }] (no commenter identity)
  cover_url           text,
  raw                 jsonb not null default '{}'::jsonb,  -- everything Apify returned, for later refinement
  first_seen_at       timestamptz not null default now(),
  last_refreshed_at   timestamptz not null default now(),
  unique (platform, external_id)
);
create index content_videos_er_idx on public.content_videos (engagement_rate desc nulls last);
create index content_videos_hashtags_idx on public.content_videos using gin (hashtags);

-- ---------------------------------------------------------------------------
-- A brand's collection requests (private to the brand).
-- ---------------------------------------------------------------------------
create table public.content_collections (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  name                text not null check (char_length(name) between 1 and 120),
  query_type          text not null check (query_type in ('hashtag', 'keyword')),
  terms               text[] not null check (cardinality(terms) between 1 and 10),
  per_term            integer not null check (per_term between 10 and 200),
  sort                text not null default 'relevant' check (sort in ('relevant', 'most_liked', 'latest')),
  date_range          text not null default 'all' check (date_range in ('all', 'week', 'month', '3_months', '6_months')),
  depth               text not null default 'standard' check (depth in ('standard', 'deep')),
  status              text not null default 'pending'
                      check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  found_count         integer not null default 0,
  new_count           integer not null default 0,
  cost_usd            numeric(12, 6),
  error               text,
  apify_run_id        text,
  run_id              text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  completed_at        timestamptz,
  unique (id, org_id)
);
create index content_collections_org_idx on public.content_collections (org_id, created_at desc);
create trigger content_collections_touch before update on public.content_collections
  for each row execute function private.touch_updated_at();

-- Which videos each collection found (private to the brand).
create table public.content_collection_items (
  org_id         uuid not null,
  collection_id  uuid not null,
  video_id       uuid not null references public.content_videos (id) on delete cascade,
  matched_term   text,
  rank           integer,
  created_at     timestamptz not null default now(),
  primary key (collection_id, video_id),
  foreign key (collection_id, org_id) references public.content_collections (id, org_id) on delete cascade
);
create index content_collection_items_org_video_idx on public.content_collection_items (org_id, video_id);

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.content_videos enable row level security;
alter table public.content_collections enable row level security;
alter table public.content_collection_items enable row level security;

-- Helper: can the signed-in person see this video? Only via their own brands' collections.
create or replace function private.can_see_video(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_collection_items i
    join public.memberships m on m.org_id = i.org_id
    where i.video_id = target and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.can_see_video(uuid) from public, anon;
grant execute on function private.can_see_video(uuid) to authenticated;

create policy "members see videos their collections found" on public.content_videos
  for select to authenticated using ((select private.can_see_video(id)));

-- Kitchen maintains the shared library (exception to per-brand keying: rows hold no brand data).
create policy "kitchen reads library" on public.content_videos
  for select to meravo_worker using (true);
create policy "kitchen adds to library" on public.content_videos
  for insert to meravo_worker with check (true);
create policy "kitchen refreshes library" on public.content_videos
  for update to meravo_worker using (true) with check (true);

create policy "members read collections" on public.content_collections
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request collections" on public.content_collections
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand collections" on public.content_collections
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand collection results" on public.content_collections
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

create policy "members read collection items" on public.content_collection_items
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand items" on public.content_collection_items
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen links its brand items" on public.content_collection_items
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

revoke all on public.content_videos, public.content_collections, public.content_collection_items
  from anon, authenticated, meravo_worker;

grant select on public.content_videos to authenticated;
grant select, insert, update on public.content_videos to meravo_worker;

grant select on public.content_collections to authenticated;
grant insert (org_id, name, query_type, terms, per_term, sort, date_range, depth)
  on public.content_collections to authenticated;
grant select on public.content_collections to meravo_worker;
grant update (status, found_count, new_count, cost_usd, error, apify_run_id, run_id, completed_at)
  on public.content_collections to meravo_worker;

grant select on public.content_collection_items to authenticated;
grant select, insert on public.content_collection_items to meravo_worker;
