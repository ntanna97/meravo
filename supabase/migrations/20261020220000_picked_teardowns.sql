-- Step 41: "Break this down" on any video the brand can see (Content library / Top content) or any kept
-- Top ad, up to 4 at a time. Picked breakdowns are saved as cohort 'picked': they never count as the brand's
-- own best sellers or weaker videos, so findings and weekly briefs are unchanged.

alter table public.teardown_runs add column kind text not null default 'auto' check (kind in ('auto', 'picked'));
alter table public.teardown_runs add column picked_videos uuid[] not null default '{}';
alter table public.teardown_runs add column picked_ads uuid[] not null default '{}';
alter table public.teardown_runs add constraint teardown_runs_picked_shape check (
  (kind = 'auto' and cardinality(picked_videos) = 0 and cardinality(picked_ads) = 0)
  or (kind = 'picked' and competitor_id is null and cardinality(picked_videos) + cardinality(picked_ads) between 1 and 4));
grant insert (kind, picked_videos, picked_ads) on public.teardown_runs to authenticated;

alter table public.creative_teardowns drop constraint creative_teardowns_cohort_check;
alter table public.creative_teardowns add constraint creative_teardowns_cohort_check check (cohort in ('top', 'weak', 'picked'));
alter table public.creative_teardowns drop constraint creative_teardowns_video_ref_check;
alter table public.creative_teardowns add constraint creative_teardowns_video_ref_check check (video_ref ~ '^(\d{15,22}|x[0-9a-f]{1,8}|a\d{5,25})$');
alter table public.creative_teardowns alter column tiktok_id drop not null;
alter table public.creative_teardowns add column ad_id uuid references public.top_ads (id) on delete set null;
alter table public.creative_teardowns add column video_id uuid references public.content_videos (id) on delete set null;
alter table public.creative_teardowns add constraint creative_teardowns_source check (tiktok_id is not null or ad_id is not null);

-- Picked items must be ones this brand can see: library videos its collections found, and Top ads its
-- collections found whose video is still kept.
create or replace function private.check_picked_run()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'picked' then return new; end if;
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    return new; -- RLS rejects it
  end if;
  if (select count(distinct v) from unnest(new.picked_videos) v) <> cardinality(new.picked_videos)
     or (select count(distinct a) from unnest(new.picked_ads) a) <> cardinality(new.picked_ads) then
    raise exception 'Each video can only be picked once.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(new.picked_videos) v where not exists (
       select 1 from public.content_collection_items i where i.org_id = new.org_id and i.video_id = v)) then
    raise exception 'Pick videos from your own Content library or Top content.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(new.picked_videos) v join public.content_videos cv on cv.id = v where coalesce(cv.is_slideshow, false)) then
    raise exception 'Slideshows can''t be broken down.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(new.picked_ads) a where not exists (
       select 1 from public.top_ad_items i join public.top_ads t on t.id = i.ad_id
       where i.org_id = new.org_id and i.ad_id = a and t.video_path is not null and t.kept_until > now())) then
    raise exception 'That ad''s video is no longer kept (ads are kept for 14 days).' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_picked_run() from public, anon, authenticated;
create trigger teardown_runs_check_picked before insert on public.teardown_runs
  for each row execute function private.check_picked_run();
