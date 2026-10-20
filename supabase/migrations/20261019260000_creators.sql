-- Step 16: creator shortlist + outreach (PRD F4 lite). Meravo never contacts anyone:
-- a brand approves a message, sends it itself, then records the stage here.
--
-- * creator_shortlists: a brand asks for matches for one APPROVED idea; the kitchen scores.
-- * brand_creators: the brand's own list of creators (public profile facts, from its library).
-- * creator_matches: kitchen-written scores + reasons + evidence videos per shortlist.
-- * creator_outreach_approvals: append-only approved message + brief per creator × product.
-- * creator_pipeline_events: append-only stage history (Found → … → Measured). "Invited"
--   needs an approved message and can only happen once per creator × product.

-- ---------------------------------------------------------------------------
create table public.creator_shortlists (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  product_id     uuid not null,
  hypothesis_id  uuid not null,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  status         text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  candidates     integer not null default 0,
  matched        integer not null default 0,
  error          text,
  run_id         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  completed_at   timestamptz,
  unique (id, org_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete cascade
);
create index creator_shortlists_org_idx on public.creator_shortlists (org_id, created_at desc);
create trigger creator_shortlists_touch before update on public.creator_shortlists
  for each row execute function private.touch_updated_at();

create or replace function private.check_creator_shortlist()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  latest text;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.creative_hypotheses h
                 where h.id = new.hypothesis_id and h.org_id = new.org_id and h.product_id = new.product_id and h.guard_status <> 'blocked') then
    raise exception 'That idea does not belong to this product.' using errcode = 'check_violation';
  end if;
  select d.decision into latest from public.hypothesis_decisions d where d.hypothesis_id = new.hypothesis_id order by d.seq desc limit 1;
  if latest is distinct from 'approve' then
    raise exception 'Approve the idea before finding creators for it.' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_creator_shortlist() from public, anon, authenticated;
create trigger creator_shortlists_check before insert on public.creator_shortlists
  for each row execute function private.check_creator_shortlist();

-- ---------------------------------------------------------------------------
create table public.brand_creators (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  platform        text not null default 'tiktok' check (platform in ('tiktok')),
  handle          text not null check (char_length(handle) between 1 and 100),
  display_name    text,
  followers       bigint,
  verified        boolean,
  is_seller       boolean,
  bio             text,
  source          text not null default 'apify_public' check (source in ('apify_public', 'manual')),
  first_found_at  timestamptz not null default now(),
  refreshed_at    timestamptz not null default now(),
  unique (org_id, platform, handle),
  unique (id, org_id)
);

-- ---------------------------------------------------------------------------
create table public.creator_matches (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  shortlist_id        uuid not null,
  creator_id          uuid not null,
  rank                integer not null check (rank between 1 and 100),
  score               integer not null check (score between 0 and 100),
  tier                text not null,
  reasons             jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  evidence_video_ids  uuid[] not null default '{}',
  median_er           numeric(10, 6),
  videos              integer not null default 0,
  created_at          timestamptz not null default now(),
  unique (shortlist_id, creator_id),
  foreign key (shortlist_id, org_id) references public.creator_shortlists (id, org_id) on delete cascade,
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade
);

-- ---------------------------------------------------------------------------
create table public.creator_outreach_approvals (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity unique,
  org_id         uuid not null,
  creator_id     uuid not null,
  product_id     uuid not null,
  hypothesis_id  uuid,
  message        text not null check (char_length(message) between 1 and 4000),
  brief          text not null check (char_length(brief) between 1 and 8000),
  approved_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete set null (hypothesis_id)
);
create index creator_outreach_latest_idx on public.creator_outreach_approvals (creator_id, product_id, seq desc);

-- ---------------------------------------------------------------------------
create table public.creator_pipeline_events (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity unique,
  org_id         uuid not null,
  creator_id     uuid not null,
  product_id     uuid not null,
  hypothesis_id  uuid,
  stage          text not null check (stage in ('found', 'reviewed', 'invited', 'accepted', 'sample_sent', 'posted', 'measured', 'declined')),
  note           text check (note is null or char_length(note) <= 1000),
  actor          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete set null (hypothesis_id)
);
create index creator_pipeline_latest_idx on public.creator_pipeline_events (creator_id, product_id, seq desc);

