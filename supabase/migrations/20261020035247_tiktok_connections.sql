-- TikTok connections: public metadata only; authorization codes and OAuth tokens
-- live in Vault. Only tenant-scoped jobs can decrypt them. No service-role client.
create extension if not exists supabase_vault with schema vault;

create table public.tiktok_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  capability text not null check (capability in ('shop','ads','organic','affiliate')),
  status text not null default 'disconnected' check (status in ('checking','connected','needs_attention','disconnected')),
  account_names text[] not null default '{}',
  checked_at timestamptz,
  error_code text check (error_code in ('permission','authorization','unavailable','no_accounts')),
  unique (org_id, capability)
);
create table public.tiktok_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('shop','ads','organic')),
  active_attempt uuid,
  connected_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (org_id, provider)
);
create table private.tiktok_oauth_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('shop','ads','organic')),
  user_id uuid not null references auth.users(id) on delete cascade,
  state_hash text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default now() + interval '10 minutes',
  consumed_at timestamptz,
  code_secret uuid,
  created_at timestamptz not null default now()
);
create index tiktok_attempts_org_idx on private.tiktok_oauth_attempts(org_id, provider);
create table private.tiktok_credentials (
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('shop','ads','organic')),
  secret_id uuid not null,
  attempt_id uuid not null,
  primary key (org_id, provider)
);
-- These private tables have no direct client/worker privileges. Narrow functions
-- below guard every access; RLS remains enabled as defense in depth.
alter table private.tiktok_oauth_attempts enable row level security;
alter table private.tiktok_credentials enable row level security;
create policy "no direct client attempts" on private.tiktok_oauth_attempts for all to authenticated using (false) with check (false);
create policy "scoped worker attempts" on private.tiktok_oauth_attempts for all to meravo_worker using (org_id=(select private.worker_org())) with check (org_id=(select private.worker_org()));
create policy "no direct client credentials" on private.tiktok_credentials for all to authenticated using (false) with check (false);
create policy "scoped worker credentials" on private.tiktok_credentials for all to meravo_worker using (org_id=(select private.worker_org())) with check (org_id=(select private.worker_org()));
revoke all on private.tiktok_oauth_attempts, private.tiktok_credentials from public, anon, authenticated, meravo_worker;
alter table public.tiktok_connections enable row level security;
alter table public.tiktok_grants enable row level security;
revoke all on public.tiktok_connections, public.tiktok_grants from public, anon, authenticated, meravo_worker;
grant select on public.tiktok_connections, public.tiktok_grants to authenticated;
grant select, insert, update on public.tiktok_connections, public.tiktok_grants to meravo_worker;
create policy "members read connection metadata" on public.tiktok_connections for select to authenticated using ((select private.is_member(org_id)));
create policy "owners read connection grants" on public.tiktok_grants for select to authenticated using ((select private.is_owner(org_id)));
create policy "kitchen connection metadata" on public.tiktok_connections for all to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
create policy "kitchen connection grants" on public.tiktok_grants for all to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
create trigger tiktok_connections_audit after insert or update on public.tiktok_connections for each row execute function private.write_audit_event();
create trigger tiktok_grants_audit after insert or update on public.tiktok_grants for each row execute function private.write_audit_event();

-- Privilege boundary: owner can start approval and submit a single-use code,
-- but cannot write tokens, accounts, connected status, or read any secret.
create function private.begin_tiktok_connection(p_org uuid, p_provider text, p_state_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode='42501'; end if;
  if p_provider not in ('shop','ads','organic') or p_state_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid connection'; end if;
  -- Serialize starts/disconnects/jobs on the same grant, including first insertion.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || p_provider, 0));
  -- Discard old codes and attempts for this provider; no unbounded pending history.
  delete from vault.secrets where id in (select code_secret from private.tiktok_oauth_attempts where org_id=p_org and provider=p_provider);
  delete from private.tiktok_oauth_attempts where org_id=p_org and provider=p_provider;
  insert into private.tiktok_oauth_attempts(org_id,provider,user_id,state_hash) values(p_org,p_provider,auth.uid(),p_state_hash) returning id into aid;
  insert into public.tiktok_grants(org_id,provider,active_attempt,connected_by) values(p_org,p_provider,aid,auth.uid())
    on conflict(org_id,provider) do update set active_attempt=excluded.active_attempt, connected_by=excluded.connected_by, updated_at=now();
  return aid;
