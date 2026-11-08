-- Ad platform connections (Google Ads + Google Analytics, Meta, LinkedIn, Reddit) feeding the Skills.
-- Same design as Shopify (Step 38): people only start / finish / disconnect / pick accounts through narrow
-- owner-only functions; the one-time code and the tokens live in Vault; only the brand's own kitchen
-- (meravo_worker scoped by withOrg) can read or save them. The daily sync writes report rows into
-- skill_datasets with source 'sync' (one row per feed × provider), which the Skills read like an upload.
-- Every connection is switched off until Meravo's developer app for that platform is approved and its
-- keys are set (see docs/integrations/*.md).

create extension if not exists supabase_vault with schema vault;

create table public.ad_connections (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  provider       text not null check (provider in ('google', 'meta', 'linkedin', 'reddit')),
  status         text not null default 'disconnected' check (status in ('checking', 'connected', 'needs_attention', 'disconnected')),
  account_label  text check (account_label is null or char_length(account_label) <= 200),
  -- What the approved login can reach, filled by the kitchen: [{ "id": "ads:1234567890", "name": "...", "kind": "ads" }].
  accounts       jsonb not null default '[]'::jsonb check (jsonb_typeof(accounts) = 'array' and jsonb_array_length(accounts) <= 200),
  -- Which of those the owner chose (at most one per kind), e.g. {"ads:1234567890","ga4:987654"}.
  selected       text[] not null default '{}' check (cardinality(selected) <= 4),
  scopes         text check (scopes is null or char_length(scopes) <= 500),
  active_attempt uuid,
  connected_by   uuid references auth.users (id) on delete set null,
  error          text check (error is null or char_length(error) <= 300),
  checked_at     timestamptz,
  synced_at      timestamptz,
  sync_status    text check (sync_status is null or sync_status in ('running', 'done', 'failed')),
  sync_note      text check (sync_note is null or char_length(sync_note) <= 500),
  token_expires_at timestamptz,
  updated_at     timestamptz not null default now(),
  unique (org_id, provider)
);

create table private.ad_oauth_attempts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  provider     text not null check (provider in ('google', 'meta', 'linkedin', 'reddit')),
  user_id      uuid not null references auth.users (id) on delete cascade,
  state_hash   text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  consumed_at  timestamptz,
  code_secret  uuid,
  created_at   timestamptz not null default now()
);
create table private.ad_credentials (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  provider    text not null check (provider in ('google', 'meta', 'linkedin', 'reddit')),
  secret_id   uuid not null,
  attempt_id  uuid not null,
  primary key (org_id, provider)
);
alter table private.ad_oauth_attempts enable row level security;
alter table private.ad_credentials enable row level security;
create policy "no direct client attempts" on private.ad_oauth_attempts for all to authenticated using (false) with check (false);
create policy "no direct client credentials" on private.ad_credentials for all to authenticated using (false) with check (false);
revoke all on private.ad_oauth_attempts, private.ad_credentials from public, anon, authenticated, meravo_worker;

alter table public.ad_connections enable row level security;
revoke all on public.ad_connections from public, anon, authenticated, meravo_worker;
grant select (id, org_id, provider, status, account_label, accounts, selected, scopes, error, checked_at, synced_at, sync_status, sync_note, token_expires_at, updated_at)
  on public.ad_connections to authenticated;
grant select on public.ad_connections to meravo_worker;
grant update (status, account_label, accounts, selected, scopes, error, checked_at, synced_at, sync_status, sync_note, token_expires_at, updated_at)
  on public.ad_connections to meravo_worker;
create policy "members read ad connections" on public.ad_connections for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its ad connections" on public.ad_connections for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its ad connections" on public.ad_connections for update to meravo_worker
  using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
create trigger ad_connections_audit after insert or update on public.ad_connections for each row execute function private.write_audit_event();

-- The kitchen may only keep "selected" to accounts it actually found (and at most one per kind).
create function private.check_ad_selection()
returns trigger language plpgsql set search_path = '' as $$
declare s text; kinds text[] := '{}';
begin
  foreach s in array new.selected loop
    if s !~ '^(ads|ga4|meta|li|rd):[A-Za-z0-9_:.\-]{1,80}$' then raise exception 'Invalid account id'; end if;
    if not exists (select 1 from jsonb_array_elements(new.accounts) a where a->>'id' = s) then raise exception 'Unknown account'; end if;
    if split_part(s, ':', 1) = any(kinds) then raise exception 'One account per kind'; end if;
    kinds := kinds || split_part(s, ':', 1);
  end loop;
  return new;
end $$;
create trigger ad_connections_selection before insert or update on public.ad_connections
  for each row execute function private.check_ad_selection();

-- ---------------------------------------------------------------------------
-- Owner actions (website, as the signed-in owner)
-- ---------------------------------------------------------------------------
create function private.begin_ad_connection(p_org uuid, p_provider text, p_state_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode = '42501'; end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.is_demo) then
    raise exception 'This is the demo brand, so connections are switched off.' using errcode = 'P0D01';
  end if;
  if p_provider not in ('google', 'meta', 'linkedin', 'reddit') or p_state_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid connection'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'ads-' || p_provider, 0));
  delete from private.ad_oauth_attempts t where t.org_id = p_org and t.provider = p_provider and t.consumed_at is null;
  insert into private.ad_oauth_attempts (org_id, provider, user_id, state_hash) values (p_org, p_provider, auth.uid(), p_state_hash) returning id into aid;
  insert into public.ad_connections (org_id, provider, connected_by) values (p_org, p_provider, auth.uid())
    on conflict (org_id, provider) do nothing;
  return aid;
end $$;
create function public.begin_ad_connection(p_org uuid, p_provider text, p_state_hash text)
returns uuid language sql security invoker set search_path = '' as $$ select private.begin_ad_connection(p_org, p_provider, p_state_hash) $$;

-- The platform sent the owner back with a one-time code: keep it in Vault and make this attempt the active one.
create function private.complete_ad_connection(p_state_hash text, p_provider text, p_code text)
returns table (attempt_id uuid, org_id uuid) language plpgsql security definer set search_path = '' as $$
declare a private.ad_oauth_attempts%rowtype;
begin
  select * into a from private.ad_oauth_attempts t where t.state_hash = p_state_hash and t.user_id = auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || 'ads-' || a.provider, 0));
  select * into a from private.ad_oauth_attempts t where t.id = a.id for update;
  if a.consumed_at is not null or a.expires_at <= now() or a.provider <> p_provider then raise exception 'Approval expired'; end if;
  if p_code is null or length(p_code) not between 1 and 2048 then raise exception 'Invalid code'; end if;
  update private.ad_oauth_attempts t set consumed_at = now(), code_secret = vault.create_secret(p_code) where t.id = a.id;
  -- Older finished attempts (and their codes) for this provider are no longer needed.
  delete from private.ad_oauth_attempts t where t.org_id = a.org_id and t.provider = a.provider and t.id <> a.id;
  update public.ad_connections c set status = 'checking', active_attempt = a.id, connected_by = a.user_id, error = null, updated_at = now()
    where c.org_id = a.org_id and c.provider = a.provider;
  return query select a.id, a.org_id;
end $$;
create function public.complete_ad_connection(p_state_hash text, p_provider text, p_code text)
returns table (attempt_id uuid, org_id uuid) language sql security invoker set search_path = '' as $$ select * from private.complete_ad_connection(p_state_hash, p_provider, p_code) $$;

create function private.disconnect_ad_connection(p_org uuid, p_provider text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'ads-' || p_provider, 0));
  delete from private.ad_credentials c where c.org_id = p_org and c.provider = p_provider;
  delete from private.ad_oauth_attempts t where t.org_id = p_org and t.provider = p_provider;
  update public.ad_connections c set status = 'disconnected', active_attempt = null, error = null, scopes = null, accounts = '[]'::jsonb,
    selected = '{}', sync_status = null, sync_note = null, token_expires_at = null, updated_at = now()
    where c.org_id = p_org and c.provider = p_provider;
end $$;
create function public.disconnect_ad_connection(p_org uuid, p_provider text)
returns void language sql security invoker set search_path = '' as $$ select private.disconnect_ad_connection(p_org, p_provider) $$;

-- The owner picks which ad account / Analytics property to pull (must be one the login can reach).
create function private.choose_ad_accounts(p_org uuid, p_provider text, p_selected text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode = '42501'; end if;
  update public.ad_connections c set selected = coalesce(p_selected, '{}'), updated_at = now()
    where c.org_id = p_org and c.provider = p_provider and c.status in ('connected', 'needs_attention');
  if not found then raise exception 'Connect first'; end if;
end $$;
create function public.choose_ad_accounts(p_org uuid, p_provider text, p_selected text[])
returns void language sql security invoker set search_path = '' as $$ select private.choose_ad_accounts(p_org, p_provider, p_selected) $$;

-- ---------------------------------------------------------------------------
-- Kitchen-only token access (scoped to the brand the job declared)
-- ---------------------------------------------------------------------------
create function private.ad_job_secret(p_org uuid, p_provider text, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  if p_kind = 'code' then
    select a.code_secret into sid from private.ad_oauth_attempts a
      join public.ad_connections c on c.org_id = a.org_id and c.provider = a.provider and c.active_attempt = a.id
      where a.org_id = p_org and a.provider = p_provider and a.consumed_at is not null and a.expires_at > now();
  elsif p_kind = 'token' then
    select cr.secret_id into sid from private.ad_credentials cr
      join public.ad_connections c on c.org_id = cr.org_id and c.provider = cr.provider and c.active_attempt = cr.attempt_id
      where cr.org_id = p_org and cr.provider = p_provider;
  else raise exception 'Invalid kind'; end if;
  return (select decrypted_secret from vault.decrypted_secrets where id = sid);
end $$;

create function private.save_ad_token(p_org uuid, p_provider text, p_attempt uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  if not exists (select 1 from public.ad_connections c where c.org_id = p_org and c.provider = p_provider and c.active_attempt = p_attempt) then raise exception 'Stale approval'; end if;
  if p_token is null or length(p_token) not between 10 and 8000 then raise exception 'Invalid token'; end if;
  select secret_id into sid from private.ad_credentials where org_id = p_org and provider = p_provider;
  if sid is null then
    sid := vault.create_secret(p_token);
    insert into private.ad_credentials (org_id, provider, secret_id, attempt_id) values (p_org, p_provider, sid, p_attempt);
  else
    perform vault.update_secret(sid, p_token);
    update private.ad_credentials set attempt_id = p_attempt where org_id = p_org and provider = p_provider;
  end if;
  delete from vault.secrets where id in (select code_secret from private.ad_oauth_attempts where id = p_attempt and code_secret is not null);
  update private.ad_oauth_attempts set code_secret = null where id = p_attempt;
end $$;

-- The platform revoked access (or the token can't be refreshed): forget it and ask the owner to reconnect.
create function private.ad_forget(p_org uuid, p_provider text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || 'ads-' || p_provider, 0));
  delete from private.ad_credentials c where c.org_id = p_org and c.provider = p_provider;
  delete from private.ad_oauth_attempts t where t.org_id = p_org and t.provider = p_provider;
  update public.ad_connections c set status = 'needs_attention', active_attempt = null, token_expires_at = null,
    error = left(coalesce(p_reason, 'Access was removed. Connect again.'), 300), updated_at = now()
    where c.org_id = p_org and c.provider = p_provider;
end $$;

-- Daily schedule: every connected (brand, platform) pair, demo excluded (kitchen only, no brand declared yet).
create function public.ad_sync_due()
returns table (org_id uuid, provider text) language sql stable security definer set search_path = '' as $$
  select c.org_id, c.provider from public.ad_connections c
  join public.organizations o on o.id = c.org_id
  where c.status = 'connected' and c.active_attempt is not null and cardinality(c.selected) > 0 and not o.is_demo;
$$;

revoke all on function private.begin_ad_connection(uuid, text, text), public.begin_ad_connection(uuid, text, text),
  private.complete_ad_connection(text, text, text), public.complete_ad_connection(text, text, text),
  private.disconnect_ad_connection(uuid, text), public.disconnect_ad_connection(uuid, text),
  private.choose_ad_accounts(uuid, text, text[]), public.choose_ad_accounts(uuid, text, text[]),
  private.ad_job_secret(uuid, text, text), private.save_ad_token(uuid, text, uuid, text),
  private.ad_forget(uuid, text, text), public.ad_sync_due(), private.check_ad_selection()
  from public, anon, authenticated, meravo_worker;
grant execute on function private.begin_ad_connection(uuid, text, text), public.begin_ad_connection(uuid, text, text),
  private.complete_ad_connection(text, text, text), public.complete_ad_connection(text, text, text),
  private.disconnect_ad_connection(uuid, text), public.disconnect_ad_connection(uuid, text),
  private.choose_ad_accounts(uuid, text, text[]), public.choose_ad_accounts(uuid, text, text[]) to authenticated;
grant execute on function private.ad_job_secret(uuid, text, text), private.save_ad_token(uuid, text, uuid, text),
  private.ad_forget(uuid, text, text), public.ad_sync_due() to meravo_worker;

-- Vault objects aren't foreign keys: clear them when their rows go.
create function private.cleanup_ad_vault()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'ad_credentials' then delete from vault.secrets where id = old.secret_id;
  elsif old.code_secret is not null then delete from vault.secrets where id = old.code_secret; end if;
  return old;
end $$;
revoke all on function private.cleanup_ad_vault() from public, anon, authenticated, meravo_worker;
create trigger ad_credentials_cleanup after delete on private.ad_credentials for each row execute function private.cleanup_ad_vault();
create trigger ad_attempts_cleanup after delete on private.ad_oauth_attempts for each row execute function private.cleanup_ad_vault();

-- ---------------------------------------------------------------------------
-- Synced report rows go into skill_datasets (source 'sync', one row per feed × provider)
-- ---------------------------------------------------------------------------
alter table public.skill_datasets add column provider text check (provider is null or provider in ('google', 'meta', 'linkedin', 'reddit'));
alter table public.skill_datasets drop constraint skill_datasets_source_check;
alter table public.skill_datasets add constraint skill_datasets_source_check check (source in ('upload', 'sample', 'sync'));
alter table public.skill_datasets drop constraint skill_datasets_check;
alter table public.skill_datasets add constraint skill_datasets_check check (
  (source = 'sample' and row_count = 0 and provider is null)
  or (source = 'upload' and row_count > 0 and provider is null)
  -- A sync may legitimately find nothing (e.g. no Reddit spend this quarter): zero rows is allowed.
  or (source = 'sync' and provider is not null));
create index skill_datasets_sync on public.skill_datasets (org_id, feed, provider, created_at desc) where source = 'sync';

-- People can't pretend a file came from a platform.
drop policy "members add skill datasets" on public.skill_datasets;
create policy "members add skill datasets" on public.skill_datasets
  for insert to authenticated with check ((select private.is_member(org_id)) and source in ('upload', 'sample'));
-- The kitchen adds synced reports for its own brand only.
create policy "kitchen adds synced skill datasets" on public.skill_datasets
  for insert to meravo_worker with check (org_id = (select private.worker_org()) and source = 'sync' and provider is not null);
grant insert on public.skill_datasets to meravo_worker;

-- Keep storage small: after each sync the kitchen drops older synced copies (keeps the newest 2 per feed × platform).
create function private.prune_skill_syncs(p_org uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if current_setting('role', true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode = '42501'; end if;
  with ranked as (
    select id, row_number() over (partition by feed, provider order by created_at desc) as rn
    from public.skill_datasets where org_id = p_org and source = 'sync')
  delete from public.skill_datasets d using ranked r where d.id = r.id and r.rn > 2;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.prune_skill_syncs(uuid) from public, anon, authenticated, meravo_worker;
grant execute on function private.prune_skill_syncs(uuid) to meravo_worker;
