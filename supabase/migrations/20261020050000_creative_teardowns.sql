-- Step 23: creative teardowns. Second-by-second breakdowns of a brand's best-selling and weaker
-- TikTok Shop videos across six themes (hook, structure, stimulation, sound, TikTok-first, production).
-- * teardown_runs: a brand asks for a breakdown (members insert; the kitchen does the rest).
-- * creative_teardowns: one per video, written only by the kitchen. Text only: the video file itself
--   is downloaded, analysed and deleted within minutes (Neil, 2026-10-20).
-- * teardown_frames: still frames kept for the brand, in the private bucket "teardown-frames",
--   one folder per brand. Only that brand's members can read them (signed links).
-- * The demo brand can't start a run (refuse_demo_spend).

create table public.teardown_runs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  created_by   uuid default auth.uid(),
  status       text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  planned      integer not null default 0 check (planned >= 0),
  done         integer not null default 0 check (done >= 0),
  failed       integer not null default 0 check (failed >= 0),
  findings     jsonb not null default '[]' check (jsonb_typeof(findings) = 'array'),
  cost_usd     numeric(10, 4) not null default 0,
  error        text check (error is null or char_length(error) <= 500),
  run_id       text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, org_id)
);
-- One breakdown at a time per brand.
create unique index teardown_runs_one_active on public.teardown_runs (org_id) where status in ('pending', 'running');

create table public.creative_teardowns (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  run_id       uuid,
  video_ref    text not null check (video_ref ~ '^(\d{15,22}|x[0-9a-f]{1,8})$'),
  tiktok_id    text not null check (tiktok_id ~ '^\d{15,22}$'),
  creator      text check (creator is null or char_length(creator) <= 100),
  caption      text check (caption is null or char_length(caption) <= 1000),
  product_id   uuid,
  views        bigint not null default 0,
  gmv_usd      numeric(14, 2) not null default 0,
  cohort       text not null check (cohort in ('top', 'weak')),
  status       text not null default 'running' check (status in ('running', 'completed', 'failed')),
  error        text check (error is null or char_length(error) <= 500),
  version      integer not null default 1,
  model        text,
  duration_s   numeric(6, 1),
  language     text,
  transcript   text check (transcript is null or char_length(transcript) <= 8000),
  beats        jsonb not null default '[]' check (jsonb_typeof(beats) = 'array'),
  themes       jsonb not null default '{}' check (jsonb_typeof(themes) = 'object'),
  summary      text check (summary is null or char_length(summary) <= 700),
  copy_this    jsonb not null default '[]' check (jsonb_typeof(copy_this) = 'array'),
  dropped      jsonb not null default '[]' check (jsonb_typeof(dropped) = 'array'),
  cost_usd     numeric(10, 4) not null default 0,
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, org_id),
  foreign key (run_id, org_id) references public.teardown_runs (id, org_id) on delete set null (run_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete set null (product_id)
);
create index creative_teardowns_latest_idx on public.creative_teardowns (org_id, video_ref, created_at desc);

create table public.teardown_frames (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  teardown_id  uuid not null,
  n            integer not null check (n between 0 and 50),
  at_s         numeric(6, 1) not null check (at_s >= 0),
  storage_path text not null,
  created_at   timestamptz not null default now(),
  unique (teardown_id, n),
  foreign key (teardown_id, org_id) references public.creative_teardowns (id, org_id) on delete cascade,
  check (storage_path = org_id::text || '/' || teardown_id::text || '/' || n::text || '.jpg')
);

alter table public.teardown_runs enable row level security;
alter table public.creative_teardowns enable row level security;
alter table public.teardown_frames enable row level security;

create policy "members read teardown runs" on public.teardown_runs
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request teardowns" on public.teardown_runs
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand teardown runs" on public.teardown_runs
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand teardown runs" on public.teardown_runs
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read teardowns" on public.creative_teardowns
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand teardowns" on public.creative_teardowns
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand teardowns" on public.creative_teardowns
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
create policy "kitchen updates its brand teardowns" on public.creative_teardowns
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read teardown frames" on public.teardown_frames
  for select to authenticated using ((select private.is_member(org_id)));
create policy "kitchen reads its brand teardown frames" on public.teardown_frames
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen saves its brand teardown frames" on public.teardown_frames
  for insert to meravo_worker with check (org_id = (select private.worker_org()));

revoke all on public.teardown_runs, public.creative_teardowns, public.teardown_frames from anon, authenticated, meravo_worker;
grant select on public.teardown_runs, public.creative_teardowns, public.teardown_frames to authenticated;
grant insert (org_id) on public.teardown_runs to authenticated;
grant select, update (status, planned, done, failed, findings, cost_usd, error, run_id, completed_at) on public.teardown_runs to meravo_worker;
grant select, insert, update on public.creative_teardowns to meravo_worker;
grant select, insert on public.teardown_frames to meravo_worker;

create trigger teardown_runs_touch before update on public.teardown_runs
  for each row execute function private.touch_updated_at();
create trigger teardown_runs_refuse_demo before insert on public.teardown_runs
  for each row execute function private.refuse_demo_spend();

-- ---------------------------------------------------------------------------
-- Private bucket for still frames: teardown-frames/<org_id>/<teardown_id>/<n>.jpg
-- Written by the kitchen (storage key in Trigger.dev only); read by that brand's members via signed links.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('teardown-frames', 'teardown-frames', false, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

create policy "members read brand teardown frames" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'teardown-frames'
    and (storage.foldername(name))[1] in (
      select m.org_id::text from public.memberships m where m.user_id = (select auth.uid())
    )
  );
-- No insert/update/delete policies for people: only the kitchen writes frames.
