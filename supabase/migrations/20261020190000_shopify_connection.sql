-- Step 38: Shopify connection (official OAuth, expiring offline tokens kept in Vault) + product/stock sync.
-- Mirrors the TikTok connection design: people only start/finish/disconnect through narrow owner-only
-- functions; only the kitchen (meravo_worker, scoped to one brand) can read or save the token.
-- * shopify_connections: public metadata (shop domain, status, shop name, scopes). One shop per brand.
-- * private.shopify_oauth_attempts / private.shopify_credentials: state hashes, codes and tokens (Vault ids).
-- * shopify_variants: products/variants with SKU, price and stock, synced by the kitchen (read-only to people).

create extension if not exists supabase_vault with schema vault;

create table public.shopify_connections (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null unique references public.organizations (id) on delete cascade,
  shop_domain    text check (shop_domain is null or shop_domain ~ '^[a-z0-9][a-z0-9\-]*\.myshopify\.com$'),
  status         text not null default 'disconnected' check (status in ('checking', 'connected', 'needs_attention', 'disconnected')),
  shop_name      text check (shop_name is null or char_length(shop_name) <= 200),
  scopes         text check (scopes is null or char_length(scopes) <= 500),
  active_attempt uuid,
  connected_by   uuid references auth.users (id) on delete set null,
  error          text check (error is null or char_length(error) <= 300),
  checked_at     timestamptz,
  synced_at      timestamptz,
  updated_at     timestamptz not null default now()
);

create table private.shopify_oauth_attempts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  shop_domain  text not null check (shop_domain ~ '^[a-z0-9][a-z0-9\-]*\.myshopify\.com$'),
  state_hash   text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  consumed_at  timestamptz,
  code_secret  uuid,
  created_at   timestamptz not null default now()
);
create table private.shopify_credentials (
  org_id      uuid primary key references public.organizations (id) on delete cascade,
  secret_id   uuid not null,
  attempt_id  uuid not null
);
alter table private.shopify_oauth_attempts enable row level security;
alter table private.shopify_credentials enable row level security;
create policy "no direct client attempts" on private.shopify_oauth_attempts for all to authenticated using (false) with check (false);
create policy "no direct client credentials" on private.shopify_credentials for all to authenticated using (false) with check (false);
revoke all on private.shopify_oauth_attempts, private.shopify_credentials from public, anon, authenticated, meravo_worker;

alter table public.shopify_connections enable row level security;
revoke all on public.shopify_connections from public, anon, authenticated, meravo_worker;
grant select (id, org_id, shop_domain, status, shop_name, scopes, error, checked_at, synced_at, updated_at) on public.shopify_connections to authenticated;
grant select, update on public.shopify_connections to meravo_worker;
create policy "members read shopify connection" on public.shopify_connections for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its shopify connection" on public.shopify_connections for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its shopify connection" on public.shopify_connections for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
create trigger shopify_connections_audit after insert or update on public.shopify_connections for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Owner actions (website, as the signed-in owner)
-- ---------------------------------------------------------------------------
create function private.begin_shopify_connection(p_org uuid, p_shop text, p_state_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode = '42501'; end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.is_demo) then
    raise exception 'This is the demo brand, so connections are switched off.' using errcode = 'P0D01';
  end if;
  if p_shop !~ '^[a-z0-9][a-z0-9\-]*\.myshopify\.com$' or p_state_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid connection'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'shopify', 0));
  delete from vault.secrets where id in (select code_secret from private.shopify_oauth_attempts where org_id = p_org and code_secret is not null);
  delete from private.shopify_oauth_attempts where org_id = p_org;
  insert into private.shopify_oauth_attempts (org_id, user_id, shop_domain, state_hash) values (p_org, auth.uid(), p_shop, p_state_hash) returning id into aid;
  insert into public.shopify_connections (org_id, shop_domain, active_attempt, connected_by, status)
    values (p_org, p_shop, aid, auth.uid(), 'disconnected')
    on conflict (org_id) do update set active_attempt = excluded.active_attempt, connected_by = excluded.connected_by,
      shop_domain = case when public.shopify_connections.status = 'connected' then public.shopify_connections.shop_domain else excluded.shop_domain end,
      updated_at = now();
  return aid;
