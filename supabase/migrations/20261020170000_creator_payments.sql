-- Step 36 (PRD F6 6.7): what the brand paid each creator, so creator results include every cost.
-- Append-only: mistakes are fixed with a 'correction' line (which may be negative), never by editing.
-- Commission actually paid can be recorded too; until it is, results estimate it from the campaign's %.

create table public.creator_payments (
  id           uuid primary key default gen_random_uuid(),
  seq          bigint generated always as identity unique,
  org_id       uuid not null references public.organizations (id) on delete cascade,
  creator_id   uuid not null,
  campaign_id  uuid,
  product_id   uuid,
  kind         text not null check (kind in ('flat_fee', 'bonus', 'amplification', 'commission', 'other', 'correction')),
  amount_usd   numeric(12, 2) not null check (amount_usd between -1000000 and 1000000 and amount_usd <> 0),
  paid_on      date not null default current_date,
  note         text check (note is null or char_length(note) <= 300),
  recorded_by  uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  check (kind = 'correction' or amount_usd > 0),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (campaign_id, org_id) references public.affiliate_campaigns (id, org_id) on delete set null (campaign_id),
  foreign key (product_id, org_id) references public.products (id, org_id) on delete set null (product_id)
);
create index creator_payments_creator_idx on public.creator_payments (creator_id, seq desc);

create or replace function private.check_creator_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if new.paid_on > current_date + 1 then
    raise exception 'The payment date can''t be in the future.' using errcode = 'check_violation';
  end if;
  new.recorded_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_creator_payment() from public, anon, authenticated;
create trigger creator_payments_check before insert on public.creator_payments
  for each row execute function private.check_creator_payment();
create trigger creator_payments_audit after insert on public.creator_payments
  for each row execute function private.write_audit_event();

alter table public.creator_payments enable row level security;
create policy "members read creator payments" on public.creator_payments
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members record creator payments" on public.creator_payments
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand creator payments" on public.creator_payments
  for select to meravo_worker using (org_id = (select private.worker_org()));
revoke all on public.creator_payments from anon, authenticated, meravo_worker;
grant select on public.creator_payments to authenticated, meravo_worker;
grant insert (org_id, creator_id, campaign_id, product_id, kind, amount_usd, paid_on, note) on public.creator_payments to authenticated;
