-- Step 35 (PRD F6 6.6, "Assist" mode): event-based follow-ups.
-- Code (lib/creators/followups.ts) decides when a follow-up makes sense; the brand asks for a draft;
-- the kitchen words it (Haiku, feature 'creator_follow_up') and the guard checks it; a person approves and sends.
-- One draft per event (trigger_key). Do-not-contact creators get none. Members can only dismiss a draft.

create table public.follow_up_drafts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  creator_id      uuid not null,
  product_id      uuid not null,
  campaign_id     uuid,
  kind            text not null check (kind in ('no_reply', 'sample_approved', 'sample_delayed', 'delivered', 'not_posted', 'posted', 'strong_sales')),
  trigger_key     text not null check (char_length(trigger_key) between 3 and 200),
  why             text check (why is null or char_length(why) <= 300),
  requested_by    uuid default auth.uid(),
  status          text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  message         text check (message is null or char_length(message) <= 2000),
  guard_status    text check (guard_status is null or guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings  jsonb not null default '[]' check (jsonb_typeof(guard_findings) = 'array'),
  dismissed_at    timestamptz,
  model           text,
  version         integer,
  cost_usd        numeric(12, 6),
  error           text check (error is null or char_length(error) <= 500),
  run_id          text,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (org_id, creator_id, product_id, trigger_key),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete set null (campaign_id)
);
create index follow_up_drafts_creator_idx on public.follow_up_drafts (creator_id, created_at desc);

create or replace function private.check_follow_up_draft()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.creator_relationships r where r.creator_id = new.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
      raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
    end if;
    new.requested_by := (select auth.uid());
    new.status := 'pending';
    new.message := null; new.guard_status := null; new.guard_findings := '[]'; new.dismissed_at := null; new.cost_usd := null;
    new.created_at := now();
  elsif (select auth.uid()) is not null and new.dismissed_at is not null then
    new.dismissed_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_follow_up_draft() from public, anon, authenticated;
create trigger follow_up_drafts_check before insert or update on public.follow_up_drafts
  for each row execute function private.check_follow_up_draft();
create trigger follow_up_drafts_refuse_demo before insert on public.follow_up_drafts
  for each row execute function private.refuse_demo_spend();
create trigger follow_up_drafts_audit after insert or update on public.follow_up_drafts
  for each row execute function private.write_audit_event();

alter table public.follow_up_drafts enable row level security;
create policy "members read follow-ups" on public.follow_up_drafts
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request follow-ups" on public.follow_up_drafts
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members dismiss follow-ups" on public.follow_up_drafts
  for update to authenticated using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand follow-ups" on public.follow_up_drafts
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen fills its brand follow-ups" on public.follow_up_drafts
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

revoke all on public.follow_up_drafts from anon, authenticated, meravo_worker;
grant select on public.follow_up_drafts to authenticated, meravo_worker;
grant insert (org_id, creator_id, product_id, campaign_id, kind, trigger_key, why) on public.follow_up_drafts to authenticated;
grant update (dismissed_at) on public.follow_up_drafts to authenticated;
grant update (status, message, guard_status, guard_findings, model, version, cost_usd, error, run_id, completed_at) on public.follow_up_drafts to meravo_worker;