end $$;
create function public.begin_shopify_connection(p_org uuid, p_shop text, p_state_hash text)
returns uuid language sql security invoker set search_path = '' as $$ select private.begin_shopify_connection(p_org, p_shop, p_state_hash) $$;

create function private.complete_shopify_connection(p_state_hash text, p_shop text, p_code text)
returns table (attempt_id uuid, org_id uuid) language plpgsql security definer set search_path = '' as $$
declare a private.shopify_oauth_attempts%rowtype;
begin
  select * into a from private.shopify_oauth_attempts where state_hash = p_state_hash and user_id = auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || 'shopify', 0));
  select * into a from private.shopify_oauth_attempts where id = a.id for update;
  if a.consumed_at is not null or a.expires_at <= now() or a.shop_domain <> p_shop
     or not exists (select 1 from public.shopify_connections c where c.org_id = a.org_id and c.active_attempt = a.id) then
    raise exception 'Approval expired';
  end if;
  if p_code is null or length(p_code) not between 1 and 512 then raise exception 'Invalid code'; end if;
  update private.shopify_oauth_attempts set consumed_at = now(), code_secret = vault.create_secret(p_code) where id = a.id;
  update public.shopify_connections set status = 'checking', shop_domain = a.shop_domain, error = null, updated_at = now() where org_id = a.org_id;
  return query select a.id, a.org_id;
end $$;
create function public.complete_shopify_connection(p_state_hash text, p_shop text, p_code text)
returns table (attempt_id uuid, org_id uuid) language sql security invoker set search_path = '' as $$ select * from private.complete_shopify_connection(p_state_hash, p_shop, p_code) $$;

create function private.disconnect_shopify(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'shopify', 0));
  delete from private.shopify_credentials where org_id = p_org;
  delete from private.shopify_oauth_attempts where org_id = p_org;
  update public.shopify_connections set status = 'disconnected', active_attempt = null, error = null, scopes = null, updated_at = now() where org_id = p_org;
end $$;
create function public.disconnect_shopify(p_org uuid)
returns void language sql security invoker set search_path = '' as $$ select private.disconnect_shopify(p_org) $$;

