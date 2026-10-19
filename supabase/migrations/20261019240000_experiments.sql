-- Step 14: test planner (PRD F5 MVP, guided). One experiment = an A/B creative test of an
-- APPROVED idea. Drafts can be edited; approval is a separate append-only record that
-- freezes the plan (the "manifest") with a fingerprint, so goalposts can't move later.
-- Nothing here spends money: Meravo produces Ads Manager instructions; people press the buttons.

create table public.experiments (
  id                            uuid primary key default gen_random_uuid(),
  org_id                        uuid not null,
  product_id                    uuid not null,
  hypothesis_id                 uuid not null,
  code                          text not null,               -- stamped, e.g. MRV-AB12CD
  status                        text not null default 'draft'
                                check (status in ('draft', 'approved', 'running', 'completed', 'cancelled')),
  primary_metric                text not null,               -- stamped from the idea
  baseline_rate                 numeric(8, 6) check (baseline_rate is null or (baseline_rate > 0 and baseline_rate < 1)),
  cpm_usd                       numeric(8, 2) not null default 8 check (cpm_usd > 0 and cpm_usd <= 500),
  daily_budget_per_variant_usd  numeric(10, 2) not null check (daily_budget_per_variant_usd > 0 and daily_budget_per_variant_usd <= 100000),
  days                          integer not null check (days between 1 and 90),
  start_date                    date,
  target_lift                   numeric(5, 4) not null default 0.2 check (target_lift > 0 and target_lift <= 5),
  feasibility                   jsonb not null default '{}'::jsonb,
  variants                      jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  decision_rule                 text not null default '' check (char_length(decision_rule) <= 2000),
  setup_steps                   jsonb not null default '[]'::jsonb check (jsonb_typeof(setup_steps) = 'array'),
  created_by                    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  approved_by                   uuid references auth.users (id) on delete set null,
  approved_at                   timestamptz,
  manifest_hash                 text,
  unique (id, org_id),
  unique (org_id, code),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete cascade
);
create index experiments_org_idx on public.experiments (org_id, created_at desc);

-- On create: the idea must be approved (and not blocked) and belong to this product.
create or replace function private.stamp_experiment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  h public.creative_hypotheses%rowtype;
  latest text;
begin
  select * into h from public.creative_hypotheses where id = new.hypothesis_id and org_id = new.org_id;
  if not found or h.product_id <> new.product_id then
    raise exception 'That idea does not belong to this product.' using errcode = 'check_violation';
  end if;
  select d.decision into latest from public.hypothesis_decisions d where d.hypothesis_id = h.id order by d.seq desc limit 1;
  if h.guard_status = 'blocked' or latest is distinct from 'approve' then
    raise exception 'Only approved ideas can become tests.' using errcode = 'check_violation';
  end if;
  new.primary_metric := h.primary_metric;
  new.code := 'MRV-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  new.status := 'draft';
  new.approved_by := null; new.approved_at := null; new.manifest_hash := null;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_experiment() from public, anon, authenticated;
create trigger experiments_stamp before insert on public.experiments
  for each row execute function private.stamp_experiment();

-- After approval the plan is frozen. Only status can still move (e.g. to running/completed).
create or replace function private.freeze_experiment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'draft' and (
       new.baseline_rate is distinct from old.baseline_rate or new.cpm_usd is distinct from old.cpm_usd
    or new.daily_budget_per_variant_usd is distinct from old.daily_budget_per_variant_usd
    or new.days is distinct from old.days or new.start_date is distinct from old.start_date
    or new.target_lift is distinct from old.target_lift or new.feasibility is distinct from old.feasibility
    or new.variants is distinct from old.variants or new.decision_rule is distinct from old.decision_rule
    or new.setup_steps is distinct from old.setup_steps or new.primary_metric is distinct from old.primary_metric
    or new.hypothesis_id is distinct from old.hypothesis_id or new.product_id is distinct from old.product_id
    or new.code is distinct from old.code or new.manifest_hash is distinct from old.manifest_hash
  ) then
    raise exception 'This test plan was approved and is locked. Start a new plan to change it.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.freeze_experiment() from public, anon, authenticated;
create trigger experiments_freeze before update on public.experiments
  for each row execute function private.freeze_experiment();
