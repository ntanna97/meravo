-- Step 32 (PRD F6 6.2): personal outreach writer + message log.
-- * outreach_drafts: the brand asks for an invitation for one creator in one campaign; the kitchen writes it
--   from the creator's real videos (Sonnet, feature 'creator_outreach') and the code guard checks it.
-- * creator_outreach_approvals gains campaign_id + draft_id (which campaign and draft it came from).
-- * creator_messages: append-only log of what was actually sent or received (time, channel, status, who).
--   An outbound message must be exactly an approved message for that creator × product; recording an
--   invitation also records the "invited" step (which refuses do-not-contact and second invitations).

create table public.outreach_drafts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  campaign_id     uuid not null,
  creator_id      uuid not null,
  requested_by    uuid default auth.uid(),
  status          text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  message         text check (message is null or char_length(message) <= 2000),
  personal_refs   jsonb not null default '[]' check (jsonb_typeof(personal_refs) = 'array'),
  fit_reason      text check (fit_reason is null or char_length(fit_reason) <= 500),
  brief_points    jsonb not null default '[]' check (jsonb_typeof(brief_points) = 'array'),
  videos_used     jsonb not null default '[]' check (jsonb_typeof(videos_used) = 'array'),
  guard_status    text check (guard_status is null or guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings  jsonb not null default '[]' check (jsonb_typeof(guard_findings) = 'array'),
  model           text,
  version         integer,
  cost_usd        numeric(12, 6),
  error           text check (error is null or char_length(error) <= 500),
  run_id          text,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (id, org_id),
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete cascade,
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade
);
create index outreach_drafts_creator_idx on public.outreach_drafts (creator_id, created_at desc);
create unique index outreach_drafts_one_active on public.outreach_drafts (org_id, campaign_id, creator_id) where status in ('pending', 'running');

create or replace function private.check_outreach_draft()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.campaign_creators cc where cc.campaign_id = new.campaign_id and cc.creator_id = new.creator_id and cc.org_id = new.org_id) then
    raise exception 'Add this creator to the campaign first.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.creator_relationships r where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
    raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.affiliate_campaigns c where c.id = new.campaign_id and c.org_id = new.org_id and c.status = 'active') then
    raise exception 'This campaign isn''t active.' using errcode = 'check_violation';
  end if;
  new.requested_by := (select auth.uid());
  new.status := 'pending';
  new.message := null; new.personal_refs := '[]'; new.fit_reason := null; new.brief_points := '[]'; new.videos_used := '[]';
  new.guard_status := null; new.guard_findings := '[]'; new.cost_usd := null;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_outreach_draft() from public, anon, authenticated;
create trigger outreach_drafts_check before insert on public.outreach_drafts
  for each row execute function private.check_outreach_draft();
create trigger outreach_drafts_refuse_demo before insert on public.outreach_drafts
  for each row execute function private.refuse_demo_spend();
create trigger outreach_drafts_audit after insert on public.outreach_drafts
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
alter table public.creator_outreach_approvals add column campaign_id uuid;
alter table public.creator_outreach_approvals add column draft_id uuid;
alter table public.creator_outreach_approvals add constraint creator_outreach_campaign_fk
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete set null (campaign_id);
alter table public.creator_outreach_approvals add constraint creator_outreach_draft_fk
  foreign key (draft_id, org_id) references public.outreach_drafts (id, org_id) on delete set null (draft_id);
grant insert (campaign_id, draft_id) on public.creator_outreach_approvals to authenticated;
alter table public.creator_outreach_approvals add constraint creator_outreach_approvals_id_org unique (id, org_id);

-- ---------------------------------------------------------------------------
create table public.creator_messages (
  id            uuid primary key default gen_random_uuid(),
  seq           bigint generated always as identity unique,
  org_id        uuid not null references public.organizations (id) on delete cascade,
  creator_id    uuid not null,
  product_id    uuid not null,
  campaign_id   uuid,
  approval_id   uuid,
  direction     text not null check (direction in ('out', 'in')),
  kind          text not null check (kind in ('invitation', 'follow_up', 'reply')),
  channel       text not null check (channel in ('tiktok_im', 'creator_marketplace', 'email', 'instagram', 'other')),
  body          text not null check (char_length(body) between 1 and 4000),
  status        text not null default 'sent' check (status in ('sent', 'delivered', 'failed', 'received')),
  sent_at       timestamptz not null default now(),
  recorded_by   uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete set null (campaign_id),
  foreign key (approval_id, org_id) references public.creator_outreach_approvals (id, org_id) on delete set null (approval_id),
  check ((direction = 'out' and kind in ('invitation', 'follow_up') and status in ('sent', 'delivered', 'failed'))
      or (direction = 'in' and kind = 'reply' and status = 'received'))
);
create index creator_messages_creator_idx on public.creator_messages (creator_id, seq desc);

create or replace function private.check_creator_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare appr record;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if new.sent_at > now() + interval '5 minutes' then new.sent_at := now(); end if;
  if new.direction = 'out' then
    if exists (select 1 from public.creator_relationships r where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
      raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
    end if;
    select a.creator_id, a.product_id, a.message into appr from public.creator_outreach_approvals a
      where a.id = new.approval_id and a.org_id = new.org_id;
    if not found or appr.creator_id <> new.creator_id or appr.product_id <> new.product_id then
      raise exception 'Only an approved message can be recorded as sent.' using errcode = 'check_violation';
    end if;
    if btrim(appr.message) <> btrim(new.body) then
      raise exception 'The message sent must be the approved text. Approve the edited version first.' using errcode = 'check_violation';
    end if;
    if new.kind = 'invitation' then
      -- Records the "invited" step; that check refuses second invitations and do-not-contact.
      insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, note, actor)
      values (new.org_id, new.creator_id, new.product_id, 'invited', 'Sent via ' || replace(new.channel, '_', ' '), (select auth.uid()));
    end if;
  end if;
  new.recorded_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_creator_message() from public, anon, authenticated;
create trigger creator_messages_check before insert on public.creator_messages
  for each row execute function private.check_creator_message();
create trigger creator_messages_audit after insert on public.creator_messages
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.outreach_drafts enable row level security;
alter table public.creator_messages enable row level security;

create policy "members read outreach drafts" on public.outreach_drafts
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request outreach drafts" on public.outreach_drafts
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand outreach drafts" on public.outreach_drafts
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen fills its brand outreach drafts" on public.outreach_drafts
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read messages" on public.creator_messages
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members record messages" on public.creator_messages
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand messages" on public.creator_messages
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.outreach_drafts, public.creator_messages from anon, authenticated, meravo_worker;
grant select on public.outreach_drafts, public.creator_messages to authenticated, meravo_worker;
grant insert (org_id, campaign_id, creator_id) on public.outreach_drafts to authenticated;
grant update (status, message, personal_refs, fit_reason, brief_points, videos_used, guard_status, guard_findings,
              model, version, cost_usd, error, run_id, completed_at) on public.outreach_drafts to meravo_worker;
grant insert (org_id, creator_id, product_id, campaign_id, approval_id, direction, kind, channel, body, status, sent_at)
  on public.creator_messages to authenticated;
