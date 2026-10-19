-- Step 4: product fact sheet (PRD F1) + append-only audit history.
-- Rules: every table has org_id + RLS; claims can't be "verified" without a source;
-- audit history is insert-only and written by triggers, never by users.

-- ---------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------
create table public.products (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  name         text not null check (char_length(trim(name)) between 1 and 200),
  category     text check (category is null or char_length(category) <= 100),
  price_cents  integer check (price_cents is null or price_cents >= 0),
  currency     text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  size         text check (size is null or char_length(size) <= 100),
  ingredients  text check (ingredients is null or char_length(ingredients) <= 10000),
  description  text check (description is null or char_length(description) <= 10000),
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, org_id) -- lets claims prove they belong to the same brand
);
create index products_org_id_idx on public.products (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Product claims, each with its source (claim-level provenance)
-- ---------------------------------------------------------------------------
create table public.product_claims (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  product_id   uuid not null,
  claim_text   text not null check (char_length(trim(claim_text)) between 1 and 500),
  source_type  text not null default 'brand_supplied'
               check (source_type in ('brand_supplied', 'lab_report', 'clinical_study', 'regulatory', 'other')),
  source_url   text check (source_url is null or source_url ~* '^https?://'),
  source_note  text check (source_note is null or char_length(source_note) <= 2000),
  status       text not null default 'unverified'
               check (status in ('unverified', 'verified', 'rejected')),
  verified_by  uuid references auth.users (id) on delete set null,
  verified_at  timestamptz,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- Same-brand guarantee: a claim's product must belong to the claim's org.
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  -- No source, no "verified".
  constraint verified_claims_need_a_source check (
    status <> 'verified'
    or coalesce(trim(source_url), '') <> ''
    or coalesce(trim(source_note), '') <> ''
  )
);
create index product_claims_product_idx on public.product_claims (product_id);
create index product_claims_org_idx on public.product_claims (org_id);

-- ---------------------------------------------------------------------------
-- Housekeeping triggers: updated_at, and who verified a claim and when.
-- ---------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.stamp_claim_verification()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    new.verified_by := (select auth.uid());
    new.verified_at := now();
  elsif new.status <> 'verified' then
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end;
$$;

create trigger products_touch before update on public.products
  for each row execute function private.touch_updated_at();
create trigger product_claims_touch before update on public.product_claims
  for each row execute function private.touch_updated_at();
create trigger product_claims_verification before insert or update on public.product_claims
  for each row execute function private.stamp_claim_verification();

-- ---------------------------------------------------------------------------
-- Audit history: append-only diary (not event sourcing).
-- ---------------------------------------------------------------------------
create table public.audit_events (
  id          bigint generated always as identity primary key,
  -- No foreign key on org_id on purpose: history must survive even if a brand is deleted.
  org_id      uuid not null,
  actor_id    uuid references auth.users (id) on delete set null,
  table_name  text not null,
  row_id      uuid,
  action      text not null check (action in ('insert', 'update', 'delete')),
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_events_org_idx on public.audit_events (org_id, created_at desc);

create or replace function private.write_audit_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_events (org_id, actor_id, table_name, row_id, action, old_data, new_data)
  values (
    (rec ->> 'org_id')::uuid,
    (select auth.uid()),
    tg_table_name,
    (rec ->> 'id')::uuid,
    lower(tg_op),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;
revoke all on function private.write_audit_event() from public, anon, authenticated;

create trigger products_audit after insert or update or delete on public.products
  for each row execute function private.write_audit_event();
create trigger product_claims_audit after insert or update or delete on public.product_claims
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.products       enable row level security;
alter table public.product_claims enable row level security;
alter table public.audit_events   enable row level security;

create policy "members read products" on public.products
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add products" on public.products
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members edit products" on public.products
  for update to authenticated
  using ((select private.is_member(org_id)))
  with check ((select private.is_member(org_id)));
create policy "members delete products" on public.products
  for delete to authenticated using ((select private.is_member(org_id)));

create policy "members read claims" on public.product_claims
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add claims" on public.product_claims
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members edit claims" on public.product_claims
  for update to authenticated
  using ((select private.is_member(org_id)))
  with check ((select private.is_member(org_id)));
create policy "members delete claims" on public.product_claims
  for delete to authenticated using ((select private.is_member(org_id)));

-- Audit: read-only for members; only the trigger writes.
create policy "members read audit history" on public.audit_events
  for select to authenticated using ((select private.is_member(org_id)));

revoke all on public.products, public.product_claims, public.audit_events from anon;
grant select, insert, update, delete on public.products, public.product_claims to authenticated;
revoke insert, update, delete, truncate on public.audit_events from authenticated;
grant select on public.audit_events to authenticated;
