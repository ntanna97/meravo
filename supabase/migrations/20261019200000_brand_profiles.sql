-- Step 8: brand memory (PRD F1 inputs: positioning, audience, tone, prohibited messaging,
-- budget and channel priorities). One profile per brand; every change is diaried.

create table public.brand_profiles (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null unique references public.organizations (id) on delete cascade,
  positioning        text check (positioning is null or char_length(positioning) <= 1000),
  target_audience    text check (target_audience is null or char_length(target_audience) <= 1000),
  tone_of_voice      text check (tone_of_voice is null or char_length(tone_of_voice) <= 1000),
  banned_phrases     text[] not null default '{}'
                     check (cardinality(banned_phrases) <= 200),
  channel_priorities text[] not null default '{}'
                     check (channel_priorities <@ array['tiktok_shop', 'amazon', 'shopify_dtc', 'retail', 'other']::text[]),
  monthly_budget     text check (monthly_budget is null or monthly_budget in ('under_1k', '1k_5k', '5k_20k', '20k_plus', 'unsure')),
  notes              text check (notes is null or char_length(notes) <= 5000),
  updated_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Who last changed it is stamped by the database, not trusted from the form.
create or replace function private.stamp_updated_by()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

create trigger brand_profiles_stamp before insert or update on public.brand_profiles
  for each row execute function private.stamp_updated_by();
create trigger brand_profiles_touch before update on public.brand_profiles
  for each row execute function private.touch_updated_at();
create trigger brand_profiles_audit after insert or update or delete on public.brand_profiles
  for each row execute function private.write_audit_event();

alter table public.brand_profiles enable row level security;

-- Members: read, create and edit their brand's profile. No deleting.
create policy "members read brand profile" on public.brand_profiles
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members create brand profile" on public.brand_profiles
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members edit brand profile" on public.brand_profiles
  for update to authenticated
  using ((select private.is_member(org_id)))
  with check ((select private.is_member(org_id)));

-- Kitchen: read-only, its declared brand only (the AI will read brand memory).
create policy "kitchen reads its brand profile" on public.brand_profiles
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.brand_profiles from anon, authenticated, meravo_worker;
grant select, insert, update on public.brand_profiles to authenticated;
grant select on public.brand_profiles to meravo_worker;
