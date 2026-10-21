-- Step 42: briefs written from 1–4 breakdowns ("reference briefs"). One brief, two views (creator / agency).
-- * reference_briefs: members ask (product + breakdowns); the kitchen writes the brief and the code safety check.
-- * reference_brief_decisions: append-only approve / reject (newest wins). Only an approved brief can be shared (step 43).

create table public.reference_briefs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  product_id     uuid not null,
  teardown_ids   uuid[] not null check (cardinality(teardown_ids) between 1 and 4),
  requested_by   uuid default auth.uid(),
  status         text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  title          text check (title is null or char_length(title) <= 200),
  brief          jsonb not null default '{}' check (jsonb_typeof(brief) = 'object'),
  guard_status   text check (guard_status is null or guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings jsonb not null default '[]' check (jsonb_typeof(guard_findings) = 'array'),
  claim_ids      uuid[] not null default '{}',
  cost_usd       numeric(10, 4) not null default 0,
  error          text check (error is null or char_length(error) <= 500),
  run_id         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  completed_at   timestamptz,
  unique (id, org_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade
);
create index reference_briefs_org_idx on public.reference_briefs (org_id, created_at desc);
create unique index reference_briefs_one_active on public.reference_briefs (org_id) where status in ('pending', 'running');

create or replace function private.check_reference_brief()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if (select count(distinct t) from unnest(new.teardown_ids) t) <> cardinality(new.teardown_ids) then
    raise exception 'Each breakdown can only be used once.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(new.teardown_ids) t where not exists (
       select 1 from public.creative_teardowns c where c.id = t and c.org_id = new.org_id and c.status = 'completed')) then
    raise exception 'Use finished breakdowns from your own brand.' using errcode = 'check_violation';
  end if;
  new.requested_by := (select auth.uid());
  new.status := 'pending'; new.title := null; new.brief := '{}'; new.guard_status := null; new.guard_findings := '[]';
  new.claim_ids := '{}'; new.cost_usd := 0; new.error := null; new.run_id := null; new.completed_at := null;
  new.created_at := now(); new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_reference_brief() from public, anon, authenticated;
create trigger reference_briefs_check before insert on public.reference_briefs
  for each row execute function private.check_reference_brief();
create trigger reference_briefs_refuse_demo before insert on public.reference_briefs
  for each row execute function private.refuse_demo_spend();
create trigger reference_briefs_touch before update on public.reference_briefs
  for each row execute function private.touch_updated_at();

alter table public.reference_briefs enable row level security;
create policy "members read reference briefs" on public.reference_briefs for select to authenticated using ((select private.is_member(org_id)));
create policy "members request reference briefs" on public.reference_briefs for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand reference briefs" on public.reference_briefs for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand reference briefs" on public.reference_briefs for update to meravo_worker
  using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));
revoke all on public.reference_briefs from anon, authenticated, meravo_worker;
grant select on public.reference_briefs to authenticated, meravo_worker;
grant insert (org_id, product_id, teardown_ids) on public.reference_briefs to authenticated;
grant update (status, title, brief, guard_status, guard_findings, claim_ids, cost_usd, error, run_id, completed_at, updated_at)
  on public.reference_briefs to meravo_worker;

-- ---------------------------------------------------------------------------
create table public.reference_brief_decisions (
  seq         bigint generated always as identity primary key,
  org_id      uuid not null,
  brief_id    uuid not null,
  decision    text not null check (decision in ('approve', 'reject')),
  note        text check (note is null or char_length(note) <= 1000),
  decided_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (brief_id, org_id) references public.reference_briefs (id, org_id) on delete cascade
);
create index reference_brief_decisions_brief_idx on public.reference_brief_decisions (brief_id, seq desc);

create or replace function private.check_reference_brief_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare b record;
begin
  if not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select status, guard_status into b from public.reference_briefs where id = new.brief_id and org_id = new.org_id;
  if b is null then return new; end if; -- the foreign key refuses it
  if b.status <> 'completed' then
    raise exception 'This brief isn''t finished yet.' using errcode = 'check_violation';
  end if;
  if new.decision = 'approve' and b.guard_status = 'blocked' then
    raise exception 'The safety check blocked this brief, so it can''t be approved. Write a new one.' using errcode = 'check_violation';
  end if;
  new.decided_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_reference_brief_decision() from public, anon, authenticated;
create trigger reference_brief_decisions_check before insert on public.reference_brief_decisions
  for each row execute function private.check_reference_brief_decision();
create trigger reference_brief_decisions_audit after insert on public.reference_brief_decisions
  for each row execute function private.write_audit_event();

alter table public.reference_brief_decisions enable row level security;
create policy "members read brief decisions" on public.reference_brief_decisions for select to authenticated using ((select private.is_member(org_id)));
create policy "members decide briefs" on public.reference_brief_decisions for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand brief decisions" on public.reference_brief_decisions for select to meravo_worker using (org_id = (select private.worker_org()));
revoke all on public.reference_brief_decisions from anon, authenticated, meravo_worker;
grant select on public.reference_brief_decisions to authenticated, meravo_worker;
grant insert (org_id, brief_id, decision, note) on public.reference_brief_decisions to authenticated;