create or replace function private.check_outreach_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_outreach_approval() from public, anon, authenticated;
create trigger creator_outreach_check before insert on public.creator_outreach_approvals
  for each row execute function private.check_outreach_approval();
create trigger creator_outreach_audit after insert on public.creator_outreach_approvals
  for each row execute function private.write_audit_event();

create or replace function private.check_pipeline_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if new.stage = 'invited' then
    if not exists (select 1 from public.creator_outreach_approvals a
                   where a.creator_id = new.creator_id and a.product_id = new.product_id and a.org_id = new.org_id) then
      raise exception 'Approve a message for this creator before marking them invited.' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.creator_pipeline_events e
               where e.creator_id = new.creator_id and e.product_id = new.product_id and e.org_id = new.org_id
                 and e.stage in ('invited', 'accepted', 'sample_sent', 'posted', 'measured')) then
      raise exception 'This creator was already contacted about this product.' using errcode = 'check_violation';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_pipeline_event() from public, anon, authenticated;
create trigger creator_pipeline_check before insert on public.creator_pipeline_events
  for each row execute function private.check_pipeline_event();
create trigger creator_pipeline_audit after insert on public.creator_pipeline_events
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.creator_shortlists enable row level security;
alter table public.brand_creators enable row level security;
alter table public.creator_matches enable row level security;
alter table public.creator_outreach_approvals enable row level security;
alter table public.creator_pipeline_events enable row level security;

create policy "members read shortlists" on public.creator_shortlists
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request shortlists" on public.creator_shortlists
  for insert to authenticated with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand shortlists" on public.creator_shortlists
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand shortlists" on public.creator_shortlists
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read creators" on public.brand_creators
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand creators" on public.brand_creators
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen adds its brand creators" on public.brand_creators
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
create policy "kitchen refreshes its brand creators" on public.brand_creators
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read matches" on public.creator_matches
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand matches" on public.creator_matches
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand matches" on public.creator_matches
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read outreach" on public.creator_outreach_approvals
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members approve outreach" on public.creator_outreach_approvals
  for insert to authenticated with check ((select private.is_member(org_id)) and approved_by = (select auth.uid()));
create policy "kitchen reads its brand outreach" on public.creator_outreach_approvals
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read pipeline" on public.creator_pipeline_events
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members move pipeline" on public.creator_pipeline_events
  for insert to authenticated with check ((select private.is_member(org_id)) and actor = (select auth.uid()));
create policy "kitchen reads its brand pipeline" on public.creator_pipeline_events
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.creator_shortlists, public.brand_creators, public.creator_matches,
  public.creator_outreach_approvals, public.creator_pipeline_events from anon, authenticated, meravo_worker;

grant select on public.creator_shortlists to authenticated;
grant insert (org_id, product_id, hypothesis_id) on public.creator_shortlists to authenticated;
grant select on public.creator_shortlists to meravo_worker;
grant update (status, candidates, matched, error, run_id, completed_at) on public.creator_shortlists to meravo_worker;

grant select on public.brand_creators to authenticated;
grant select, insert on public.brand_creators to meravo_worker;
grant update (display_name, followers, verified, is_seller, bio, refreshed_at) on public.brand_creators to meravo_worker;

grant select on public.creator_matches to authenticated;
grant select, insert on public.creator_matches to meravo_worker;

grant select on public.creator_outreach_approvals to authenticated;
grant insert (org_id, creator_id, product_id, hypothesis_id, message, brief) on public.creator_outreach_approvals to authenticated;
grant select on public.creator_outreach_approvals to meravo_worker;

grant select on public.creator_pipeline_events to authenticated;
grant insert (org_id, creator_id, product_id, hypothesis_id, stage, note) on public.creator_pipeline_events to authenticated;
grant select on public.creator_pipeline_events to meravo_worker;
