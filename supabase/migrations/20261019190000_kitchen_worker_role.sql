-- Step 6: the kitchen's one-brand-only pantry key (security rule #1).
-- Background jobs log in as `meravo_worker`: no master powers, RLS always applies.
-- Each job must declare its brand with set_config('app.org_id', <org>, true) inside a
-- transaction. Forgetting to declare a brand means seeing nothing at all.
-- The password is set separately (never in a migration file).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'meravo_worker') then
    create role meravo_worker login noinherit nosuperuser nocreatedb nocreaterole nobypassrls
      connection limit 20;
  end if;
end $$;

alter role meravo_worker set statement_timeout = '60s';

-- Lets admins and the lock tests act as the worker (SET ROLE). Grants no extra power to the worker.
grant meravo_worker to postgres;

grant usage on schema public, private to meravo_worker;

-- "Which brand is this job for?" Null when not declared, which matches nothing.
create or replace function private.worker_org()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('app.org_id', true), '')::uuid;
$$;
revoke all on function private.worker_org() from public, anon, authenticated;
grant execute on function private.worker_org() to meravo_worker;

-- Table privileges (RLS still decides which rows).
grant select on public.organizations, public.memberships, public.audit_events to meravo_worker;
grant select, insert, update, delete on public.products, public.product_claims to meravo_worker;

-- Policies: the worker sees and touches only the declared brand.
create policy "kitchen reads its brand" on public.organizations
  for select to meravo_worker using (id = (select private.worker_org()));

create policy "kitchen reads its brand memberships" on public.memberships
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "kitchen reads its brand history" on public.audit_events
  for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "kitchen works on its brand products" on public.products
  for all to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));

create policy "kitchen works on its brand claims" on public.product_claims
  for all to meravo_worker
  using (org_id = (select private.worker_org()))
  with check (org_id = (select private.worker_org()));
