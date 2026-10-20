-- Step 19 (option B): Launch kit. A TikTok Shop listing draft + two-week launch plan per product.
-- A brand asks (listing_drafts row), the kitchen + Claude write it, a code guard checks it, and the
-- brand approves a version (listing_approvals, append-only). Meravo never publishes to TikTok Shop.

create table public.listing_drafts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  product_id      uuid not null,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  status          text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  listing         jsonb,                                   -- the draft (title, selling points, description, …)
  missing         jsonb not null default '[]'::jsonb check (jsonb_typeof(missing) = 'array'),
  guard_status    text check (guard_status in ('ok', 'flagged', 'blocked')),
  guard_findings  jsonb not null default '[]'::jsonb check (jsonb_typeof(guard_findings) = 'array'),
  model           text,
  cost_usd        numeric(12, 6),
  error           text,
  run_id          text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (id, org_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade
);
create index listing_drafts_product_idx on public.listing_drafts (product_id, created_at desc);
create trigger listing_drafts_touch before update on public.listing_drafts
  for each row execute function private.touch_updated_at();

create table public.listing_approvals (
  id                 uuid primary key default gen_random_uuid(),
  seq                bigint generated always as identity unique,
  org_id             uuid not null,
  draft_id           uuid not null,
  final_title        text not null check (char_length(final_title) between 1 and 255),
  final_description  text not null check (char_length(final_description) between 1 and 5000),
  final_points       text[] not null default '{}' check (cardinality(final_points) <= 8),
  note               text check (note is null or char_length(note) <= 1000),
  approved_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  foreign key (draft_id, org_id) references public.listing_drafts (id, org_id) on delete cascade
);
create index listing_approvals_draft_idx on public.listing_approvals (draft_id, seq desc);

-- Brand membership first (so another brand learns nothing), then: only finished, unblocked drafts.
create or replace function private.check_listing_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.listing_drafts d
                 where d.id = new.draft_id and d.org_id = new.org_id and d.status = 'completed'
                   and d.guard_status is distinct from 'blocked') then
    raise exception 'Only finished drafts that passed the safety check can be approved.' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_listing_approval() from public, anon, authenticated;
create trigger listing_approvals_check before insert on public.listing_approvals
  for each row execute function private.check_listing_approval();
create trigger listing_approvals_audit after insert on public.listing_approvals
  for each row execute function private.write_audit_event();

alter table public.listing_drafts enable row level security;
alter table public.listing_approvals enable row level security;

create policy "members read listing drafts" on public.listing_drafts
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request listing drafts" on public.listing_drafts
  for insert to authenticated with check ((select private.is_member(org_id)) and created_by = (select auth.uid()));
create policy "kitchen reads its brand listing drafts" on public.listing_drafts
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen writes its brand listing drafts" on public.listing_drafts
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read listing approvals" on public.listing_approvals
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members approve listings" on public.listing_approvals
  for insert to authenticated with check ((select private.is_member(org_id)) and approved_by = (select auth.uid()));
create policy "kitchen reads its brand listing approvals" on public.listing_approvals
  for select to meravo_worker using (org_id = (select private.worker_org()));

revoke all on public.listing_drafts, public.listing_approvals from anon, authenticated, meravo_worker;
grant select on public.listing_drafts to authenticated;
grant insert (org_id, product_id) on public.listing_drafts to authenticated;
grant select on public.listing_drafts to meravo_worker;
grant update (status, listing, missing, guard_status, guard_findings, model, cost_usd, error, run_id, completed_at) on public.listing_drafts to meravo_worker;
grant select on public.listing_approvals to authenticated;
grant insert (org_id, draft_id, final_title, final_description, final_points, note) on public.listing_approvals to authenticated;
grant select on public.listing_approvals to meravo_worker;
