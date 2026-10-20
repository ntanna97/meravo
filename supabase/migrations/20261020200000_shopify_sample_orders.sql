-- Step 39: gifted sample orders through the brand's own Shopify store.
-- * shopify_sample_orders: one per gifted sample. Members ask for it; the kitchen creates a $0 draft order
--   (100% discount, free shipping, tagged "meravo-seeding" + the sample id). Two ways to finish it:
--   'invoice' = Shopify emails the creator a free checkout link and THEY enter their address in Shopify;
--   'manual'  = the brand opens the draft in Shopify and completes it. Meravo never sees the address.
-- * The kitchen records the resulting order and its shipping updates as sample_events (same rules as people:
--   the allowed status steps, one order ID per sample).

create table public.shopify_sample_orders (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  sample_id        uuid not null,
  mode             text not null check (mode in ('invoice', 'manual')),
  contact_id       uuid,
  requested_by     uuid default auth.uid(),
  status           text not null default 'pending' check (status in ('pending', 'running', 'draft_created', 'invoice_sent', 'ordered', 'failed', 'blocked')),
  draft_gid        text check (draft_gid is null or draft_gid ~ '^gid://shopify/DraftOrder/[0-9]+$'),
  admin_url        text check (admin_url is null or admin_url ~ '^https://admin\.shopify\.com/store/[a-z0-9\-]+/draft_orders/[0-9]+$'),
  order_id         text check (order_id is null or order_id ~ '^[0-9]{1,25}$'),
  error            text check (error is null or char_length(error) <= 500),
  run_id           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (sample_id, org_id) references public.sample_requests (id, org_id) on delete cascade,
  foreign key (contact_id, org_id) references public.creator_contacts (id, org_id) on delete set null (contact_id)
);
create unique index shopify_sample_orders_once on public.shopify_sample_orders (sample_id) where status not in ('failed', 'blocked');
create index shopify_sample_orders_draft_idx on public.shopify_sample_orders (org_id, draft_gid);

create or replace function private.check_shopify_sample_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; c record;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select path, status, creator_id into s from public.sample_requests where id = new.sample_id and org_id = new.org_id;
  if s is null then return new; end if; -- the foreign key refuses it
  if s.path <> 'gifted' then
    raise exception 'TikTok Shop samples are ordered and shipped by TikTok. Never create a second order in Shopify.' using errcode = 'check_violation';
  end if;
  if s.status <> 'approved' then
    raise exception 'Only an approved sample can be ordered.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.creator_relationships r where r.creator_id = s.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
    raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.shopify_connections k where k.org_id = new.org_id and k.status = 'connected') then
    raise exception 'Connect Shopify first (Connections page).' using errcode = 'check_violation';
  end if;
  if new.mode = 'invoice' then
    select creator_id, channel, retired_at into c from public.creator_contacts where id = new.contact_id and org_id = new.org_id;
    if c is null or c.creator_id <> s.creator_id or c.channel <> 'email' or c.retired_at is not null then
      raise exception 'Pick a current email address for this creator (Shopify emails them the free checkout link).' using errcode = 'check_violation';
    end if;
  else
    new.contact_id := null;
  end if;
  new.requested_by := (select auth.uid());
  new.status := 'pending'; new.draft_gid := null; new.admin_url := null; new.order_id := null; new.error := null;
  new.created_at := now(); new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_shopify_sample_order() from public, anon, authenticated;
create trigger shopify_sample_orders_check before insert on public.shopify_sample_orders
  for each row execute function private.check_shopify_sample_order();
create trigger shopify_sample_orders_refuse_demo before insert on public.shopify_sample_orders
  for each row execute function private.refuse_demo_spend();
create trigger shopify_sample_orders_audit after insert or update on public.shopify_sample_orders
  for each row execute function private.write_audit_event();

alter table public.shopify_sample_orders enable row level security;
create policy "members read shopify sample orders" on public.shopify_sample_orders for select to authenticated using ((select private.is_member(org_id)));
create policy "members request shopify sample orders" on public.shopify_sample_orders for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its shopify sample orders" on public.shopify_sample_orders for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its shopify sample orders" on public.shopify_sample_orders for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
revoke all on public.shopify_sample_orders from anon, authenticated, meravo_worker;
grant select on public.shopify_sample_orders to authenticated, meravo_worker;
grant insert (org_id, sample_id, mode, contact_id) on public.shopify_sample_orders to authenticated;
grant update (status, draft_gid, admin_url, order_id, error, run_id, updated_at) on public.shopify_sample_orders to meravo_worker;

-- The kitchen records Shopify's order and shipping updates as sample steps (the same trigger rules apply).
create policy "kitchen records its brand sample events" on public.sample_events
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
grant insert (org_id, sample_id, status, note, external_order_id, source_system, tracking_ref) on public.sample_events to meravo_worker;
