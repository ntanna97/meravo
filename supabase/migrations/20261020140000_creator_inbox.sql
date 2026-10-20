-- Step 33 (PRD F6 6.3): creator inbox.
-- * creator_messages: outbound 'reply' allowed; recording an inbound reply marks the creator "replied"
--   (only if they hadn't got that far already).
-- * reply_suggestions: one per inbound message; the kitchen sorts the reply (intent), pulls out asked terms,
--   drafts an answer, and code applies the guardrails. Members only request (org_id, message_id).
-- * An opt-out puts the creator on the do-not-contact list straight away (an owner can lift it if wrong).

alter table public.creator_messages drop constraint creator_messages_check;
alter table public.creator_messages add constraint creator_messages_check check (
  (direction = 'out' and kind in ('invitation', 'follow_up', 'reply') and status in ('sent', 'delivered', 'failed'))
  or (direction = 'in' and kind = 'reply' and status = 'received'));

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
      insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, note, actor)
      values (new.org_id, new.creator_id, new.product_id, 'invited', 'Sent via ' || replace(new.channel, '_', ' '), (select auth.uid()));
    end if;
  else
    -- Their reply: record the "replied" step unless they're already further along.
    if not exists (select 1 from public.creator_pipeline_events e
                   where e.creator_id = new.creator_id and e.product_id = new.product_id and e.org_id = new.org_id
                     and e.stage in ('replied', 'accepted', 'sample_sent', 'sample_delivered', 'posted', 'measured', 'declined')) then
      insert into public.creator_pipeline_events (org_id, creator_id, product_id, stage, note, actor)
      values (new.org_id, new.creator_id, new.product_id, 'replied', 'Reply via ' || replace(new.channel, '_', ' '), (select auth.uid()));
    end if;
  end if;
  new.recorded_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;

alter table public.creator_messages add constraint creator_messages_id_org unique (id, org_id);

-- ---------------------------------------------------------------------------
create table public.reply_suggestions (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations (id) on delete cascade,
  message_id            uuid not null,
  creator_id            uuid,
  product_id            uuid,
  campaign_id           uuid,
  requested_by          uuid default auth.uid(),
  status                text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  intent                text check (intent is null or intent in ('interested', 'different_terms', 'wants_details', 'wants_sample', 'declined', 'opt_out', 'needs_human')),
  summary               text check (summary is null or char_length(summary) <= 500),
  asked_commission_pct  numeric(5, 2),
  asked_fee_usd         numeric(12, 2),
  shared_preference     text check (shared_preference is null or char_length(shared_preference) <= 500),
  suggested_reply       text check (suggested_reply is null or char_length(suggested_reply) <= 2000),
  needs_human           boolean,
  human_reason          text check (human_reason is null or char_length(human_reason) <= 500),
  over_limit            boolean,
  guard_status          text check (guard_status is null or guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings        jsonb not null default '[]' check (jsonb_typeof(guard_findings) = 'array'),
  model                 text,
  version               integer,
  cost_usd              numeric(12, 6),
  error                 text check (error is null or char_length(error) <= 500),
  run_id                text,
  created_at            timestamptz not null default now(),
  completed_at          timestamptz,
  foreign key (message_id, org_id) references public.creator_messages (id, org_id) on delete cascade
);
create index reply_suggestions_message_idx on public.reply_suggestions (message_id, created_at desc);
create index reply_suggestions_creator_idx on public.reply_suggestions (creator_id, created_at desc);
create unique index reply_suggestions_one_active on public.reply_suggestions (org_id, message_id) where status in ('pending', 'running');

create or replace function private.check_reply_suggestion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select creator_id, product_id, campaign_id, direction into m from public.creator_messages where id = new.message_id and org_id = new.org_id;
  if not found then return new; end if; -- the foreign key refuses it
  if m.direction <> 'in' then
    raise exception 'Only a creator''s reply can be sorted.' using errcode = 'check_violation';
  end if;
  new.creator_id := m.creator_id; new.product_id := m.product_id; new.campaign_id := m.campaign_id;
  new.requested_by := (select auth.uid());
  new.status := 'pending';
  new.intent := null; new.summary := null; new.asked_commission_pct := null; new.asked_fee_usd := null; new.shared_preference := null;
  new.suggested_reply := null; new.needs_human := null; new.human_reason := null; new.over_limit := null;
  new.guard_status := null; new.guard_findings := '[]'; new.cost_usd := null;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_reply_suggestion() from public, anon, authenticated;
create trigger reply_suggestions_check before insert on public.reply_suggestions
  for each row execute function private.check_reply_suggestion();
create trigger reply_suggestions_refuse_demo before insert on public.reply_suggestions
  for each row execute function private.refuse_demo_spend();
create trigger reply_suggestions_audit after insert on public.reply_suggestions
  for each row execute function private.write_audit_event();

-- An opt-out stops all outreach at once.
create or replace function private.apply_opt_out()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' and new.intent = 'opt_out' and new.creator_id is not null
     and (old.intent is distinct from 'opt_out' or old.status <> 'completed') then
    update public.creator_relationships set status = 'do_not_contact', dnc_reason = 'Asked not to be contacted (in their reply)'
    where creator_id = new.creator_id and org_id = new.org_id and status <> 'do_not_contact';
  end if;
  return new;
end;
$$;
revoke all on function private.apply_opt_out() from public, anon, authenticated;
create trigger reply_suggestions_opt_out after update on public.reply_suggestions
  for each row execute function private.apply_opt_out();

alter table public.reply_suggestions enable row level security;
create policy "members read reply suggestions" on public.reply_suggestions
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request reply suggestions" on public.reply_suggestions
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand reply suggestions" on public.reply_suggestions
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen fills its brand reply suggestions" on public.reply_suggestions
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

revoke all on public.reply_suggestions from anon, authenticated, meravo_worker;
grant select on public.reply_suggestions to authenticated, meravo_worker;
grant insert (org_id, message_id) on public.reply_suggestions to authenticated;
grant update (status, intent, summary, asked_commission_pct, asked_fee_usd, shared_preference, suggested_reply, needs_human,
              human_reason, over_limit, guard_status, guard_findings, model, version, cost_usd, error, run_id, completed_at)
  on public.reply_suggestions to meravo_worker;
