-- Step 15: results upload + readout (PRD F5 MVP, guided).
-- Decision (Neil, 2026-10-19): the stats run in TypeScript inside the kitchen for now
-- (lib/experiments/analyze.ts, unit-tested), not Python. Revisit for heavier models.
--
-- * experiment_uploads: one per uploaded TikTok Ads CSV (kept, never overwritten). The browser
--   sends cleaned daily rows; the kitchen re-validates, stores them and computes the readout.
-- * experiment_daily_results: ad spend + delivery per version per day. Spend data, so
--   PARTITIONED BY MONTH (security rule 4). Append-only; the newest upload is the one read.
-- * experiment_readouts: the computed result for each upload (kitchen-written).
-- * experiment_outcomes: the brand's next move (scale / iterate / retest / stop), append-only.

-- ---------------------------------------------------------------------------
-- Uploads
-- ---------------------------------------------------------------------------
create table public.experiment_uploads (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  experiment_id  uuid not null,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  file_name      text not null check (char_length(file_name) between 1 and 255),
  file_path      text check (file_path is null or file_path like org_id::text || '/%'),
  column_map     jsonb not null default '{}'::jsonb,
  rows           jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 2000),
  unmatched      jsonb not null default '[]'::jsonb check (jsonb_typeof(unmatched) = 'array'),
  status         text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  saved_rows     integer not null default 0,
  error          text,
  run_id         text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  completed_at   timestamptz,
  unique (id, org_id),
  foreign key (experiment_id, org_id) references public.experiments (id, org_id) on delete cascade
);
create index experiment_uploads_exp_idx on public.experiment_uploads (experiment_id, created_at desc);
create trigger experiment_uploads_touch before update on public.experiment_uploads
  for each row execute function private.touch_updated_at();

-- Results can only be uploaded for tests that were approved (and so are locked).
create or replace function private.check_experiment_upload()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1 from public.experiments e
    where e.id = new.experiment_id and e.org_id = new.org_id and e.status in ('approved', 'running', 'completed')
  ) then
    raise exception 'Approve the test plan before uploading results.' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_experiment_upload() from public, anon, authenticated;
create trigger experiment_uploads_check before insert on public.experiment_uploads
  for each row execute function private.check_experiment_upload();

-- ---------------------------------------------------------------------------
-- Daily results (spend data: partitioned by month)
-- ---------------------------------------------------------------------------
create table public.experiment_daily_results (
  org_id         uuid not null,
  experiment_id  uuid not null,
  upload_id      uuid not null,
  variant        text not null check (variant in ('A', 'B')),
  day            date not null,
  spend_usd      numeric(12, 2) not null check (spend_usd >= 0),
  impressions    bigint not null check (impressions >= 0),
  clicks         bigint check (clicks >= 0),
  video_views    bigint check (video_views >= 0),
  hook_views     bigint check (hook_views >= 0),
  engagements    bigint check (engagements >= 0),
  add_to_carts   bigint check (add_to_carts >= 0),
  conversions    bigint check (conversions >= 0),
  gmv_usd        numeric(14, 2) check (gmv_usd >= 0),
  created_at     timestamptz not null default now(),
  primary key (upload_id, variant, day),
  foreign key (upload_id, org_id) references public.experiment_uploads (id, org_id) on delete cascade,
  foreign key (experiment_id, org_id) references public.experiments (id, org_id) on delete cascade
) partition by range (day);
create index experiment_daily_results_exp_idx on public.experiment_daily_results (experiment_id, upload_id);

