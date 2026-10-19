-- Step 11: AI labels for library videos + "What works" pattern stats (PRD F2).
-- Labels are derived from PUBLIC content, so (like content_videos) they're stored once per
-- video in the shared library; brands only see labels for videos their own collections found.
-- Tag values are plain text checked in code (lib/content/tags.ts) so the taxonomy can evolve
-- without migrations; tag_version records which taxonomy produced them.

create table public.content_video_tags (
  video_id          uuid primary key references public.content_videos (id) on delete cascade,
  hook_type         text,
  hook_text         text check (hook_text is null or char_length(hook_text) <= 300),
  format            text,
  demo_style        text,
  claims            text[] not null default '{}',
  claim_types       text[] not null default '{}',
  cta               text,
  cta_text          text check (cta_text is null or char_length(cta_text) <= 300),
  creator_type      text,
  tone              text,
  product_category  text,
  skin_concerns     text[] not null default '{}',
  audience          text check (audience is null or char_length(audience) <= 300),
  mentions_price    boolean,
  has_discount      boolean,
  confidence        numeric(3, 2) check (confidence is null or confidence between 0 and 1),
  evidence          text check (evidence is null or char_length(evidence) <= 600),
  basis             text not null default 'text' check (basis in ('text', 'video')),
  tagger            text not null default 'ai' check (tagger in ('ai')),
  model             text,
  tag_version       integer not null default 1,
  tagged_at         timestamptz not null default now()
);
create index content_video_tags_hook_idx on public.content_video_tags (hook_type);
create index content_video_tags_format_idx on public.content_video_tags (format);

-- Which collection asked for which tagging run (private per brand; for status + cost).
create table public.content_tag_runs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  collection_id  uuid not null,
  status         text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  to_tag         integer not null default 0,
  tagged         integer not null default 0,
  cost_usd       numeric(12, 6),
  error          text,
  run_id         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  completed_at   timestamptz,
  foreign key (collection_id, org_id) references public.content_collections (id, org_id) on delete cascade
);
create index content_tag_runs_collection_idx on public.content_tag_runs (collection_id, created_at desc);
create trigger content_tag_runs_touch before update on public.content_tag_runs
  for each row execute function private.touch_updated_at();

alter table public.content_video_tags enable row level security;
alter table public.content_tag_runs enable row level security;

create policy "members see tags for videos they found" on public.content_video_tags
  for select to authenticated using ((select private.can_see_video(video_id)));
create policy "kitchen reads tags" on public.content_video_tags
  for select to meravo_worker using (true);
create policy "kitchen writes tags" on public.content_video_tags
  for insert to meravo_worker with check (true);
create policy "kitchen updates tags" on public.content_video_tags
  for update to meravo_worker using (true) with check (true);

create policy "members read tag runs" on public.content_tag_runs
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request tag runs" on public.content_tag_runs
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand tag runs" on public.content_tag_runs
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen creates its brand tag runs" on public.content_tag_runs
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
create policy "kitchen updates its brand tag runs" on public.content_tag_runs
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

revoke all on public.content_video_tags, public.content_tag_runs from anon, authenticated, meravo_worker;
grant select on public.content_video_tags to authenticated;
grant select, insert, update on public.content_video_tags to meravo_worker;
grant select on public.content_tag_runs to authenticated;
grant insert (org_id, collection_id) on public.content_tag_runs to authenticated;
grant select, insert on public.content_tag_runs to meravo_worker;
grant update (status, to_tag, tagged, cost_usd, error, run_id, completed_at) on public.content_tag_runs to meravo_worker;

-- ---------------------------------------------------------------------------
-- "What works": for one brand, how each label value performs vs the brand's library.
-- SECURITY INVOKER, so the caller's RLS applies: you only ever aggregate videos you can see.
-- ---------------------------------------------------------------------------
create or replace function public.content_patterns(p_org uuid, p_dimension text, p_collection uuid default null)
returns table (
  value               text,
  videos              integer,
  median_er           numeric,
  median_views        numeric,
  lift_vs_library     numeric,
  best_video_id       uuid
)
language sql
stable
security invoker
set search_path = ''
as $$
  with pool as (
    select distinct v.id, v.engagement_rate, v.views, t.*
    from public.content_collection_items i
    join public.content_videos v on v.id = i.video_id
    join public.content_video_tags t on t.video_id = v.id
    where i.org_id = p_org
      and (p_collection is null or i.collection_id = p_collection)
      and v.engagement_rate is not null
  ),
  base as (select percentile_cont(0.5) within group (order by engagement_rate) as med from pool),
  exploded as (
    select p.id, p.engagement_rate, p.views,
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
    select p.id, p.engagement_rate, p.views, unnest(
      case p_dimension when 'claim_types' then p.claim_types when 'skin_concerns' then p.skin_concerns end
    )
    from pool p
    where p_dimension in ('claim_types', 'skin_concerns')
  )
  select
    e.value,
    count(*)::integer as videos,
    round(percentile_cont(0.5) within group (order by e.engagement_rate)::numeric, 6) as median_er,
    round(percentile_cont(0.5) within group (order by e.views)::numeric, 0) as median_views,
    round((percentile_cont(0.5) within group (order by e.engagement_rate) / nullif((select med from base), 0) - 1)::numeric, 4) as lift_vs_library,
    (array_agg(e.id order by e.engagement_rate desc))[1] as best_video_id
  from exploded e
  where e.value is not null
  group by e.value
  order by median_er desc nulls last;
$$;
revoke all on function public.content_patterns(uuid, text, uuid) from public, anon;
grant execute on function public.content_patterns(uuid, text, uuid) to authenticated;
