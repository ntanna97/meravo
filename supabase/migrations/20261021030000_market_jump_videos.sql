-- Step 45: match each skincare sales jump to the videos posted just before it, and give each video an
-- estimated "units moved". Same shared market dataset as Step 44 (no brand data, no org_id): approved
-- accounts read, only the kitchen writes. Videos themselves go into the shared content_videos library.

-- Which videos are tied to which tracked product, and how sure we are.
create table public.market_product_videos (
  product_id    uuid not null references public.market_products (id) on delete cascade,
  video_id      uuid not null references public.content_videos (id) on delete cascade,
  link_type     text not null check (link_type in ('anchor', 'search')),
  matched_query text check (matched_query is null or char_length(matched_query) <= 100),
  found_at      timestamptz not null default now(),
  primary key (product_id, video_id)
);
create index market_product_videos_video_idx on public.market_product_videos (video_id);

-- Each jump is searched for videos once (so the same jump never costs twice).
create table public.market_jump_searches (
  product_id   uuid not null references public.market_products (id) on delete cascade,
  jump_date    date not null,
  searched_at  timestamptz not null default now(),
  videos_found integer not null default 0,
  primary key (product_id, jump_date)
);

-- The estimate: how many of a jump's extra units each video probably moved.
create table public.market_video_credits (
  product_id   uuid not null references public.market_products (id) on delete cascade,
  video_id     uuid not null references public.content_videos (id) on delete cascade,
  jump_date    date not null,
  extra_units  numeric(12, 1) not null check (extra_units >= 0),
  share        numeric(5, 4) not null check (share between 0 and 1),
  est_units    numeric(12, 1) not null check (est_units >= 0),
  confidence   text not null check (confidence in ('high', 'medium', 'low')),
  candidates   integer not null check (candidates >= 1),
  method       integer not null default 1,
  updated_at   timestamptz not null default now(),
  primary key (product_id, video_id, jump_date)
);
create index market_video_credits_video_idx on public.market_video_credits (video_id);
create index market_video_credits_date_idx on public.market_video_credits (jump_date desc);

-- Matching runs (platform costs, like market_runs).
create table public.market_match_runs (
  id            uuid primary key default gen_random_uuid(),
  status        text not null default 'running' check (status in ('running', 'completed', 'failed', 'skipped')),
  jumps_searched integer not null default 0,
  videos_linked integer not null default 0,
  credits       integer not null default 0,
  cost_usd      numeric(10, 4) not null default 0,
  error         text check (error is null or char_length(error) <= 500),
  apify_run_id  text,
  run_id        text,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);

alter table public.market_product_videos enable row level security;
alter table public.market_jump_searches enable row level security;
alter table public.market_video_credits enable row level security;
alter table public.market_match_runs enable row level security;

do $p$
declare t text;
begin
  foreach t in array array['market_product_videos', 'market_jump_searches', 'market_video_credits', 'market_match_runs'] loop
    execute format('create policy "approved accounts read %1$s" on public.%1$I for select to authenticated using ((select private.is_approved()) or (select public.is_platform_admin()))', t);
    execute format('create policy "kitchen reads %1$s" on public.%1$I for select to meravo_worker using (true)', t);
    execute format('create policy "kitchen adds %1$s" on public.%1$I for insert to meravo_worker with check (true)', t);
    execute format('create policy "kitchen updates %1$s" on public.%1$I for update to meravo_worker using (true) with check (true)', t);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update on public.%I to meravo_worker', t);
  end loop;
end
$p$;

-- Approved accounts may also see the public videos the market tracker linked to products (and their labels).
create or replace function private.can_see_video(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_collection_items i
    join public.memberships m on m.org_id = i.org_id
    where i.video_id = target and m.user_id = (select auth.uid())
  ) or (
    exists (select 1 from public.market_product_videos v where v.video_id = target)
    and (private.is_approved() or public.is_platform_admin())
  );
$$;