end $$;
create function public.begin_tiktok_connection(p_org uuid,p_provider text,p_state_hash text)
returns uuid language sql security invoker set search_path='' as $$ select private.begin_tiktok_connection(p_org,p_provider,p_state_hash) $$;

create function private.complete_tiktok_connection(p_provider text,p_state_hash text,p_code text)
returns table(attempt_id uuid,org_id uuid) language plpgsql security definer set search_path='' as $$
declare a private.tiktok_oauth_attempts%rowtype;
begin
  select * into a from private.tiktok_oauth_attempts where state_hash=p_state_hash and provider=p_provider and user_id=auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || p_provider, 0));
  select * into a from private.tiktok_oauth_attempts where id=a.id for update;
  if a.id is null or a.consumed_at is not null or a.expires_at <= now() or not exists(select 1 from public.tiktok_grants g where g.org_id=a.org_id and g.provider=p_provider and g.active_attempt=a.id) then raise exception 'Approval expired'; end if;
  if p_code is null or length(p_code) not between 1 and 4096 then raise exception 'Invalid code'; end if;
  update private.tiktok_oauth_attempts set consumed_at=now(), code_secret=vault.create_secret(p_code) where id=a.id;
  insert into public.tiktok_connections(org_id,capability,status)
    select a.org_id,c,'checking' from unnest(case when p_provider='shop' then array['shop','affiliate'] else array[p_provider] end) c
    on conflict(org_id,capability) do update set status='checking', error_code=null;
  return query select a.id,a.org_id;
end $$;
create function public.complete_tiktok_connection(p_provider text,p_state_hash text,p_code text)
returns table(attempt_id uuid,org_id uuid) language sql security invoker set search_path='' as $$ select * from private.complete_tiktok_connection(p_provider,p_state_hash,p_code) $$;

create function private.disconnect_tiktok_connection(p_org uuid,p_provider text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode='42501'; end if;
  if p_provider not in ('shop','ads','organic') then raise exception 'Invalid provider'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || p_provider, 0));
  delete from vault.secrets where id in (select secret_id from private.tiktok_credentials where org_id=p_org and provider=p_provider);
  delete from private.tiktok_credentials where org_id=p_org and provider=p_provider;
  delete from vault.secrets where id in (select code_secret from private.tiktok_oauth_attempts where org_id=p_org and provider=p_provider);
  delete from private.tiktok_oauth_attempts where org_id=p_org and provider=p_provider;
  update public.tiktok_grants set active_attempt=null,updated_at=now() where org_id=p_org and provider=p_provider;
  update public.tiktok_connections set status='disconnected',account_names='{}',checked_at=null,error_code=null
    where org_id=p_org and capability=any(case when p_provider='shop' then array['shop','affiliate'] else array[p_provider] end);
end $$;
create function public.disconnect_tiktok_connection(p_org uuid,p_provider text)
returns void language sql security invoker set search_path='' as $$ select private.disconnect_tiktok_connection(p_org,p_provider) $$;