create table public.experiment_daily_results_2026_10 partition of public.experiment_daily_results for values from ('2026-10-01') to ('2026-11-01');
create table public.experiment_daily_results_2026_11 partition of public.experiment_daily_results for values from ('2026-11-01') to ('2026-12-01');
create table public.experiment_daily_results_2026_12 partition of public.experiment_daily_results for values from ('2026-12-01') to ('2027-01-01');
create table public.experiment_daily_results_2027_01 partition of public.experiment_daily_results for values from ('2027-01-01') to ('2027-02-01');
create table public.experiment_daily_results_2027_02 partition of public.experiment_daily_results for values from ('2027-02-01') to ('2027-03-01');
create table public.experiment_daily_results_2027_03 partition of public.experiment_daily_results for values from ('2027-03-01') to ('2027-04-01');
create table public.experiment_daily_results_2027_04 partition of public.experiment_daily_results for values from ('2027-04-01') to ('2027-05-01');
create table public.experiment_daily_results_2027_05 partition of public.experiment_daily_results for values from ('2027-05-01') to ('2027-06-01');
create table public.experiment_daily_results_2027_06 partition of public.experiment_daily_results for values from ('2027-06-01') to ('2027-07-01');
create table public.experiment_daily_results_2027_07 partition of public.experiment_daily_results for values from ('2027-07-01') to ('2027-08-01');
create table public.experiment_daily_results_2027_08 partition of public.experiment_daily_results for values from ('2027-08-01') to ('2027-09-01');
create table public.experiment_daily_results_2027_09 partition of public.experiment_daily_results for values from ('2027-09-01') to ('2027-10-01');
create table public.experiment_daily_results_2027_10 partition of public.experiment_daily_results for values from ('2027-10-01') to ('2027-11-01');
create table public.experiment_daily_results_2027_11 partition of public.experiment_daily_results for values from ('2027-11-01') to ('2027-12-01');
create table public.experiment_daily_results_2027_12 partition of public.experiment_daily_results for values from ('2027-12-01') to ('2028-01-01');
create table public.experiment_daily_results_default partition of public.experiment_daily_results default;
-- New months: add a partition before 2028-01 (rows land in the default partition until then).

-- ---------------------------------------------------------------------------
-- Readouts (kitchen-written, one per upload)
-- ---------------------------------------------------------------------------
create table public.experiment_readouts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  experiment_id  uuid not null,
  upload_id      uuid not null unique,
  verdict        text not null check (verdict in ('b_wins', 'a_wins', 'inconclusive', 'not_enough_data', 'too_early')),
  readout        jsonb not null,
  created_at     timestamptz not null default now(),
  unique (id, org_id),
  foreign key (upload_id, org_id) references public.experiment_uploads (id, org_id) on delete cascade,
  foreign key (experiment_id, org_id) references public.experiments (id, org_id) on delete cascade
);
create index experiment_readouts_exp_idx on public.experiment_readouts (experiment_id, created_at desc);

-- ---------------------------------------------------------------------------
-- The brand's next move (append-only; newest wins)
-- ---------------------------------------------------------------------------
create table public.experiment_outcomes (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity unique,
  org_id         uuid not null,
  experiment_id  uuid not null,
  readout_id     uuid not null,
  decision       text not null check (decision in ('scale', 'iterate', 'retest', 'stop')),
  note           text check (note is null or char_length(note) <= 1000),
  decided_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  foreign key (experiment_id, org_id) references public.experiments (id, org_id) on delete cascade,
  foreign key (readout_id, org_id) references public.experiment_readouts (id, org_id) on delete cascade
);
create index experiment_outcomes_exp_idx on public.experiment_outcomes (experiment_id, seq desc);

create or replace function private.check_experiment_outcome()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.experiment_readouts r where r.id = new.readout_id and r.experiment_id = new.experiment_id) then
    raise exception 'That result belongs to a different test.' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_experiment_outcome() from public, anon, authenticated;
create trigger experiment_outcomes_check before insert on public.experiment_outcomes
  for each row execute function private.check_experiment_outcome();