-- ---------------------------------------------------------------------------
-- Kitchen-only token access (scoped to the brand the job declared)
-- ---------------------------------------------------------------------------
create function private.shopify_job_secret(p_org uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  if p_kind = 'code' then
    select a.code_secret into sid from private.shopify_oauth_attempts a
      join public.shopify_connections c on c.org_id = a.org_id and c.active_attempt = a.id
      where a.org_id = p_org and a.consumed_at is not null and a.expires_at > now();
  elsif p_kind = 'token' then
    select cr.secret_id into sid from private.shopify_credentials cr
      join public.shopify_connections c on c.org_id = cr.org_id and c.active_attempt = cr.attempt_id
      where cr.org_id = p_org;
  else raise exception 'Invalid kind'; end if;
  return (select decrypted_secret from vault.decrypted_secrets where id = sid);
end $$;

create function private.save_shopify_token(p_org uuid, p_attempt uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  if not exists (select 1 from public.shopify_connections c where c.org_id = p_org and c.active_attempt = p_attempt) then raise exception 'Stale approval'; end if;
  select secret_id into sid from private.shopify_credentials where org_id = p_org;
  if sid is null then
    sid := vault.create_secret(p_token);
    insert into private.shopify_credentials (org_id, secret_id, attempt_id) values (p_org, sid, p_attempt);
  else
    perform vault.update_secret(sid, p_token);
    update private.shopify_credentials set attempt_id = p_attempt where org_id = p_org;
  end if;
  delete from vault.secrets where id in (select code_secret from private.shopify_oauth_attempts where id = p_attempt and code_secret is not null);
  update private.shopify_oauth_attempts set code_secret = null where id = p_attempt;
end $$;

-- Webhook routing: which brand owns a shop domain (kitchen only).
create function public.shopify_org_by_shop(p_shop text)
returns uuid language sql stable security definer set search_path = '' as $$
  select org_id from public.shopify_connections where shop_domain = lower(p_shop) and status <> 'disconnected' limit 1;
$$;

revoke all on function private.begin_shopify_connection(uuid, text, text), public.begin_shopify_connection(uuid, text, text),
  private.complete_shopify_connection(text, text, text), public.complete_shopify_connection(text, text, text),
  private.disconnect_shopify(uuid), public.disconnect_shopify(uuid), private.shopify_job_secret(uuid, text),
  private.save_shopify_token(uuid, uuid, text), public.shopify_org_by_shop(text) from public, anon, authenticated, meravo_worker;
grant execute on function private.begin_shopify_connection(uuid, text, text), public.begin_shopify_connection(uuid, text, text),
  private.complete_shopify_connection(text, text, text), public.complete_shopify_connection(text, text, text),
  private.disconnect_shopify(uuid), public.disconnect_shopify(uuid) to authenticated;
grant execute on function private.shopify_job_secret(uuid, text), private.save_shopify_token(uuid, uuid, text), public.shopify_org_by_shop(text) to meravo_worker;

-- Vault objects aren't foreign keys: clear them when their rows go.
create function private.cleanup_shopify_vault()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'shopify_credentials' then delete from vault.secrets where id = old.secret_id;
  elsif old.code_secret is not null then delete from vault.secrets where id = old.code_secret; end if;
  return old;
end $$;
revoke all on function private.cleanup_shopify_vault() from public, anon, authenticated, meravo_worker;
create trigger shopify_credentials_cleanup after delete on private.shopify_credentials for each row execute function private.cleanup_shopify_vault();
create trigger shopify_attempts_cleanup after delete on private.shopify_oauth_attempts for each row execute function private.cleanup_shopify_vault();

-- ---------------------------------------------------------------------------
-- Products and stock from Shopify (kitchen writes; people read)
-- ---------------------------------------------------------------------------
create table public.shopify_variants (
  org_id              uuid not null references public.organizations (id) on delete cascade,
  variant_gid         text not null check (variant_gid ~ '^gid://shopify/ProductVariant/[0-9]+$'),
  product_gid         text not null check (product_gid ~ '^gid://shopify/Product/[0-9]+$'),
  product_title       text not null check (char_length(product_title) <= 300),
  variant_title       text check (variant_title is null or char_length(variant_title) <= 300),
  sku                 text check (sku is null or char_length(sku) <= 200),
  price               numeric(12, 2),
  inventory_quantity  integer,
  product_status      text check (product_status is null or char_length(product_status) <= 20),
  meravo_product_id   uuid,
  synced_at           timestamptz not null default now(),
  primary key (org_id, variant_gid),
  foreign key (meravo_product_id, org_id) references public.products (id, org_id) on delete set null (meravo_product_id)
);
create index shopify_variants_product_idx on public.shopify_variants (org_id, meravo_product_id);
alter table public.shopify_variants enable row level security;
revoke all on public.shopify_variants from public, anon, authenticated, meravo_worker;
grant select on public.shopify_variants to authenticated, meravo_worker;
grant insert, update on public.shopify_variants to meravo_worker;
create policy "members read shopify variants" on public.shopify_variants for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its shopify variants" on public.shopify_variants for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen adds its shopify variants" on public.shopify_variants for insert to meravo_worker with check (org_id = (select private.worker_org()));
create policy "kitchen updates its shopify variants" on public.shopify_variants for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

-- Kitchen: the shop uninstalled the app (or asked for erasure): forget the token, keep nothing usable.
create function private.shopify_forget(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'shopify', 0));
  delete from private.shopify_credentials where org_id = p_org;
  delete from private.shopify_oauth_attempts where org_id = p_org;
  update public.shopify_connections set status = 'disconnected', active_attempt = null, scopes = null,
    error = 'The Meravo app was removed from your Shopify store.', updated_at = now() where org_id = p_org;
end $$;
revoke all on function private.shopify_forget(uuid) from public, anon, authenticated, meravo_worker;
grant execute on function private.shopify_forget(uuid) to meravo_worker;
