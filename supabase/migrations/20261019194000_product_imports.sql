-- Step 7: CSV product import (PRD F3 "guided import/manual CSV").
-- The website records an import request (with the already-mapped rows); the kitchen
-- (meravo_worker, one brand per job) does the inserting and writes back the result.
-- The original spreadsheet is kept in a private Storage bucket, one folder per brand.

create table public.product_imports (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  file_name     text not null check (char_length(file_name) between 1 and 255),
  file_path     text check (file_path is null or file_path like org_id::text || '/%'),
  column_map    jsonb not null default '{}'::jsonb,
  rows          jsonb not null check (jsonb_typeof(rows) = 'array'),
  total_rows    integer not null check (total_rows between 1 and 2000),
  status        text not null default 'pending'
                check (status in ('pending', 'running', 'completed', 'failed')),
  added_count   integer not null default 0,
  skipped_count integer not null default 0,
  skipped       jsonb not null default '[]'::jsonb, -- [{ row, name, reason }]
  error         text,
  run_id        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  constraint rows_match_total check (jsonb_array_length(rows) = total_rows)
);
create index product_imports_org_idx on public.product_imports (org_id, created_at desc);

create trigger product_imports_touch before update on public.product_imports
  for each row execute function private.touch_updated_at();
-- No audit trigger here: this table IS the import record, and copying the rows
-- (up to 2,000) into the diary on every status change would bloat it. The products
-- an import creates are still diaried one by one by the products trigger.

alter table public.product_imports enable row level security;

-- Signed-in members: see their brand's imports; create one (only the request columns).
create policy "members read imports" on public.product_imports
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request imports" on public.product_imports
  for insert to authenticated
  with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));

revoke all on public.product_imports from anon, authenticated;
grant select on public.product_imports to authenticated;
-- Column-level grant: users can't set status, counts or results themselves.
grant insert (org_id, file_name, file_path, column_map, rows, total_rows) on public.product_imports to authenticated;

-- Kitchen: read and update its own brand's imports only.
create policy "kitchen reads its brand imports" on public.product_imports
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand imports" on public.product_imports
  for update to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));
grant select on public.product_imports to meravo_worker;
grant update (status, added_count, skipped_count, skipped, error, run_id, completed_at)
  on public.product_imports to meravo_worker;

-- ---------------------------------------------------------------------------
-- Private bucket for the original spreadsheets: imports/<org_id>/<file>.csv
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('imports', 'imports', false, 5242880,
        array['text/csv', 'application/vnd.ms-excel', 'text/plain', 'application/csv'])
on conflict (id) do nothing;

create policy "members upload brand import files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'imports'
    and (storage.foldername(name))[1] in (
      select m.org_id::text from public.memberships m where m.user_id = (select auth.uid())
    )
  );

create policy "members read brand import files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'imports'
    and (storage.foldername(name))[1] in (
      select m.org_id::text from public.memberships m where m.user_id = (select auth.uid())
    )
  );
-- No update/delete policies: uploaded originals are kept as the record.
