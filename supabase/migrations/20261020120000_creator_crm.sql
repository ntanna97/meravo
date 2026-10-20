-- Step 31 (PRD F6, release 1): creator CRM foundation.
-- * creator_relationships: one record per brand × creator that lasts across campaigns (status, owner,
--   preferences the creator shared, restrictions, do-not-contact). Created automatically for every creator.
--   Only an owner can lift "do not contact".
-- * affiliate_campaigns: product + idea + offer terms (offered and maximum commission / fee) + sample budget.
-- * campaign_creators: who is in which campaign. Do-not-contact creators can't be added.
-- * Pipeline gets two stages from the PRD funnel: 'replied' and 'sample_delivered'; inviting a
--   do-not-contact creator is refused.
-- * creator_matches.breakdown: the six-part score (PRD 6.1).

-- ---------------------------------------------------------------------------
create table public.creator_relationships (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  creator_id    uuid not null,
  status        text not null default 'prospect' check (status in ('prospect', 'active', 'paused', 'do_not_contact')),
  owner_id      uuid references auth.users (id) on delete set null,
  preferences   text check (preferences is null or char_length(preferences) <= 2000),
  restrictions  text check (restrictions is null or char_length(restrictions) <= 2000),
  dnc_reason    text check (dnc_reason is null or char_length(dnc_reason) <= 500),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, creator_id),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade
);

create or replace function private.check_relationship_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Inserts only come from the system (people have no insert grant), so check membership on updates.
  if tg_op = 'UPDATE' and (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' and old.status = 'do_not_contact' and new.status <> 'do_not_contact'
     and (select auth.uid()) is not null and not private.is_owner(new.org_id) then
    raise exception 'Only a brand owner can lift "do not contact".' using errcode = 'insufficient_privilege';
  end if;
  if new.status = 'do_not_contact' and coalesce(btrim(new.dnc_reason), '') = '' then
    new.dnc_reason := 'Not given';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_relationship_change() from public, anon, authenticated;
create trigger creator_relationships_check before insert or update on public.creator_relationships
  for each row execute function private.check_relationship_change();
create trigger creator_relationships_audit after insert or update on public.creator_relationships
  for each row execute function private.write_audit_event();

-- Every creator a brand meets gets a relationship record.
create or replace function private.ensure_creator_relationship()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.creator_relationships (org_id, creator_id) values (new.org_id, new.id)
  on conflict (org_id, creator_id) do nothing;
  return new;
end;
$$;
revoke all on function private.ensure_creator_relationship() from public, anon, authenticated;
create trigger brand_creators_relationship after insert on public.brand_creators
  for each row execute function private.ensure_creator_relationship();
insert into public.creator_relationships (org_id, creator_id)
  select org_id, id from public.brand_creators on conflict (org_id, creator_id) do nothing;

-- ---------------------------------------------------------------------------
create table public.affiliate_campaigns (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations (id) on delete cascade,
  product_id            uuid not null,
  hypothesis_id         uuid,
  name                  text not null check (char_length(name) between 1 and 120),
  objective             text check (objective is null or char_length(objective) <= 1000),
  commission_pct        numeric(5, 2) check (commission_pct is null or commission_pct between 0 and 80),
  max_commission_pct    numeric(5, 2) check (max_commission_pct is null or max_commission_pct between 0 and 80),
  flat_fee_usd          numeric(10, 2) check (flat_fee_usd is null or flat_fee_usd >= 0),
  max_flat_fee_usd      numeric(10, 2) check (max_flat_fee_usd is null or max_flat_fee_usd >= 0),
  sample_cap            integer check (sample_cap is null or sample_cap between 0 and 10000),
  sample_budget_usd     numeric(12, 2) check (sample_budget_usd is null or sample_budget_usd >= 0),
  status                text not null default 'active' check (status in ('active', 'paused', 'ended')),
  owner_id              uuid references auth.users (id) on delete set null default auth.uid(),
  created_by            uuid default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, org_id),
  check (max_commission_pct is null or commission_pct is null or max_commission_pct >= commission_pct),
  check (max_flat_fee_usd is null or flat_fee_usd is null or max_flat_fee_usd >= flat_fee_usd),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete set null (hypothesis_id)
);

create or replace function private.check_campaign_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then new.created_by := (select auth.uid()); new.created_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_campaign_change() from public, anon, authenticated;
create trigger affiliate_campaigns_check before insert or update on public.affiliate_campaigns
  for each row execute function private.check_campaign_change();
create trigger affiliate_campaigns_audit after insert or update on public.affiliate_campaigns
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
create table public.campaign_creators (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  campaign_id  uuid not null,
  creator_id   uuid not null,
  added_by     uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (campaign_id, creator_id),
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete cascade,
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade
);

create or replace function private.check_campaign_creator()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.creator_relationships r
             where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
    raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
  end if;
  new.added_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_campaign_creator() from public, anon, authenticated;
create trigger campaign_creators_check before insert on public.campaign_creators
  for each row execute function private.check_campaign_creator();
create trigger campaign_creators_audit after insert on public.campaign_creators
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Pipeline: PRD funnel stages + do-not-contact guard.
alter table public.creator_pipeline_events drop constraint creator_pipeline_events_stage_check;
alter table public.creator_pipeline_events add constraint creator_pipeline_events_stage_check
  check (stage in ('found', 'reviewed', 'invited', 'replied', 'accepted', 'sample_sent', 'sample_delivered', 'posted', 'measured', 'declined'));

create or replace function private.check_pipeline_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if new.stage = 'invited' then
    if exists (select 1 from public.creator_relationships r
               where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
      raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.creator_outreach_approvals a
                   where a.creator_id = new.creator_id and a.product_id = new.product_id and a.org_id = new.org_id) then
      raise exception 'Approve a message for this creator before marking them invited.' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.creator_pipeline_events e
               where e.creator_id = new.creator_id and e.product_id = new.product_id and e.org_id = new.org_id
                 and e.stage in ('invited', 'replied', 'accepted', 'sample_sent', 'sample_delivered', 'posted', 'measured')) then
      raise exception 'This creator was already contacted about this product.' using errcode = 'check_violation';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;

alter table public.creator_matches add column breakdown jsonb check (breakdown is null or jsonb_typeof(breakdown) = 'object');

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.creator_relationships enable row level security;
alter table public.affiliate_campaigns enable row level security;
alter table public.campaign_creators enable row level security;

create policy "members read relationships" on public.creator_relationships
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members update relationships" on public.creator_relationships
  for update to authenticated using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand relationships" on public.creator_relationships
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read campaigns" on public.affiliate_campaigns
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members create campaigns" on public.affiliate_campaigns
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members update campaigns" on public.affiliate_campaigns
  for update to authenticated using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand campaigns" on public.affiliate_campaigns
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read campaign creators" on public.campaign_creators
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add campaign creators" on public.campaign_creators
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand campaign creators" on public.campaign_creators
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.creator_relationships, public.affiliate_campaigns, public.campaign_creators from anon, authenticated, meravo_worker;
grant select on public.creator_relationships, public.affiliate_campaigns, public.campaign_creators to authenticated, meravo_worker;
grant update (status, owner_id, preferences, restrictions, dnc_reason) on public.creator_relationships to authenticated;
grant insert (org_id, product_id, hypothesis_id, name, objective, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd,
              sample_cap, sample_budget_usd) on public.affiliate_campaigns to authenticated;
grant update (name, objective, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd, sample_cap, sample_budget_usd,
              status, owner_id) on public.affiliate_campaigns to authenticated;
grant insert (org_id, campaign_id, creator_id) on public.campaign_creators to authenticated;
