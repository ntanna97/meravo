-- Step 29: competitor teardowns. A brand lists rival TikTok accounts; Meravo collects their public videos
-- (Apify "profiles"), then breaks down their most-engaging videos and compares them with the brand's own best.
-- * brand_competitors: per brand, private (which rivals a brand watches is never shared).
-- * content_collections.query_type 'profile' + competitor_id; teardown_runs/creative_teardowns.competitor_id.

create table public.brand_competitors (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  handle      text not null check (handle ~ '^[A-Za-z0-9._]{2,24}$'),
  active      boolean not null default true,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, handle),
  unique (id, org_id)
);
alter table public.brand_competitors enable row level security;
create policy "members read competitors" on public.brand_competitors
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add competitors" on public.brand_competitors
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members change competitors" on public.brand_competitors
  for update to authenticated using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand competitors" on public.brand_competitors
  for select to meravo_worker using (org_id = (select private.worker_org()));
revoke all on public.brand_competitors from anon, authenticated, meravo_worker;
grant select on public.brand_competitors to authenticated, meravo_worker;
grant insert (org_id, name, handle) on public.brand_competitors to authenticated;
grant update (name, active) on public.brand_competitors to authenticated;
create trigger brand_competitors_audit after insert or update on public.brand_competitors
  for each row execute function private.write_audit_event();

alter table public.content_collections drop constraint content_collections_query_type_check;
alter table public.content_collections add constraint content_collections_query_type_check check (query_type in ('hashtag', 'keyword', 'profile'));
alter table public.content_collections add column competitor_id uuid;
alter table public.content_collections add constraint content_collections_competitor_fk
  foreign key (competitor_id, org_id) references public.brand_competitors (id, org_id) on delete set null (competitor_id);
grant insert (competitor_id) on public.content_collections to authenticated;

alter table public.teardown_runs add column competitor_id uuid;
alter table public.teardown_runs add constraint teardown_runs_competitor_fk
  foreign key (competitor_id, org_id) references public.brand_competitors (id, org_id) on delete set null (competitor_id);
grant insert (competitor_id) on public.teardown_runs to authenticated;

alter table public.creative_teardowns add column competitor_id uuid;
alter table public.creative_teardowns add constraint creative_teardowns_competitor_fk
  foreign key (competitor_id, org_id) references public.brand_competitors (id, org_id) on delete set null (competitor_id);
