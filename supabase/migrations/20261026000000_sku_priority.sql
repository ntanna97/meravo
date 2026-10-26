-- Step 52 (PRD P2 · L1): SKU prioritization. Brands upload the sales exports they already have (Amazon Business Report
-- by child item; Shopify orders export). The browser reads only SKU / product / date / quantity / money / status
-- columns and sends units and sales per SKU per period; the kitchen saves them here. No shopper data, file not stored.

alter table public.commerce_uploads drop constraint commerce_uploads_kind_check;
alter table public.commerce_uploads add constraint commerce_uploads_kind_check
  check (kind in ('shop_orders', 'ad_spend', 'shop_videos', 'amazon_sales', 'dtc_sales'));

create table public.channel_sku_sales (
  org_id        uuid not null,
  upload_id     uuid not null,
  channel       text not null check (channel in ('amazon', 'dtc')),
  period_start  date not null,
  period_end    date not null,
  row_key       text not null check (char_length(row_key) between 1 and 300),
  sku           text check (sku is null or char_length(sku) <= 100),
  asin          text check (asin is null or asin ~ '^[A-Z0-9]{10}$'),
  product_name  text not null check (char_length(product_name) between 1 and 300),
  product_id    uuid,
  units         integer not null check (units >= 0),
  sales_usd     numeric(14, 2) not null check (sales_usd >= 0),
  sessions      integer check (sessions is null or sessions >= 0),
  returns_units integer check (returns_units is null or returns_units >= 0),
  created_at    timestamptz not null default now(),
  check (period_end >= period_start),
  primary key (upload_id, period_start, row_key),
  foreign key (upload_id, org_id) references public.commerce_uploads (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete set null (product_id)
) partition by range (period_start);
create index channel_sku_sales_org_idx on public.channel_sku_sales (org_id, channel, period_start);

-- Monthly sub-tables 2025-01 … 2027-12 (sales history goes back further than TikTok data) plus a default,
-- each with RLS on and no grants (reachable only through the parent table, whose policies apply).
do $parts$
declare m date; nm text;
begin
  m := date '2025-01-01';
  while m < date '2028-01-01' loop
    nm := format('channel_sku_sales_%s', to_char(m, 'YYYY_MM'));
    execute format('create table public.%I partition of public.channel_sku_sales for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
    execute format('alter table public.%I enable row level security', nm);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', nm);
    m := (m + interval '1 month')::date;
  end loop;
  execute 'create table public.channel_sku_sales_default partition of public.channel_sku_sales default';
  execute 'alter table public.channel_sku_sales_default enable row level security';
  execute 'revoke all on public.channel_sku_sales_default from anon, authenticated, meravo_worker';
end
$parts$;

alter table public.channel_sku_sales enable row level security;
create policy "members read channel sku sales" on public.channel_sku_sales
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand channel sku sales" on public.channel_sku_sales
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand channel sku sales" on public.channel_sku_sales
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
revoke all on public.channel_sku_sales from anon, authenticated, meravo_worker;
grant select on public.channel_sku_sales to authenticated;
grant select, insert on public.channel_sku_sales to meravo_worker;
