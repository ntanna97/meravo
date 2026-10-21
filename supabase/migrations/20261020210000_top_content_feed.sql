-- Step 40: "Top content" feed. Each week (when the brand switches it on) the kitchen collects:
--   * Your category: the most-liked recent public videos for the brand's category hashtags (Apify, as Step 10);
--   * All of TikTok: the most-liked recent videos under TikTok Creative Center's trending hashtags this week,
--     plus broad shopping hashtags;
--   * Top ads: TikTok Creative Center's top ads, for the brand's category keyword and across all industries.
-- DELIBERATE EXCEPTIONS (Neil, 2026-10-20): Creative Center data via Apify, and ad videos are kept privately
-- (shared across brands, deleted after 14 days) so they can be watched and broken down.

-- ---------------------------------------------------------------------------
-- Collections gain a purpose ('manual' = typed by a person) and a Top ads type.
-- ---------------------------------------------------------------------------
alter table public.content_collections add column purpose text not null default 'manual'
  check (purpose in ('manual', 'feed_category', 'feed_trending', 'feed_ads_category', 'feed_ads_all'));
alter table public.content_collections drop constraint content_collections_query_type_check;
alter table public.content_collections add constraint content_collections_query_type_check
  check (query_type in ('hashtag', 'keyword', 'profile', 'top_ads'));
alter table public.content_collections add constraint content_collections_feed_shape check (
  (purpose = 'manual' and query_type <> 'top_ads')
  or (purpose in ('feed_category', 'feed_trending') and query_type = 'hashtag')
  or (purpose in ('feed_ads_category', 'feed_ads_all') and query_type = 'top_ads'));
create index content_collections_feed_idx on public.content_collections (org_id, purpose, created_at desc) where purpose <> 'manual';

-- The kitchen starts the weekly feed collections for its own brand (people still start only manual ones:
-- they have no grant on "purpose", so it defaults to 'manual').
create policy "kitchen starts its brand feed collections" on public.content_collections
  for insert to meravo_worker
  with check (org_id = (select private.worker_org()) and purpose <> 'manual' and created_by is null);
grant insert (org_id, name, query_type, terms, per_term, sort, date_range, depth, purpose, created_by)
  on public.content_collections to meravo_worker;

-- ---------------------------------------------------------------------------
-- Shared ad library: one row per Creative Center ad (public, no brand data; like content_videos).
-- ---------------------------------------------------------------------------
create table public.top_ads (
  id                uuid primary key default gen_random_uuid(),
  external_id       text not null unique check (external_id ~ '^[0-9]{5,25}$'),
  source            text not null default 'apify_creative_center' check (source = 'apify_creative_center'),
  brand_name        text check (brand_name is null or char_length(brand_name) <= 200),
  title             text check (title is null or char_length(title) <= 1000),
  industry_key      text check (industry_key is null or char_length(industry_key) <= 60),
  objective         text check (objective is null or char_length(objective) <= 60),
  likes             bigint,
  comments          bigint,
  shares            bigint,
  ctr_score         numeric(6, 4) check (ctr_score is null or ctr_score between 0 and 1),
  cost_tier         smallint check (cost_tier is null or cost_tier between 0 and 5),
  duration_s        numeric(8, 2),
  landing_page      text check (landing_page is null or char_length(landing_page) <= 1000),
  keywords          text[] not null default '{}' check (cardinality(keywords) <= 50),
  country_codes     text[] not null default '{}' check (cardinality(country_codes) <= 100),
  details_url       text check (details_url is null or details_url ~ '^https://ads\.tiktok\.com/'),
  video_path        text check (video_path is null or video_path ~ '^[0-9a-f\-]{36}\.mp4$'),
  cover_path        text check (cover_path is null or cover_path ~ '^[0-9a-f\-]{36}\.jpg$'),
  kept_until        timestamptz,
  raw               jsonb not null default '{}'::jsonb,
  first_seen_at     timestamptz not null default now(),
  last_refreshed_at timestamptz not null default now()
);

-- Which ads each brand's Top ads collection found (private to the brand).
create table public.top_ad_items (
  org_id         uuid not null,
  collection_id  uuid not null,
  ad_id          uuid not null references public.top_ads (id) on delete cascade,
  rank           integer not null check (rank > 0),
  created_at     timestamptz not null default now(),
  primary key (collection_id, ad_id),
  foreign key (collection_id, org_id) references public.content_collections (id, org_id) on delete cascade
);
create index top_ad_items_org_ad_idx on public.top_ad_items (org_id, ad_id);

