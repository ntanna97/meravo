-- Step 34 (PRD F6 6.4–6.5): samples and fulfillment tracking (manual updates and pasted reports for now).
-- * sample_requests: one per creator × product sample, on one of two paths (TikTok-native or gifted).
--   No addresses or other private creator details are stored: the order lives in TikTok Shop / Shopify.
--   At most one live request per creator × product (a delivered one counts too): zero duplicate shipments.
-- * sample_events: append-only status history. The status only changes through an event, along allowed
--   transitions; approving needs an owner and respects the campaign's sample cap and budget; an order ID
--   is required to create an order and can't be reused. Shipped / delivered update the creator pipeline.

create table public.sample_requests (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  creator_id         uuid not null,
  product_id         uuid not null,
  campaign_id        uuid,
  path               text not null check (path in ('tiktok_native', 'gifted')),
  sku                text check (sku is null or char_length(sku) <= 100),
  quantity           integer not null default 1 check (quantity between 1 and 10),
  product_cost_usd   numeric(10, 2) not null default 0 check (product_cost_usd >= 0),
  shipping_cost_usd  numeric(10, 2) not null default 0 check (shipping_cost_usd >= 0),
  fulfillment_owner  text check (fulfillment_owner is null or char_length(fulfillment_owner) <= 100),
  note               text check (note is null or char_length(note) <= 500),
  status             text not null default 'awaiting_approval' check (status in ('awaiting_approval', 'approved', 'order_created', 'processing',
                       'shipped', 'delivered', 'out_of_stock', 'address_issue', 'delayed', 'lost', 'approval_expired', 'rejected', 'cancelled', 'duplicate')),
  source_system      text check (source_system is null or source_system in ('tiktok_shop', 'shopify', 'other')),
  external_order_id  text check (external_order_id is null or external_order_id ~ '^[A-Za-z0-9_.\-]{3,64}$'),
  idempotency_key    uuid not null default gen_random_uuid() unique,
  requested_by       uuid default auth.uid(),
  approved_by        uuid,
  approved_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, org_id),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete set null (campaign_id)
);
-- Zero duplicate shipments: one live (or delivered) sample per creator × product.
create unique index sample_requests_one_live on public.sample_requests (org_id, creator_id, product_id)
  where status not in ('rejected', 'cancelled', 'duplicate', 'lost', 'approval_expired');
-- An order ID belongs to one sample only.
create unique index sample_requests_order_once on public.sample_requests (org_id, source_system, external_order_id)
  where external_order_id is not null;
create index sample_requests_campaign_idx on public.sample_requests (campaign_id);

create or replace function private.check_sample_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.creator_relationships r where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
    raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
  end if;
  if new.campaign_id is not null and not exists (
    select 1 from public.affiliate_campaigns c where c.id = new.campaign_id and c.org_id = new.org_id and c.product_id = new.product_id) then
    raise exception 'That campaign is for a different product.' using errcode = 'check_violation';
  end if;
  new.status := 'awaiting_approval';
  new.source_system := null; new.external_order_id := null; new.approved_by := null; new.approved_at := null;
  new.idempotency_key := gen_random_uuid();
  new.requested_by := (select auth.uid());
  new.created_at := now(); new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_sample_request() from public, anon, authenticated;
create trigger sample_requests_check before insert on public.sample_requests
  for each row execute function private.check_sample_request();
create trigger sample_requests_audit after insert or update on public.sample_requests
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
create table public.sample_events (
  id                 uuid primary key default gen_random_uuid(),
  seq                bigint generated always as identity unique,
  org_id             uuid not null references public.organizations (id) on delete cascade,
  sample_id          uuid not null,
  from_status        text,
  status             text not null check (status in ('approved', 'order_created', 'processing', 'shipped', 'delivered', 'out_of_stock',
                       'address_issue', 'delayed', 'lost', 'approval_expired', 'rejected', 'cancelled', 'duplicate')),
  note               text check (note is null or char_length(note) <= 500),
  external_order_id  text check (external_order_id is null or external_order_id ~ '^[A-Za-z0-9_.\-]{3,64}$'),
  source_system      text check (source_system is null or source_system in ('tiktok_shop', 'shopify', 'other')),
  tracking_ref       text check (tracking_ref is null or char_length(tracking_ref) <= 100),
  actor              uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  foreign key (sample_id, org_id) references public.sample_requests (id, org_id) on delete cascade
);
create index sample_events_sample_idx on public.sample_events (sample_id, seq desc);

