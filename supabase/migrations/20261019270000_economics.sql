-- Step 17: direct economics dashboard (PRD MVP: "TikTok Shop/Ads CSV ingestion and direct
-- economics dashboard"). Sales, refunds, fees, product costs, ad spend and contribution profit.
--
-- PRIVACY: order exports contain shoppers' personal details. The browser only sends the money,
-- product, date and status columns; the original orders file is never stored.
-- Order and spend rows are PARTITIONED BY MONTH (security rule 4): 2026-01…2027-12 + default.
-- Uploads overlap in time, so for each order line / ad day the NEWEST upload wins.

alter table public.products add column unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0);
alter table public.brand_profiles add column shop_fee_pct numeric(5, 2) check (shop_fee_pct is null or (shop_fee_pct >= 0 and shop_fee_pct <= 50));

-- ---------------------------------------------------------------------------
create table public.commerce_uploads (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  kind          text not null check (kind in ('shop_orders', 'ad_spend')),
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  file_name     text not null check (char_length(file_name) between 1 and 255),
  file_path     text check (file_path is null or (kind = 'ad_spend' and file_path like org_id::text || '/%')),
  column_map    jsonb not null default '{}'::jsonb,
  rows          jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 20000),
  status        text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  saved_rows    integer not null default 0,
  period_start  date,
  period_end    date,
  error         text,
  run_id        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  unique (id, org_id)
);
create index commerce_uploads_org_idx on public.commerce_uploads (org_id, kind, created_at desc);
create trigger commerce_uploads_touch before update on public.commerce_uploads
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
create table public.shop_order_lines (
  org_id         uuid not null,
  upload_id      uuid not null,
  order_ref      text not null check (char_length(order_ref) between 1 and 80),
  line_no        integer not null check (line_no > 0),
  order_date     date not null,
  status         text not null check (status in ('completed', 'cancelled', 'refunded', 'open')),
  product_id     uuid,
  product_name   text not null check (char_length(product_name) between 1 and 300),
  sku            text check (sku is null or char_length(sku) <= 100),
  quantity       integer not null check (quantity >= 0),
  net_sales_usd  numeric(12, 2) not null check (net_sales_usd >= 0),
  refund_usd     numeric(12, 2) not null default 0 check (refund_usd >= 0),
  created_at     timestamptz not null default now(),
  primary key (upload_id, order_ref, line_no, order_date),
  foreign key (upload_id, org_id) references public.commerce_uploads (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete set null (product_id)
) partition by range (order_date);
create index shop_order_lines_org_day_idx on public.shop_order_lines (org_id, order_date);

create table public.ad_spend_daily (
  org_id       uuid not null,
  upload_id    uuid not null,
  day          date not null,
  campaign     text not null check (char_length(campaign) between 1 and 200),
  spend_usd    numeric(12, 2) not null check (spend_usd >= 0),
  impressions  bigint check (impressions >= 0),
  clicks       bigint check (clicks >= 0),
  conversions  bigint check (conversions >= 0),
  gmv_usd      numeric(14, 2) check (gmv_usd >= 0),
  created_at   timestamptz not null default now(),
  primary key (upload_id, day, campaign),
  foreign key (upload_id, org_id) references public.commerce_uploads (id, org_id) on delete cascade
) partition by range (day);
create index ad_spend_daily_org_day_idx on public.ad_spend_daily (org_id, day);

-- Monthly sub-tables 2026-01 … 2027-12 plus a default, each with RLS on and no grants
-- (reachable only through the parent table, whose policies apply).
do $parts$
declare
  t text; m date; nm text;
begin
  foreach t in array array['shop_order_lines', 'ad_spend_daily'] loop
    m := date '2026-01-01';
    while m < date '2028-01-01' loop
      nm := format('%s_%s', t, to_char(m, 'YYYY_MM'));
      execute format('create table public.%I partition of public.%I for values from (%L) to (%L)', nm, t, m, (m + interval '1 month')::date);
      execute format('alter table public.%I enable row level security', nm);
      execute format('revoke all on public.%I from anon, authenticated, meravo_worker', nm);
      m := (m + interval '1 month')::date;
    end loop;
    nm := t || '_default';
    execute format('create table public.%I partition of public.%I default', nm, t);
    execute format('alter table public.%I enable row level security', nm);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', nm);
  end loop;
end
$parts$;

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.commerce_uploads enable row level security;
alter table public.shop_order_lines enable row level security;
alter table public.ad_spend_daily enable row level security;

create policy "members read commerce uploads" on public.commerce_uploads
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members upload commerce files" on public.commerce_uploads
  for insert to authenticated with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand commerce uploads" on public.commerce_uploads
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand commerce uploads" on public.commerce_uploads
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read order lines" on public.shop_order_lines
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand order lines" on public.shop_order_lines
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand order lines" on public.shop_order_lines
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read ad spend" on public.ad_spend_daily
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand ad spend" on public.ad_spend_daily
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand ad spend" on public.ad_spend_daily
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

revoke all on public.commerce_uploads, public.shop_order_lines, public.ad_spend_daily from anon, authenticated, meravo_worker;
grant select on public.commerce_uploads to authenticated;
grant insert (org_id, kind, file_name, file_path, column_map, rows) on public.commerce_uploads to authenticated;
grant select on public.commerce_uploads to meravo_worker;
grant update (status, saved_rows, period_start, period_end, error, run_id, completed_at) on public.commerce_uploads to meravo_worker;
grant select on public.shop_order_lines, public.ad_spend_daily to authenticated;
grant select, insert on public.shop_order_lines, public.ad_spend_daily to meravo_worker;

-- ---------------------------------------------------------------------------
-- Dashboard maths (SECURITY INVOKER: callers only see their own brand's rows)
-- ---------------------------------------------------------------------------
create or replace function public.economics_daily(p_org uuid, p_from date, p_to date)
returns table (
  day date, orders integer, units integer, net_sales numeric, refunds numeric, cogs numeric,
  cogs_missing_units integer, ad_spend numeric, ad_gmv numeric
)
language sql stable security invoker set search_path = '' as $$
  with lines as (
    select distinct on (l.order_ref, l.line_no) l.*
    from public.shop_order_lines l
    join public.commerce_uploads u on u.id = l.upload_id
    where l.org_id = p_org and l.order_date between p_from and p_to
    order by l.order_ref, l.line_no, u.created_at desc
  ),
  sales as (
    select l.order_date as day,
           count(distinct l.order_ref)::integer as orders,
           sum(l.quantity)::integer as units,
           sum(l.net_sales_usd) as net_sales,
           sum(l.refund_usd) as refunds,
           coalesce(sum(l.quantity * p.unit_cost_cents) filter (where p.unit_cost_cents is not null), 0) / 100.0 as cogs,
           coalesce(sum(l.quantity) filter (where p.unit_cost_cents is null), 0)::integer as cogs_missing_units
    from lines l
    left join public.products p on p.id = l.product_id
    where l.status <> 'cancelled'
    group by l.order_date
  ),
  ads as (
    select distinct on (a.day, a.campaign) a.*
    from public.ad_spend_daily a
    join public.commerce_uploads u on u.id = a.upload_id
    where a.org_id = p_org and a.day between p_from and p_to
    order by a.day, a.campaign, u.created_at desc
  ),
  spend as (
    select a.day, sum(a.spend_usd) as ad_spend, coalesce(sum(a.gmv_usd), 0) as ad_gmv from ads a group by a.day
  )
  select coalesce(s.day, a.day), coalesce(s.orders, 0), coalesce(s.units, 0), coalesce(s.net_sales, 0), coalesce(s.refunds, 0),
         coalesce(s.cogs, 0), coalesce(s.cogs_missing_units, 0), coalesce(a.ad_spend, 0), coalesce(a.ad_gmv, 0)
  from sales s full join spend a on a.day = s.day
  order by 1;
$$;
revoke all on function public.economics_daily(uuid, date, date) from public, anon;
grant execute on function public.economics_daily(uuid, date, date) to authenticated;

create or replace function public.economics_by_product(p_org uuid, p_from date, p_to date)
returns table (
  product_id uuid, product_name text, orders integer, units integer, net_sales numeric, refunds numeric,
  unit_cost_cents integer, cogs numeric
)
language sql stable security invoker set search_path = '' as $$
  with lines as (
    select distinct on (l.order_ref, l.line_no) l.*
    from public.shop_order_lines l
    join public.commerce_uploads u on u.id = l.upload_id
    where l.org_id = p_org and l.order_date between p_from and p_to
    order by l.order_ref, l.line_no, u.created_at desc
  )
  select l.product_id, coalesce(p.name, min(l.product_name)), count(distinct l.order_ref)::integer, sum(l.quantity)::integer,
         sum(l.net_sales_usd), sum(l.refund_usd), p.unit_cost_cents,
         case when p.unit_cost_cents is null then null else sum(l.quantity) * p.unit_cost_cents / 100.0 end
  from lines l
  left join public.products p on p.id = l.product_id
  where l.status <> 'cancelled'
  group by l.product_id, p.name, p.unit_cost_cents, case when l.product_id is null then l.product_name end
  order by 5 desc;
$$;
revoke all on function public.economics_by_product(uuid, date, date) from public, anon;
grant execute on function public.economics_by_product(uuid, date, date) to authenticated;