create trigger experiment_outcomes_audit after insert on public.experiment_outcomes
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.experiment_uploads enable row level security;
alter table public.experiment_daily_results enable row level security;
alter table public.experiment_readouts enable row level security;
alter table public.experiment_outcomes enable row level security;
-- Partitions: RLS on and no grants, so nobody can reach them except through the parent table.
alter table public.experiment_daily_results_2026_10 enable row level security;
alter table public.experiment_daily_results_2026_11 enable row level security;
alter table public.experiment_daily_results_2026_12 enable row level security;
alter table public.experiment_daily_results_2027_01 enable row level security;
alter table public.experiment_daily_results_2027_02 enable row level security;
alter table public.experiment_daily_results_2027_03 enable row level security;
alter table public.experiment_daily_results_2027_04 enable row level security;
alter table public.experiment_daily_results_2027_05 enable row level security;
alter table public.experiment_daily_results_2027_06 enable row level security;
alter table public.experiment_daily_results_2027_07 enable row level security;
alter table public.experiment_daily_results_2027_08 enable row level security;
alter table public.experiment_daily_results_2027_09 enable row level security;
alter table public.experiment_daily_results_2027_10 enable row level security;
alter table public.experiment_daily_results_2027_11 enable row level security;
alter table public.experiment_daily_results_2027_12 enable row level security;
alter table public.experiment_daily_results_default enable row level security;
revoke all on public.experiment_daily_results_2026_10, public.experiment_daily_results_2026_11, public.experiment_daily_results_2026_12, public.experiment_daily_results_2027_01, public.experiment_daily_results_2027_02, public.experiment_daily_results_2027_03, public.experiment_daily_results_2027_04, public.experiment_daily_results_2027_05, public.experiment_daily_results_2027_06, public.experiment_daily_results_2027_07, public.experiment_daily_results_2027_08, public.experiment_daily_results_2027_09, public.experiment_daily_results_2027_10, public.experiment_daily_results_2027_11, public.experiment_daily_results_2027_12, public.experiment_daily_results_default from anon, authenticated, meravo_worker;

create policy "members read uploads" on public.experiment_uploads
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members upload results" on public.experiment_uploads
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand uploads" on public.experiment_uploads
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand uploads" on public.experiment_uploads
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

create policy "members read daily results" on public.experiment_daily_results
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand daily results" on public.experiment_daily_results
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand daily results" on public.experiment_daily_results
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read readouts" on public.experiment_readouts
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand readouts" on public.experiment_readouts
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand readouts" on public.experiment_readouts
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

create policy "members read outcomes" on public.experiment_outcomes
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members record outcomes" on public.experiment_outcomes
  for insert to authenticated
  with check ((select private.is_member(org_id)) and decided_by = (select auth.uid()));
create policy "kitchen reads its brand outcomes" on public.experiment_outcomes
  for select to meravo_worker using (org_id = (select private.worker_org()));

-- The kitchen moves a test to running / completed (plan columns stay frozen by trigger).
create policy "kitchen updates its brand test status" on public.experiments
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

revoke all on public.experiment_uploads, public.experiment_daily_results, public.experiment_readouts, public.experiment_outcomes
  from anon, authenticated, meravo_worker;

grant select on public.experiment_uploads to authenticated;
grant insert (org_id, experiment_id, file_name, file_path, column_map, rows, unmatched) on public.experiment_uploads to authenticated;
grant select on public.experiment_uploads to meravo_worker;
grant update (status, saved_rows, error, run_id, completed_at) on public.experiment_uploads to meravo_worker;

grant select on public.experiment_daily_results to authenticated;
grant select, insert on public.experiment_daily_results to meravo_worker;

grant select on public.experiment_readouts to authenticated;
grant select, insert on public.experiment_readouts to meravo_worker;

grant select on public.experiment_outcomes to authenticated;
grant insert (org_id, experiment_id, readout_id, decision, note) on public.experiment_outcomes to authenticated;
grant select on public.experiment_outcomes to meravo_worker;

grant update (status) on public.experiments to meravo_worker;
