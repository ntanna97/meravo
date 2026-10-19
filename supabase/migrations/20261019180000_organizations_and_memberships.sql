-- Step 3: brands (organizations) and who belongs to them (memberships).
-- Every brand is one "tenant". organizations.id IS the org_id used everywhere else.

-- Private schema: helper functions that the public API must never expose.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 120),
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index memberships_user_id_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- Helper: "is the signed-in person a member of this org?"
-- security definer so policies on memberships don't call themselves forever.
-- ---------------------------------------------------------------------------
create or replace function private.is_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security: the locks
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.memberships   enable row level security;

-- Signed-in people see only brands they belong to.
create policy "members can read their organizations"
  on public.organizations for select to authenticated
  using ((select private.is_member(id)));

-- Signed-in people see only memberships of brands they belong to.
create policy "members can read memberships of their organizations"
  on public.memberships for select to authenticated
  using ((select private.is_member(org_id)));

-- No insert/update/delete policies: nobody writes these tables directly.
-- Creating a brand goes through create_organization() below.
revoke all on public.organizations, public.memberships from anon;
revoke insert, update, delete on public.organizations, public.memberships from authenticated;
grant select on public.organizations, public.memberships to authenticated;

-- ---------------------------------------------------------------------------
-- Create a brand and make the caller its owner, in one step.
-- Intentionally callable by signed-in users (Supabase advisor 0029 warns about
-- this): it only ever acts for auth.uid() and refuses signed-out callers.
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller  uuid := (select auth.uid());
  new_org uuid;
begin
  if caller is null then
    raise exception 'You must be signed in to create a brand.' using errcode = '42501';
  end if;

  insert into public.organizations (name, created_by)
  values (trim(org_name), caller)
  returning id into new_org;

  insert into public.memberships (org_id, user_id, role)
  values (new_org, caller, 'owner');

  return new_org;
end;
$$;

revoke all on function public.create_organization(text) from public, anon;
grant execute on function public.create_organization(text) to authenticated;
