-- Step 44: public skincare sales tracker. Every day (once switched on) the kitchen snapshots TikTok Shop's
-- public "sold" count for the top skincare products, so Meravo can see when sales jump. Later steps link
-- the jumps to the videos that likely caused them.
-- DELIBERATE EXCEPTION (Neil, 2026-10-21): more public TikTok Shop data via Apify (product pages only; no
-- shopper data). Like content_videos, this is a SHARED market dataset with no org_id: no brand's own data is
-- in it. Approved accounts can read it; only the kitchen writes it; its costs live in market_runs.

create table public.market_products (
  id                 uuid primary key default gen_random_uuid(),
  segment            text not null default 'skincare' check (segment in ('skincare')),
  external_id        text not null unique check (external_id ~ '^[0-9]{5,25}$'),
  source             text not null default 'apify_public' check (source = 'apify_public'),
  title              text not null check (char_length(title) between 1 and 500),
  brand              text check (brand is null or char_length(brand) <= 200),
  shop_name          text check (shop_name is null or char_length(shop_name) <= 200),
  shop_external_id   text check (shop_external_id is null or shop_external_id ~ '^[0-9]{5,25}$'),
  categories         text[] not null default '{}' check (cardinality(categories) <= 10),
  url                text check (url is null or url ~ '^https://(shop|www)\.tiktok\.com/'),
  found_by           text check (found_by is null or char_length(found_by) <= 100),
  latest_sold_count  bigint,
  latest_price       numeric(12, 2),
  currency           text check (currency is null or currency ~ '^[A-Z]{3}$'),
  rating             numeric(3, 2),
  review_count       bigint,
  first_seen_at      timestamptz not null default now(),
  last_seen_at       timestamptz not null default now()
);
create index market_products_segment_idx on public.market_products (segment, last_seen_at desc);

-- One row per product per day (partitioned by month, like other sales tables).
create table public.market_snapshots (
  product_id     uuid not null references public.market_products (id) on delete cascade,
  snapshot_date  date not null,
  sold_count     bigint not null check (sold_count >= 0),
  price          numeric(12, 2),
  rating         numeric(3, 2),
  review_count   bigint,
  taken_at       timestamptz not null default now(),
  primary key (product_id, snapshot_date)
) partition by range (snapshot_date);
create index market_snapshots_date_idx on public.market_snapshots (snapshot_date);

do $parts$
declare m date; nm text;
begin
  m := date '2026-10-01';
  while m < date '2028-01-01' loop
    nm := format('market_snapshots_%s', to_char(m, 'YYYY_MM'));
    execute format('create table public.%I partition of public.market_snapshots for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
    execute format('alter table public.%I enable row level security', nm);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', nm);
    m := (m + interval '1 month')::date;
  end loop;
  execute 'create table public.market_snapshots_default partition of public.market_snapshots default';
  execute 'alter table public.market_snapshots_default enable row level security';
  execute 'revoke all on public.market_snapshots_default from anon, authenticated, meravo_worker';
end
$parts$;

-- Each daily run (status + what it cost: platform money, not any brand's).
create table public.market_runs (
  id              uuid primary key default gen_random_uuid(),
  segment         text not null default 'skincare' check (segment in ('skincare')),
  snapshot_date   date not null,
  status          text not null default 'running' check (status in ('running', 'completed', 'failed', 'skipped')),
  products_found  integer not null default 0,
  new_products    integer not null default 0,
  cost_usd        numeric(10, 4) not null default 0,
  error           text check (error is null or char_length(error) <= 500),
  apify_run_id    text,
  run_id          text,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz
);
create unique index market_runs_one_per_day on public.market_runs (segment, snapshot_date) where status in ('running', 'completed');

-- ---------------------------------------------------------------------------
-- Locks: approved accounts (and platform admins) read; only the kitchen writes.
-- ---------------------------------------------------------------------------
alter table public.market_products enable row level security;
alter table public.market_snapshots enable row level security;
alter table public.market_runs enable row level security;

create policy "approved accounts read market products" on public.market_products for select to authenticated
  using ((select private.is_approved()) or (select public.is_platform_admin()));
create policy "approved accounts read market snapshots" on public.market_snapshots for select to authenticated
  using ((select private.is_approved()) or (select public.is_platform_admin()));
create policy "approved accounts read market runs" on public.market_runs for select to authenticated
  using ((select private.is_approved()) or (select public.is_platform_admin()));

create policy "kitchen reads market products" on public.market_products for select to meravo_worker using (true);
create policy "kitchen adds market products" on public.market_products for insert to meravo_worker with check (true);
create policy "kitchen refreshes market products" on public.market_products for update to meravo_worker using (true) with check (true);
create policy "kitchen reads market snapshots" on public.market_snapshots for select to meravo_worker using (true);
create policy "kitchen saves market snapshots" on public.market_snapshots for insert to meravo_worker with check (true);
create policy "kitchen corrects market snapshots" on public.market_snapshots for update to meravo_worker using (true) with check (true);
create policy "kitchen reads market runs" on public.market_runs for select to meravo_worker using (true);
create policy "kitchen records market runs" on public.market_runs for insert to meravo_worker with check (true);
create policy "kitchen finishes market runs" on public.market_runs for update to meravo_worker using (true) with check (true);

revoke all on public.market_products, public.market_snapshots, public.market_runs from anon, authenticated, meravo_worker;
grant select on public.market_products, public.market_snapshots, public.market_runs to authenticated;
grant select, insert, update on public.market_products, public.market_snapshots, public.market_runs to meravo_worker;