-- Only jobs decrypt. They must hold the per-org/provider advisory lock while
-- using these functions, to serialize reconnect/refresh/disconnect races.
create function private.tiktok_job_secret(p_org uuid,p_provider text,p_attempt uuid,p_kind text)
returns text language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
  if current_setting('role',true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode='42501'; end if;
  if not exists(select 1 from public.tiktok_grants g where g.org_id=p_org and g.provider=p_provider and g.active_attempt=p_attempt) then return null; end if;
  if p_kind='code' then
    select code_secret into sid from private.tiktok_oauth_attempts a where a.id=p_attempt and a.org_id=p_org and a.provider=p_provider and a.expires_at > now() and a.consumed_at is not null
      and exists(select 1 from public.memberships m where m.org_id=p_org and m.user_id=a.user_id and m.role='owner');
  elsif p_kind='token' then
    select secret_id into sid from private.tiktok_credentials where org_id=p_org and provider=p_provider and attempt_id=p_attempt;
  else raise exception 'Invalid kind'; end if;
  return (select decrypted_secret from vault.decrypted_secrets where id=sid);
end $$;
create function private.save_tiktok_token(p_org uuid,p_provider text,p_attempt uuid,p_token text)
returns void language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
  if current_setting('role',true) <> 'meravo_worker' or private.worker_org() is distinct from p_org then raise exception 'Worker scope required' using errcode='42501'; end if;
  if not exists(select 1 from public.tiktok_grants g where g.org_id=p_org and g.provider=p_provider and g.active_attempt=p_attempt) then raise exception 'Stale approval'; end if;
  select secret_id into sid from private.tiktok_credentials where org_id=p_org and provider=p_provider;
  if sid is null then
    sid := vault.create_secret(p_token);
    insert into private.tiktok_credentials(org_id,provider,secret_id,attempt_id) values(p_org,p_provider,sid,p_attempt);
  else
    perform vault.update_secret(sid,p_token);
    update private.tiktok_credentials set attempt_id=p_attempt where org_id=p_org and provider=p_provider;
  end if;
  delete from vault.secrets where id in (select code_secret from private.tiktok_oauth_attempts where id=p_attempt and org_id=p_org);
  update private.tiktok_oauth_attempts set code_secret=null where id=p_attempt and org_id=p_org;
end $$;
revoke all on function private.begin_tiktok_connection(uuid,text,text), public.begin_tiktok_connection(uuid,text,text), private.complete_tiktok_connection(text,text,text), public.complete_tiktok_connection(text,text,text), private.disconnect_tiktok_connection(uuid,text), public.disconnect_tiktok_connection(uuid,text), private.tiktok_job_secret(uuid,text,uuid,text), private.save_tiktok_token(uuid,text,uuid,text) from public,anon,authenticated,meravo_worker;
grant execute on function private.begin_tiktok_connection(uuid,text,text), public.begin_tiktok_connection(uuid,text,text), private.complete_tiktok_connection(text,text,text), public.complete_tiktok_connection(text,text,text), private.disconnect_tiktok_connection(uuid,text), public.disconnect_tiktok_connection(uuid,text) to authenticated;
grant execute on function private.tiktok_job_secret(uuid,text,uuid,text), private.save_tiktok_token(uuid,text,uuid,text) to meravo_worker;
-- Neither authenticated nor the worker gets general Vault access.

create function private.request_tiktok_check(p_org uuid,p_provider text)
returns uuid language plpgsql security definer set search_path='' as $$
declare g public.tiktok_grants%rowtype;
begin
  if auth.uid() is null or not private.is_owner(p_org) then raise exception 'Brand owner required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text || p_provider, 0));
  select * into g from public.tiktok_grants where org_id=p_org and provider=p_provider for update;
  if g.active_attempt is null then raise exception 'Reconnect required'; end if;
  if g.updated_at > now() - interval '30 seconds' then raise exception 'Please wait before checking again'; end if;
  update public.tiktok_grants set updated_at=now() where id=g.id;
  update public.tiktok_connections set status='checking',error_code=null
    where org_id=p_org and capability=any(case when p_provider='shop' then array['shop','affiliate'] else array[p_provider] end);
  return g.active_attempt;
end $$;
create function public.request_tiktok_check(p_org uuid,p_provider text)
returns uuid language sql security invoker set search_path='' as $$ select private.request_tiktok_check(p_org,p_provider) $$;
revoke all on function private.request_tiktok_check(uuid,text),public.request_tiktok_check(uuid,text) from public,anon,authenticated,meravo_worker;
grant execute on function private.request_tiktok_check(uuid,text),public.request_tiktok_check(uuid,text) to authenticated;

-- Vault objects are not foreign keys: explicitly clear them on organization deletion.
create function private.cleanup_tiktok_vault()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='tiktok_credentials' then delete from vault.secrets where id=old.secret_id;
  else delete from vault.secrets where id=old.code_secret; end if;
  return old;
end $$;
revoke all on function private.cleanup_tiktok_vault() from public,anon,authenticated,meravo_worker;
create trigger tiktok_credentials_cleanup after delete on private.tiktok_credentials for each row execute function private.cleanup_tiktok_vault();
create trigger tiktok_attempts_cleanup after delete on private.tiktok_oauth_attempts for each row execute function private.cleanup_tiktok_vault();