create or replace function private.check_sample_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s record; c record; used_count integer; used_cost numeric; ok boolean;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select * into s from public.sample_requests where id = new.sample_id and org_id = new.org_id for update;
  if not found then return new; end if; -- the foreign key refuses it

  -- Allowed moves (same table as lib/creators/samples.ts TRANSITIONS).
  ok := case s.status
    when 'awaiting_approval' then new.status in ('approved', 'rejected', 'duplicate', 'cancelled', 'approval_expired')
    when 'approved'          then new.status in ('order_created', 'cancelled', 'out_of_stock')
    when 'order_created'     then new.status in ('processing', 'shipped', 'cancelled', 'out_of_stock', 'address_issue')
    when 'processing'        then new.status in ('shipped', 'cancelled', 'out_of_stock', 'address_issue', 'delayed')
    when 'shipped'           then new.status in ('delivered', 'delayed', 'lost', 'address_issue')
    when 'delayed'           then new.status in ('shipped', 'delivered', 'lost', 'cancelled')
    when 'address_issue'     then new.status in ('processing', 'shipped', 'cancelled')
    when 'out_of_stock'      then new.status in ('processing', 'cancelled')
    else false end;
  if not ok then
    raise exception 'A sample can''t go from "%" to "%".', replace(s.status, '_', ' '), replace(new.status, '_', ' ') using errcode = 'check_violation';
  end if;

  if new.status = 'approved' then
    if (select auth.uid()) is not null and not private.is_owner(new.org_id) then
      raise exception 'Only a brand owner can approve a sample.' using errcode = 'insufficient_privilege';
    end if;
    if exists (select 1 from public.creator_relationships r where r.creator_id = s.creator_id and r.org_id = s.org_id and r.status = 'do_not_contact') then
      raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
    end if;
    if s.campaign_id is not null then
      select sample_cap, sample_budget_usd into c from public.affiliate_campaigns where id = s.campaign_id;
      select count(*), coalesce(sum(r.product_cost_usd + r.shipping_cost_usd), 0) into used_count, used_cost
        from public.sample_requests r
        where r.campaign_id = s.campaign_id and r.id <> s.id
          and r.status in ('approved', 'order_created', 'processing', 'shipped', 'delivered', 'out_of_stock', 'address_issue', 'delayed');
      if c.sample_cap is not null and used_count + 1 > c.sample_cap then
        raise exception 'This campaign''s cap of % samples is reached.', c.sample_cap using errcode = 'check_violation';
      end if;
      if c.sample_budget_usd is not null and used_cost + s.product_cost_usd + s.shipping_cost_usd > c.sample_budget_usd then
        raise exception 'This would go over the campaign''s $% sample budget.', c.sample_budget_usd using errcode = 'check_violation';
      end if;
    end if;
    update public.sample_requests set approved_by = (select auth.uid()), approved_at = now() where id = s.id;
  end if;

  if new.status = 'order_created' then
    if new.external_order_id is null then
      raise exception 'Add the order ID from TikTok Shop or your store.' using errcode = 'check_violation';
    end if;
    new.source_system := coalesce(new.source_system, case when s.path = 'tiktok_native' then 'tiktok_shop' else 'other' end);
    if s.path = 'tiktok_native' and new.source_system <> 'tiktok_shop' then
      raise exception 'A TikTok Shop sample''s order lives in TikTok Shop. Don''t create a second order elsewhere.' using errcode = 'check_violation';
    end if;
    update public.sample_requests set external_order_id = new.external_order_id, source_system = new.source_system where id = s.id;
  end if;

  update public.sample_requests set status = new.status, updated_at = now() where id = s.id;

  -- Keep the creator pipeline in step (only moving forward).
  if new.status = 'shipped' and not exists (select 1 from public.creator_pipeline_events e where e.creator_id = s.creator_id and e.product_id = s.product_id
       and e.org_id = s.org_id and e.stage in ('sample_sent', 'sample_delivered', 'posted', 'measured')) then
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, note, actor)
    values (s.org_id, s.creator_id, s.product_id, 'sample_sent', 'Sample shipped', (select auth.uid()));
  elsif new.status = 'delivered' and not exists (select 1 from public.creator_pipeline_events e where e.creator_id = s.creator_id and e.product_id = s.product_id
       and e.org_id = s.org_id and e.stage in ('sample_delivered', 'posted', 'measured')) then
    insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, note, actor)
    values (s.org_id, s.creator_id, s.product_id, 'sample_delivered', 'Sample delivered', (select auth.uid()));
  end if;

  new.from_status := s.status;
  new.actor := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_sample_event() from public, anon, authenticated;
create trigger sample_events_check before insert on public.sample_events
  for each row execute function private.check_sample_event();
create trigger sample_events_audit after insert on public.sample_events
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
alter table public.sample_requests enable row level security;
alter table public.sample_events enable row level security;

create policy "members read samples" on public.sample_requests
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request samples" on public.sample_requests
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand samples" on public.sample_requests
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read sample events" on public.sample_events
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members record sample events" on public.sample_events
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand sample events" on public.sample_events
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.sample_requests, public.sample_events from anon, authenticated, meravo_worker;
grant select on public.sample_requests, public.sample_events to authenticated, meravo_worker;
grant insert (org_id, creator_id, product_id, campaign_id, path, sku, quantity, product_cost_usd, shipping_cost_usd, fulfillment_owner, note)
  on public.sample_requests to authenticated;
grant insert (org_id, sample_id, status, note, external_order_id, source_system, tracking_ref) on public.sample_events to authenticated;
