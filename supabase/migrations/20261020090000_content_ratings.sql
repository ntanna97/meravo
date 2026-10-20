-- Step 28: expert rating feed. Owners and named reviewers watch a brand's TikTok videos one by one (blind:
-- no views or sales shown) and rate them quickly; every few cards they compare two videos.
-- content_ratings is APPEND-ONLY (newest score per rater + video wins). Private per brand.

create table public.content_ratings (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,
  org_id          uuid not null references public.organizations (id) on delete cascade,
  rater_id        uuid not null default auth.uid(),
  kind            text not null check (kind in ('score', 'pair')),
  tiktok_id       text not null check (tiktok_id ~ '^\d{15,22}$'),
  other_tiktok_id text check (other_tiktok_id is null or other_tiktok_id ~ '^\d{15,22}$'),
  would_sell      smallint check (would_sell between 1 and 5),
  hook            smallint check (hook between 1 and 5),
  flags           text[] not null default '{}' check (flags <@ array['medical_claim', 'off_brand', 'low_quality', 'not_relevant', 'misleading']),
  winner          text check (winner in ('a', 'b', 'tie')),
  created_at      timestamptz not null default now(),
  check (
    (kind = 'score' and would_sell is not null and other_tiktok_id is null and winner is null)
    or (kind = 'pair' and other_tiktok_id is not null and other_tiktok_id <> tiktok_id and winner is not null and would_sell is null and hook is null)
  )
);
create index content_ratings_org_video_idx on public.content_ratings (org_id, tiktok_id);
create index content_ratings_org_rater_idx on public.content_ratings (org_id, rater_id);

-- Only owners and active reviewers rate, only videos this brand actually has (library or TikTok Shop export),
-- and the rater/time are stamped by the database. Membership is checked first so nothing leaks to other brands.
create or replace function private.check_content_rating()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  known integer;
begin
  if (select auth.uid()) is null or not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not (private.is_owner(new.org_id) or private.is_reviewer(new.org_id)) then
    raise exception 'Only the brand''s owners and reviewers can rate videos.' using errcode = 'insufficient_privilege';
  end if;
  select count(distinct x.id) into known from (
    select v.external_id as id from public.content_collection_items i join public.content_videos v on v.id = i.video_id
      where i.org_id = new.org_id and v.external_id in (new.tiktok_id, coalesce(new.other_tiktok_id, new.tiktok_id))
    union
    select s.tiktok_id from public.shop_videos s
      where s.org_id = new.org_id and s.tiktok_id in (new.tiktok_id, coalesce(new.other_tiktok_id, new.tiktok_id))
  ) x;
  if known < (case when new.other_tiktok_id is null then 1 else 2 end) then
    raise exception 'That video isn''t in this brand''s videos.' using errcode = 'check_violation';
  end if;
  new.rater_id := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
create trigger content_ratings_check before insert on public.content_ratings
  for each row execute function private.check_content_rating();

alter table public.content_ratings enable row level security;
create policy "members read ratings" on public.content_ratings
  for select to authenticated using ((select private.is_member(org_id)));
create policy "owners and reviewers rate" on public.content_ratings
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand ratings" on public.content_ratings
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.content_ratings from anon, authenticated, meravo_worker;
grant select on public.content_ratings to authenticated, meravo_worker;
grant insert (org_id, kind, tiktok_id, other_tiktok_id, would_sell, hook, flags, winner) on public.content_ratings to authenticated;
