-- Skills: data feeds a brand uploads for Meravo's skills (Google/Meta/... exports).
-- Append-only: the newest row per brand × feed wins. A row with source 'sample' switches that feed back to
-- Meravo's synthetic sample, so nothing is ever updated or deleted.
-- Rows are the export's columns as text/numbers only (no shopper data: these are ad-platform reports).

create table public.skill_datasets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  feed text not null check (feed ~ '^[a-z_]{2,40}$'),
  source text not null check (source in ('upload', 'sample')),
  file_name text check (file_name is null or length(file_name) <= 200),
  row_count integer not null default 0 check (row_count between 0 and 20000),
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array'),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check ((source = 'sample' and row_count = 0) or (source = 'upload' and row_count > 0)),
  check (jsonb_array_length(rows) = row_count)
);
create index skill_datasets_latest on public.skill_datasets (org_id, feed, created_at desc);

-- The person who saved it is the signed-in user, whatever the request says.
create or replace function private.stamp_skill_dataset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
  end if;
  new.created_at := now();
  return new;
end;
$$;
create trigger skill_datasets_stamp before insert on public.skill_datasets
  for each row execute function private.stamp_skill_dataset();
-- The shared demo brand runs on the sample only.
create trigger skill_datasets_refuse_demo before insert on public.skill_datasets
  for each row execute function private.refuse_demo_spend();

alter table public.skill_datasets enable row level security;
create policy "members read skill datasets" on public.skill_datasets
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add skill datasets" on public.skill_datasets
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand skill datasets" on public.skill_datasets
  for select to meravo_worker using (org_id = (select private.worker_org()));
revoke all on public.skill_datasets from anon, authenticated, meravo_worker;
grant select, insert on public.skill_datasets to authenticated;
grant select on public.skill_datasets to meravo_worker;
