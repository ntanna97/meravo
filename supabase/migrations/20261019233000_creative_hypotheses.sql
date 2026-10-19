-- Step 13: creative hypotheses per product (PRD F2 Intelligence).
-- A brand asks (hypothesis_runs), the kitchen + Claude write 2–4 ideas (creative_hypotheses),
-- a code guard blocks or flags unsafe ones, and the brand decides (hypothesis_decisions,
-- append-only; newest decision wins). Blocked ideas can never be approved.

-- Let the kitchen read "What works" for its own brand (security invoker, so the kitchen's
-- one-brand policies still decide what it can see).
grant execute on function public.effective_tags(uuid, uuid) to meravo_worker;
grant execute on function public.what_works(uuid, text, uuid, boolean) to meravo_worker;

-- ---------------------------------------------------------------------------
-- Requests
-- ---------------------------------------------------------------------------
create table public.hypothesis_runs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  product_id    uuid not null,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  status        text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  summary       text check (summary is null or char_length(summary) <= 1000),
  evidence      jsonb not null default '{}'::jsonb, -- the patterns + example videos shown to the AI (for traceability)
  model         text,
  cost_usd      numeric(12, 6),
  error         text,
  run_id        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  unique (id, org_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade
);
create index hypothesis_runs_product_idx on public.hypothesis_runs (product_id, created_at desc);
create trigger hypothesis_runs_touch before update on public.hypothesis_runs
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Ideas (written only by the kitchen; never edited afterwards)
-- ---------------------------------------------------------------------------
create table public.creative_hypotheses (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  product_id         uuid not null,
  hypothesis_run_id  uuid not null,
  rank               integer not null check (rank between 1 and 10),
  title              text not null check (char_length(title) between 1 and 200),
  hypothesis         text not null check (char_length(hypothesis) between 1 and 1000),
  hook_type          text,
  format             text,
  demo_style         text,
  cta                text,
  control            text check (control is null or char_length(control) <= 500),
  primary_metric     text not null check (primary_metric in
                       ('engagement_rate', 'hook_rate', 'ctr', 'add_to_cart_rate', 'conversion_rate', 'gmv_per_1k_views')),
  example_hook_line  text check (example_hook_line is null or char_length(example_hook_line) <= 300),
  creative_outline   text check (creative_outline is null or char_length(creative_outline) <= 1200),
  rationale          text check (rationale is null or char_length(rationale) <= 1200),
  confidence         numeric(3, 2) check (confidence is null or confidence between 0 and 1),
  uncertainty        text check (uncertainty is null or char_length(uncertainty) <= 600),
  risks              text[] not null default '{}',
  claim_ids          uuid[] not null default '{}',     -- product_claims this idea relies on
  evidence_patterns  jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_patterns) = 'array'),
  evidence_video_ids uuid[] not null default '{}',
  guard_status       text not null check (guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings     jsonb not null default '[]'::jsonb check (jsonb_typeof(guard_findings) = 'array'),
  created_at         timestamptz not null default now(),
  unique (id, org_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_run_id, org_id) references public.hypothesis_runs (id, org_id) on delete cascade
);
create index creative_hypotheses_product_idx on public.creative_hypotheses (product_id, created_at desc);

-- ---------------------------------------------------------------------------
-- The brand's decisions (append-only; newest per idea wins)
-- ---------------------------------------------------------------------------
create table public.hypothesis_decisions (
  id                   uuid primary key default gen_random_uuid(),
  seq                  bigint generated always as identity unique,
  org_id               uuid not null,
  hypothesis_id        uuid not null,
  decision             text not null check (decision in ('approve', 'reject')),
  edited_title         text check (edited_title is null or char_length(edited_title) between 1 and 200),
  edited_hypothesis    text check (edited_hypothesis is null or char_length(edited_hypothesis) between 1 and 1000),
  note                 text check (note is null or char_length(note) <= 1000),
  decided_by           uuid references auth.users (id) on delete set null default auth.uid(),
  created_at           timestamptz not null default now(),
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete cascade
);
create index hypothesis_decisions_latest_idx on public.hypothesis_decisions (hypothesis_id, seq desc);

-- A blocked idea can't be approved, and the time can't be faked.
create or replace function private.check_hypothesis_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  if new.decision = 'approve' and exists (
    select 1 from public.creative_hypotheses h where h.id = new.hypothesis_id and h.guard_status = 'blocked'
  ) then
    raise exception 'This idea was blocked by the safety check and cannot be approved.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_hypothesis_decision() from public, anon, authenticated;
create trigger hypothesis_decisions_check before insert on public.hypothesis_decisions
  for each row execute function private.check_hypothesis_decision();
create trigger hypothesis_decisions_audit after insert on public.hypothesis_decisions
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.hypothesis_runs enable row level security;
alter table public.creative_hypotheses enable row level security;
alter table public.hypothesis_decisions enable row level security;

create policy "members read hypothesis runs" on public.hypothesis_runs
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request hypothesis runs" on public.hypothesis_runs
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand hypothesis runs" on public.hypothesis_runs
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand hypothesis run results" on public.hypothesis_runs
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

create policy "members read hypotheses" on public.creative_hypotheses
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand hypotheses" on public.creative_hypotheses
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand hypotheses" on public.creative_hypotheses
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read decisions" on public.hypothesis_decisions
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members decide on their brand ideas" on public.hypothesis_decisions
  for insert to authenticated
  with check ((select private.is_member(org_id)) and decided_by = (select auth.uid()));
create policy "kitchen reads its brand decisions" on public.hypothesis_decisions
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.hypothesis_runs, public.creative_hypotheses, public.hypothesis_decisions
  from anon, authenticated, meravo_worker;

grant select on public.hypothesis_runs to authenticated;
grant insert (org_id, product_id) on public.hypothesis_runs to authenticated;
grant select on public.hypothesis_runs to meravo_worker;
grant update (status, summary, evidence, model, cost_usd, error, run_id, completed_at) on public.hypothesis_runs to meravo_worker;

grant select on public.creative_hypotheses to authenticated;
grant select, insert on public.creative_hypotheses to meravo_worker;

grant select on public.hypothesis_decisions to authenticated;
grant insert (org_id, hypothesis_id, decision, edited_title, edited_hypothesis, note) on public.hypothesis_decisions to authenticated;
grant select on public.hypothesis_decisions to meravo_worker;