create or replace function private.can_see_ad(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.top_ad_items i
    join public.memberships m on m.org_id = i.org_id
    where i.ad_id = target and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.can_see_ad(uuid) from public, anon;
grant execute on function private.can_see_ad(uuid) to authenticated;

alter table public.top_ads enable row level security;
alter table public.top_ad_items enable row level security;
create policy "members see ads their collections found" on public.top_ads
  for select to authenticated using ((select private.can_see_ad(id)));
create policy "kitchen reads ad library" on public.top_ads for select to meravo_worker using (true);
create policy "kitchen adds to ad library" on public.top_ads for insert to meravo_worker with check (true);
create policy "kitchen refreshes ad library" on public.top_ads for update to meravo_worker using (true) with check (true);
create policy "members read ad items" on public.top_ad_items
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand ad items" on public.top_ad_items
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen links its brand ad items" on public.top_ad_items
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

revoke all on public.top_ads, public.top_ad_items from anon, authenticated, meravo_worker;
grant select (id, external_id, source, brand_name, title, industry_key, objective, likes, comments, shares, ctr_score,
              cost_tier, duration_s, landing_page, keywords, country_codes, details_url, video_path, cover_path,
              kept_until, first_seen_at, last_refreshed_at) on public.top_ads to authenticated;
grant select, insert, update on public.top_ads to meravo_worker;
grant select on public.top_ad_items to authenticated;
grant select, insert on public.top_ad_items to meravo_worker;

-- ---------------------------------------------------------------------------
-- Feed settings: one row per brand. Owners switch the weekly refresh on and pick the terms.
-- ---------------------------------------------------------------------------
create table public.discover_settings (
  org_id          uuid primary key references public.organizations (id) on delete cascade,
  enabled         boolean not null default false,
  category_tags   text[] not null default '{}' check (cardinality(category_tags) <= 5),
  ad_keyword      text check (ad_keyword is null or ad_keyword ~ '^[A-Za-z0-9 &''\-]{2,40}$'),
  region          text not null default 'US' check (region ~ '^[A-Z]{2}$'),
  last_refresh_at timestamptz,
  updated_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);

create or replace function private.check_discover_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if (select auth.uid()) is not null then
    if not private.is_owner(new.org_id) then
      raise exception 'Only a brand owner can change the top content settings.' using errcode = 'insufficient_privilege';
    end if;
    if tg_op = 'UPDATE' then new.last_refresh_at := old.last_refresh_at; else new.last_refresh_at := null; end if;
    new.updated_by := (select auth.uid());
  end if;
  foreach t in array new.category_tags loop
    if t !~ '^[a-z0-9_]{2,50}$' then
      raise exception 'Hashtags can only use letters, numbers and underscores.' using errcode = 'check_violation';
    end if;
  end loop;
  if new.enabled and exists (select 1 from public.organizations o where o.id = new.org_id and o.is_demo) then
    raise exception 'This is the demo brand, so AI, data collection and imports are switched off.' using errcode = 'P0D01';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_discover_settings() from public, anon, authenticated;
create trigger discover_settings_check before insert or update on public.discover_settings
  for each row execute function private.check_discover_settings();
create trigger discover_settings_audit after insert or update on public.discover_settings
  for each row execute function private.write_audit_event();

alter table public.discover_settings enable row level security;
create policy "members read top content settings" on public.discover_settings
  for select to authenticated using ((select private.is_member(org_id)));
create policy "owners create top content settings" on public.discover_settings
  for insert to authenticated with check ((select private.is_owner(org_id)));
create policy "owners change top content settings" on public.discover_settings
  for update to authenticated using ((select private.is_owner(org_id))) with check ((select private.is_owner(org_id)));
create policy "kitchen reads its brand settings" on public.discover_settings
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen stamps its brand refresh" on public.discover_settings
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
revoke all on public.discover_settings from anon, authenticated, meravo_worker;
grant select on public.discover_settings to authenticated, meravo_worker;
grant insert (org_id, enabled, category_tags, ad_keyword, region) on public.discover_settings to authenticated;
grant update (enabled, category_tags, ad_keyword, region) on public.discover_settings to authenticated;
grant update (last_refresh_at) on public.discover_settings to meravo_worker;

-- Weekly schedule: which brands have the feed switched on (kitchen only, no brand declared yet).
create or replace function public.discover_brands()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.org_id from public.discover_settings s
  join public.organizations o on o.id = s.org_id
  where s.enabled and not o.is_demo;
$$;
revoke all on function public.discover_brands() from public, anon, authenticated;
grant execute on function public.discover_brands() to meravo_worker;

-- ---------------------------------------------------------------------------
-- Private storage for kept ad videos + covers: top-ad-videos/<ad id>.mp4|.jpg (shared across brands,
-- deleted after 14 days). People read them through signed links if their brand found that ad.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('top-ad-videos', 'top-ad-videos', false, 31457280, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;

create policy "members read ads their brand found" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'top-ad-videos'
    and name ~ '^[0-9a-f\-]{36}\.(mp4|jpg)$'
    and (select private.can_see_ad(substring(name from 1 for 36)::uuid))
  );
