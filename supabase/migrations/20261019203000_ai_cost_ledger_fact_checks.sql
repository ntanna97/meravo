-- Step 9: the AI doorway's receipt book (cost_ledger) and the first AI job (fact_checks).
-- Only the kitchen (meravo_worker) writes either; brands can read their own.
-- Note: cost_ledger is NOT partitioned. Security rule 4 covers order/ad-spend tables;
-- AI calls are low-volume. Revisit if the ledger passes ~1M rows.

-- ---------------------------------------------------------------------------
-- Receipt book: one row per AI call. Append-only.
-- ---------------------------------------------------------------------------
create table public.cost_ledger (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references public.organizations (id) on delete cascade,
  feature        text not null check (char_length(feature) between 1 and 60),
  provider       text not null check (provider in ('anthropic', 'google')),
  model          text not null,
  input_tokens   integer not null check (input_tokens >= 0),
  output_tokens  integer not null check (output_tokens >= 0),
  cost_usd       numeric(12, 6) not null check (cost_usd >= 0),
  trace_id       text,
  run_id         text,
  created_at     timestamptz not null default now()
);
create index cost_ledger_org_month_idx on public.cost_ledger (org_id, created_at desc);

alter table public.cost_ledger enable row level security;

create policy "members read their AI costs" on public.cost_ledger
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand AI costs" on public.cost_ledger
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen records its brand AI costs" on public.cost_ledger
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

revoke all on public.cost_ledger from anon, authenticated, meravo_worker;
grant select on public.cost_ledger to authenticated;
grant select, insert on public.cost_ledger to meravo_worker;

-- ---------------------------------------------------------------------------
-- Fact-sheet checks: a brand asks, the kitchen + Claude answer. Claude only flags.
-- ---------------------------------------------------------------------------
create table public.fact_checks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  product_id    uuid not null,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  status        text not null default 'pending'
                check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  summary       text,
  findings      jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  model         text,
  cost_usd      numeric(12, 6),
  error         text,
  run_id        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade
);
create index fact_checks_product_idx on public.fact_checks (product_id, created_at desc);

create trigger fact_checks_touch before update on public.fact_checks
  for each row execute function private.touch_updated_at();

alter table public.fact_checks enable row level security;

create policy "members read fact checks" on public.fact_checks
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request fact checks" on public.fact_checks
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand fact checks" on public.fact_checks
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand fact check results" on public.fact_checks
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

revoke all on public.fact_checks from anon, authenticated, meravo_worker;
grant select on public.fact_checks to authenticated;
grant insert (org_id, product_id) on public.fact_checks to authenticated;
grant select on public.fact_checks to meravo_worker;
grant update (status, summary, findings, model, cost_usd, error, run_id, completed_at)
  on public.fact_checks to meravo_worker;