create trigger experiments_touch before update on public.experiments
  for each row execute function private.touch_updated_at();
create trigger experiments_audit after insert or update or delete on public.experiments
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Approvals (append-only). The database builds the manifest itself from the plan.
-- ---------------------------------------------------------------------------
create table public.experiment_approvals (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  experiment_id   uuid not null,
  approved_by     uuid references auth.users (id) on delete set null default auth.uid(),
  accepted_risks  boolean not null default false,
  max_spend_usd   numeric(12, 2),
  manifest        jsonb,
  manifest_hash   text,
  created_at      timestamptz not null default now(),
  unique (experiment_id),
  foreign key (experiment_id, org_id) references public.experiments (id, org_id) on delete cascade
);

create or replace function private.stamp_experiment_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e public.experiments%rowtype;
  stops integer;
begin
  select * into e from public.experiments where id = new.experiment_id and org_id = new.org_id for update;
  if not found then raise exception 'Unknown test plan.' using errcode = 'check_violation'; end if;
  if e.status <> 'draft' then raise exception 'This test plan was already approved.' using errcode = 'check_violation'; end if;
  select count(*) into stops from jsonb_array_elements(coalesce(e.feasibility -> 'warnings', '[]'::jsonb)) w where w ->> 'level' = 'stop';
  if stops > 0 and not new.accepted_risks then
    raise exception 'This plan has warnings. Tick the box to say you accept them, or change the plan.' using errcode = 'check_violation';
  end if;

  new.manifest := jsonb_build_object(
    'code', e.code, 'experiment_id', e.id, 'product_id', e.product_id, 'hypothesis_id', e.hypothesis_id,
    'primary_metric', e.primary_metric, 'baseline_rate', e.baseline_rate, 'cpm_usd', e.cpm_usd,
    'daily_budget_per_variant_usd', e.daily_budget_per_variant_usd, 'days', e.days, 'start_date', e.start_date,
    'target_lift', e.target_lift, 'variants', e.variants, 'decision_rule', e.decision_rule,
    'feasibility', e.feasibility, 'setup_steps', e.setup_steps);
  new.manifest_hash := encode(sha256(convert_to(new.manifest::text, 'UTF8')), 'hex');
  new.max_spend_usd := e.daily_budget_per_variant_usd * e.days * 2;
  new.created_at := now();

  update public.experiments
  set status = 'approved', approved_by = new.approved_by, approved_at = new.created_at, manifest_hash = new.manifest_hash
  where id = e.id;
  return new;
end;
$$;
revoke all on function private.stamp_experiment_approval() from public, anon, authenticated;
create trigger experiment_approvals_stamp before insert on public.experiment_approvals
  for each row execute function private.stamp_experiment_approval();
create trigger experiment_approvals_audit after insert on public.experiment_approvals
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.experiments enable row level security;
alter table public.experiment_approvals enable row level security;

create policy "members read tests" on public.experiments
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members plan tests" on public.experiments
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "members edit draft tests" on public.experiments
  for update to authenticated
  using ((select private.is_member(org_id)) and status = 'draft')
  with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand tests" on public.experiments
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read approvals" on public.experiment_approvals
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members approve their brand tests" on public.experiment_approvals
  for insert to authenticated
  with check ((select private.is_member(org_id)) and approved_by = (select auth.uid()));
create policy "kitchen reads its brand approvals" on public.experiment_approvals
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.experiments, public.experiment_approvals from anon, authenticated, meravo_worker;
grant select on public.experiments to authenticated;
grant insert (org_id, product_id, hypothesis_id, baseline_rate, cpm_usd, daily_budget_per_variant_usd, days,
              start_date, target_lift, feasibility, variants, decision_rule, setup_steps)
  on public.experiments to authenticated;
grant update (baseline_rate, cpm_usd, daily_budget_per_variant_usd, days, start_date, target_lift,
              feasibility, variants, decision_rule, setup_steps)
  on public.experiments to authenticated;
grant select on public.experiments to meravo_worker;

grant select on public.experiment_approvals to authenticated;
grant insert (org_id, experiment_id, accepted_risks) on public.experiment_approvals to authenticated;
grant select on public.experiment_approvals to meravo_worker;
