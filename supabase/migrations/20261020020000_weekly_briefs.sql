-- Step 20 (option A): weekly briefs grounded in what SOLD.
-- * TikTok Shop video performance exports arrive as commerce_uploads(kind = 'shop_videos').
-- * shop_videos: one row per video per upload (views, sales, orders). Sales data, so PARTITIONED BY
--   MONTH (rule 4) on the upload's snapshot date; the newest snapshot of each video wins.
-- * shop_video_labels: hook/format/demo labels per brand video (copied from the content library when
--   the same TikTok video is there, otherwise AI-labelled from the caption).
-- * sales_patterns() / top_sellers(): sales per 1,000 views by label, and the best-selling videos.
-- * Weekly briefs reuse the creative-ideas pipeline: hypothesis_runs.kind = 'weekly_brief',
--   creative_hypotheses.source = 'weekly_brief' with the extra brief fields in `brief`.

alter table public.commerce_uploads drop constraint commerce_uploads_kind_check;
alter table public.commerce_uploads add constraint commerce_uploads_kind_check check (kind in ('shop_orders', 'ad_spend', 'shop_videos'));

create table public.shop_videos (
  org_id         uuid not null,
  upload_id      uuid not null,
  snapshot_date  date not null default current_date,
  video_ref      text not null check (video_ref ~ '^(\d{15,22}|x[0-9a-f]{1,8})$'),
  tiktok_id      text check (tiktok_id is null or tiktok_id ~ '^\d{15,22}$'),
  creator        text check (creator is null or char_length(creator) <= 100),
  posted_on      date,
  caption        text check (caption is null or char_length(caption) <= 1000),
  product_name   text check (product_name is null or char_length(product_name) <= 300),
  product_id     uuid,
  views          bigint not null check (views >= 0),
  gmv_usd        numeric(14, 2) not null check (gmv_usd >= 0),
  orders         integer check (orders >= 0),
  created_at     timestamptz not null default now(),
  primary key (upload_id, video_ref, snapshot_date),
  foreign key (upload_id, org_id) references public.commerce_uploads (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete set null (product_id)
) partition by range (snapshot_date);
create index shop_videos_org_ref_idx on public.shop_videos (org_id, video_ref);

do $parts$
declare
  m date := date '2026-10-01'; nm text;
begin
  while m < date '2028-01-01' loop
    nm := format('shop_videos_%s', to_char(m, 'YYYY_MM'));
    execute format('create table public.%I partition of public.shop_videos for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
    execute format('alter table public.%I enable row level security', nm);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', nm);
    m := (m + interval '1 month')::date;
  end loop;
  create table public.shop_videos_default partition of public.shop_videos default;
  alter table public.shop_videos_default enable row level security;
  revoke all on public.shop_videos_default from anon, authenticated, meravo_worker;
end
$parts$;

create table public.shop_video_labels (
  org_id        uuid not null references public.organizations (id) on delete cascade,
  video_ref     text not null,
  hook_type     text,
  hook_text     text check (hook_text is null or char_length(hook_text) <= 300),
  format        text,
  demo_style    text,
  cta           text,
  creator_type  text,
  tone          text,
  claim_types   text[] not null default '{}',
  confidence    numeric(3, 2) check (confidence is null or confidence between 0 and 1),
  source        text not null check (source in ('ai', 'library')),
  model         text,
  labelled_at   timestamptz not null default now(),
  primary key (org_id, video_ref)
);

alter table public.shop_videos enable row level security;
alter table public.shop_video_labels enable row level security;

create policy "members read shop videos" on public.shop_videos
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand shop videos" on public.shop_videos
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand shop videos" on public.shop_videos
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read shop video labels" on public.shop_video_labels
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand shop video labels" on public.shop_video_labels
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand shop video labels" on public.shop_video_labels
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
create policy "kitchen updates its brand shop video labels" on public.shop_video_labels
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

revoke all on public.shop_videos, public.shop_video_labels from anon, authenticated, meravo_worker;
grant select on public.shop_videos, public.shop_video_labels to authenticated;
grant select, insert on public.shop_videos to meravo_worker;
grant select, insert, update on public.shop_video_labels to meravo_worker;

-- ---------------------------------------------------------------------------
-- Latest snapshot of each video, with its labels (SECURITY INVOKER: callers see only their brand).
-- ---------------------------------------------------------------------------
create or replace function public.shop_videos_latest(p_org uuid, p_product uuid default null)
returns table (
  video_ref text, tiktok_id text, creator text, posted_on date, caption text, product_id uuid, product_name text,
  views bigint, gmv_usd numeric, orders integer, hook_type text, format text, demo_style text, cta text,
  creator_type text, tone text, claim_types text[], labelled boolean
)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (v.video_ref) v.*
    from public.shop_videos v
    join public.commerce_uploads u on u.id = v.upload_id
    where v.org_id = p_org
    order by v.video_ref, u.created_at desc
  )
  select l.video_ref, l.tiktok_id, l.creator, l.posted_on, l.caption, l.product_id, l.product_name, l.views, l.gmv_usd, l.orders,
         t.hook_type, t.format, t.demo_style, t.cta, t.creator_type, t.tone, coalesce(t.claim_types, '{}'), t.video_ref is not null
  from latest l
  left join public.shop_video_labels t on t.org_id = l.org_id and t.video_ref = l.video_ref
  where p_product is null or l.product_id = p_product;
$$;

create or replace function public.sales_patterns(p_org uuid, p_dimension text, p_product uuid default null)
returns table (value text, videos integer, views bigint, gmv numeric, gmv_per_1k numeric, lift numeric)
language sql stable security invoker set search_path = '' as $$
  with pool as (
    select * from public.shop_videos_latest(p_org, p_product) s where s.views > 0 and s.labelled
  ),
  base as (select sum(gmv_usd) / nullif(sum(views), 0) * 1000 as per1k from pool),
  exploded as (
    select p.views, p.gmv_usd,
      case p_dimension
        when 'hook_type' then p.hook_type when 'format' then p.format when 'demo_style' then p.demo_style
        when 'cta' then p.cta when 'creator_type' then p.creator_type when 'tone' then p.tone
      end as value
    from pool p
    where p_dimension in ('hook_type', 'format', 'demo_style', 'cta', 'creator_type', 'tone')
    union all
    select p.views, p.gmv_usd, unnest(p.claim_types) from pool p where p_dimension = 'claim_types'
  )
  select e.value, count(*)::integer, sum(e.views)::bigint, round(sum(e.gmv_usd), 2),
         round(sum(e.gmv_usd) / nullif(sum(e.views), 0) * 1000, 2),
         round((sum(e.gmv_usd) / nullif(sum(e.views), 0) * 1000) / nullif((select per1k from base), 0) - 1, 4)
  from exploded e
  where e.value is not null
  group by e.value
  order by 5 desc nulls last;
$$;

create or replace function public.top_sellers(p_org uuid, p_product uuid default null, p_limit integer default 10)
returns table (video_ref text, tiktok_id text, creator text, caption text, product_name text, views bigint, gmv_usd numeric, gmv_per_1k numeric, hook_type text, format text, demo_style text)
language sql stable security invoker set search_path = '' as $$
  select s.video_ref, s.tiktok_id, s.creator, s.caption, s.product_name, s.views, s.gmv_usd,
         round(s.gmv_usd / nullif(s.views, 0) * 1000, 2), s.hook_type, s.format, s.demo_style
  from public.shop_videos_latest(p_org, p_product) s
  where s.gmv_usd > 0
  order by s.gmv_usd desc, s.views desc
  limit least(greatest(p_limit, 1), 50);
$$;

revoke all on function public.shop_videos_latest(uuid, uuid), public.sales_patterns(uuid, text, uuid), public.top_sellers(uuid, uuid, integer) from public, anon;
grant execute on function public.shop_videos_latest(uuid, uuid), public.sales_patterns(uuid, text, uuid), public.top_sellers(uuid, uuid, integer) to authenticated, meravo_worker;

-- ---------------------------------------------------------------------------
-- Weekly briefs ride on the creative-ideas pipeline.
-- ---------------------------------------------------------------------------
alter table public.hypothesis_runs add column kind text not null default 'ideas' check (kind in ('ideas', 'weekly_brief'));
alter table public.hypothesis_runs add column week_of date;
grant insert (kind, week_of) on public.hypothesis_runs to authenticated;

alter table public.creative_hypotheses add column source text not null default 'ideas' check (source in ('ideas', 'weekly_brief'));
alter table public.creative_hypotheses add column brief jsonb;
