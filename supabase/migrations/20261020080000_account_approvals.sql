-- Step 27: new accounts need Neil's approval before they can create or open a brand.
-- * account_approvals: one row per signed-up (non-anonymous) person, created automatically at sign-up.
--   Platform-level table with no org_id (documented exception, like content_videos): it's about people, not brands.
-- * private.platform_admins: who can approve (Neil).
-- * create_organization() now requires an approved account. Demo visitors (anonymous) keep using join_demo().

create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.platform_admins enable row level security;
revoke all on private.platform_admins from public, anon, authenticated, meravo_worker;
insert into private.platform_admins (user_id) values ('1a0cf724-9634-4cbd-b7f3-b2f4aded72dd') on conflict do nothing;

create table public.account_approvals (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid
);
alter table public.account_approvals enable row level security;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

create or replace function private.is_approved()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select public.is_platform_admin())
      or exists (select 1 from public.account_approvals a where a.user_id = (select auth.uid()) and a.status = 'approved');
$$;
revoke all on function private.is_approved() from public, anon, meravo_worker;
grant execute on function private.is_approved() to authenticated;

create policy "people read their own approval" on public.account_approvals
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_platform_admin()));
revoke all on public.account_approvals from anon, authenticated, meravo_worker;
grant select on public.account_approvals to authenticated;

-- Every new real (non-anonymous) account starts as pending.
create or replace function private.request_account_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.is_anonymous, false) then return new; end if;
  insert into public.account_approvals (user_id, email) values (new.id, new.email) on conflict (user_id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created_request_approval after insert on auth.users
  for each row execute function private.request_account_approval();

-- Existing real accounts are approved.
insert into public.account_approvals (user_id, email, status, decided_at)
select id, email, 'approved', now() from auth.users where not coalesce(is_anonymous, false)
on conflict (user_id) do nothing;

-- Admin decision.
create or replace function public.decide_account(p_user uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select public.is_platform_admin()) then
    raise exception 'Only Meravo admins can approve accounts.' using errcode = '42501';
  end if;
  update public.account_approvals
  set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = (select auth.uid())
  where user_id = p_user;
  if not found then raise exception 'Unknown account.'; end if;
end;
$$;
revoke all on function public.decide_account(uuid, boolean) from public, anon;
grant execute on function public.decide_account(uuid, boolean) to authenticated;

-- Creating a brand needs an approved account.
create or replace function public.create_organization(org_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller  uuid := (select auth.uid());
  new_org uuid;
begin
  if caller is null then
    raise exception 'You must be signed in to create a brand.' using errcode = '42501';
  end if;
  if private.is_anonymous() then
    raise exception 'Demo visitors can''t create brands. Sign in with your email to create one.' using errcode = '42501';
  end if;
  if not private.is_approved() then
    raise exception 'Your account is waiting for approval.' using errcode = '42501';
  end if;
  insert into public.organizations (name, created_by) values (trim(org_name), caller) returning id into new_org;
  insert into public.memberships (org_id, user_id, role) values (new_org, caller, 'owner');
  return new_org;
end;
$$;
