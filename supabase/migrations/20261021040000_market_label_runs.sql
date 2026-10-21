-- Step 46: "What sells in skincare". The videos credited with sales (Step 45) get the library's usual labels
-- (hook, format, creator type…) from Claude Haiku, written into the shared content_video_tags. These are
-- platform AI calls for the shared market dataset (no brand), so their cost lives here, not in cost_ledger.
-- Same locks as the other market tables: approved accounts read, only the kitchen writes.

create table public.market_label_runs (
  id            uuid primary key default gen_random_uuid(),
  status        text not null default 'running' check (status in ('running', 'completed', 'failed', 'skipped')),
  to_label      integer not null default 0,
  labelled      integer not null default 0,
  cost_usd      numeric(10, 4) not null default 0 check (cost_usd >= 0),
  error         text check (error is null or char_length(error) <= 500),
  run_id        text,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
create unique index market_label_runs_one_running on public.market_label_runs ((true)) where status = 'running';

alter table public.market_label_runs enable row level security;
create policy "approved accounts read market_label_runs" on public.market_label_runs for select to authenticated
  using ((select private.is_approved()) or (select public.is_platform_admin()));
create policy "kitchen reads market_label_runs" on public.market_label_runs for select to meravo_worker using (true);
create policy "kitchen adds market_label_runs" on public.market_label_runs for insert to meravo_worker with check (true);
create policy "kitchen updates market_label_runs" on public.market_label_runs for update to meravo_worker using (true) with check (true);
revoke all on public.market_label_runs from anon, authenticated, meravo_worker;
grant select on public.market_label_runs to authenticated;
grant select, insert, update on public.market_label_runs to meravo_worker;
