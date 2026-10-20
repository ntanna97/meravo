-- Step 21: password login, a one-click demo brand, and a fix.
-- * FIX: early tables still carried Supabase's default TRUNCATE / TRIGGER / REFERENCES grants.
--   TRUNCATE ignores RLS, so a signed-in user could have emptied product_claims for every brand.
-- * organizations.is_demo marks the shared demo brand. AI, data collection and imports are refused
--   for it (here for requests, and again in the kitchen's AI/Apify doorways).
-- * Demo visitors are Supabase *anonymous* users (no email, no password). join_demo() adds them to the
--   demo brand as a member. Anonymous users can't create brands.
-- * reset_demo(): the demo brand's owner (Neil) wipes and re-seeds it from private.demo_seed.

revoke truncate, trigger, references on public.organizations, public.memberships, public.products,
  public.product_claims, public.audit_events from anon, authenticated, meravo_worker;

alter table public.organizations add column is_demo boolean not null default false;

create or replace function private.is_anonymous()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false);
$$;

-- Anonymous (demo) visitors can't create brands.
create or replace function public.create_organization(org_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller  uuid := (select auth.uid());
  new_org uuid;
begin
  if caller is null then
    raise exception 'You must be signed in to create a brand.' using errcode = '42501';
  end if;
  if private.is_anonymous() then
    raise exception 'Demo visitors can''t create brands. Sign in with your email to create one.' using errcode = '42501';
  end if;
  insert into public.organizations (name, created_by) values (trim(org_name), caller) returning id into new_org;
  insert into public.memberships (org_id, user_id, role) values (new_org, caller, 'owner');
  return new_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- Nothing in the demo brand can start AI, collection or imports.
-- Membership first (non-members are rejected by RLS, so nothing about the demo leaks).
-- ---------------------------------------------------------------------------
create or replace function private.refuse_demo_spend()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.seeding_demo', true) = 'on' then
    return new; -- reset_demo() is re-creating the sample data
  end if;
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    return new; -- RLS rejects it
  end if;
  if exists (select 1 from public.organizations o where o.id = new.org_id and o.is_demo) then
    raise exception 'This is the demo brand, so AI, data collection and imports are switched off.' using errcode = 'P0D01';
  end if;
  return new;
end;
$$;

do $t$
declare tbl text;
begin
  foreach tbl in array array['content_collections', 'content_tag_runs', 'fact_checks', 'hypothesis_runs',
                             'listing_drafts', 'commerce_uploads', 'product_imports', 'experiment_uploads', 'tiktok_grants'] loop
    execute format('create trigger %I before insert on public.%I for each row execute function private.refuse_demo_spend()',
                   tbl || '_refuse_demo', tbl);
  end loop;
end
$t$;

-- ---------------------------------------------------------------------------
-- Demo seed (data only, never readable by users) + join / reset.
-- ---------------------------------------------------------------------------
create table private.demo_seed (
  id         integer primary key check (id = 1),
  org_id     uuid not null,
  org_name   text not null,
  base_date  date not null, -- a Monday; dates are moved forward in whole weeks on each reset
  steps      jsonb not null
);
alter table private.demo_seed enable row level security;
revoke all on private.demo_seed from public, anon, authenticated, meravo_worker;

-- Moves every 'YYYY-MM-DD' or ISO timestamp string inside a JSON value forward by p_days.
create or replace function private.demo_shift(j jsonb, p_days integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare s text;
begin
  case jsonb_typeof(j)
    when 'object' then
      return coalesce((select jsonb_object_agg(k, private.demo_shift(v, p_days)) from jsonb_each(j) e(k, v)), '{}'::jsonb);
    when 'array' then
      return coalesce((select jsonb_agg(private.demo_shift(v, p_days) order by n) from jsonb_array_elements(j) with ordinality a(v, n)), '[]'::jsonb);
    when 'string' then
      s := j #>> '{}';
      if s ~ '^\d{4}-\d{2}-\d{2}$' then return to_jsonb((s::date + p_days)::text); end if;
      if s ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' then return to_jsonb(s::timestamptz + make_interval(days => p_days)); end if;
      return j;
    else
      return j;
  end case;
end;
$$;

create or replace function private.seed_demo()
returns void language plpgsql security definer set search_path = '' as $$
declare
  seed private.demo_seed%rowtype;
  shift integer;
  step jsonb;
  tbl text;
  cols text;
  sets text;
  rws jsonb;
begin
  select * into seed from private.demo_seed where id = 1;
  if not found then raise exception 'No demo seed saved.'; end if;
  shift := ((current_date - seed.base_date) / 7) * 7;
  perform set_config('app.seeding_demo', 'on', true);
  for step in select private.demo_shift(s, shift) from jsonb_array_elements(seed.steps) s loop
    tbl := step ->> 'table';
    if not exists (select 1 from pg_tables where schemaname = 'public' and tablename = tbl) then
      raise exception 'Unknown demo table %', tbl;
    end if;
    if step ->> 'op' = 'insert' then
      -- Rows come either as objects ("rows") or as a column list + value arrays ("columns"/"values");
      -- "defaults" holds values shared by every row.
      if step ? 'columns' then
        select jsonb_agg(coalesce(step -> 'defaults', '{}') || (
                 select jsonb_object_agg(c.k, r.v -> (c.n::integer - 1))
                 from jsonb_array_elements_text(step -> 'columns') with ordinality c(k, n)) order by r.i)
          into rws from jsonb_array_elements(step -> 'values') with ordinality r(v, i);
      else
        select jsonb_agg(coalesce(step -> 'defaults', '{}') || r.v order by r.i) into rws
          from jsonb_array_elements(step -> 'rows') with ordinality r(v, i);
      end if;
      select string_agg(quote_ident(k), ', ') into cols from jsonb_object_keys(rws -> 0) k;
      execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)', tbl, cols, cols, tbl)
        using rws;
    elsif step ->> 'op' = 'update' then
      select string_agg(format('%I = r.%I', k, k), ', ') into sets from jsonb_object_keys(step -> 'set') k;
      execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r where t.id = $2', tbl, sets, tbl)
        using step -> 'set', (step ->> 'id')::uuid;
    else
      raise exception 'Unknown demo step %', step ->> 'op';
    end if;
  end loop;
  perform set_config('app.seeding_demo', 'off', true);
end;
$$;
revoke all on function private.demo_shift(jsonb, integer), private.seed_demo() from public, anon, authenticated, meravo_worker;

-- Owner-only (or an admin SQL session with no signed-in user): wipe the demo brand and seed it again.
create or replace function public.reset_demo(p_owner uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  seed private.demo_seed%rowtype;
  owners uuid[];
begin
  select * into seed from private.demo_seed where id = 1;
  if not found then raise exception 'No demo seed saved.'; end if;
  if caller is not null and not exists (
    select 1 from public.memberships m join public.organizations o on o.id = m.org_id
    where m.org_id = seed.org_id and o.is_demo and m.user_id = caller and m.role = 'owner'
  ) then
    raise exception 'Only the demo brand''s owner can reset it.' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = seed.org_id and not is_demo) then
    raise exception 'Refusing: that brand is not a demo.';
  end if;

  select coalesce(array_agg(user_id), '{}') into owners from public.memberships where org_id = seed.org_id and role = 'owner';
  if caller is null and p_owner is not null then owners := array_append(owners, p_owner); end if;
  if cardinality(owners) = 0 then raise exception 'The demo brand needs an owner.'; end if;

  delete from public.organizations where id = seed.org_id and is_demo; -- cascades to everything in it
  insert into public.organizations (id, name, created_by, is_demo) values (seed.org_id, seed.org_name, owners[1], true);
  insert into public.memberships (org_id, user_id, role) select distinct seed.org_id, u, 'owner' from unnest(owners) u;
  perform private.seed_demo();
  return seed.org_id;
end;
$$;
revoke all on function public.reset_demo(uuid) from public, anon;
grant execute on function public.reset_demo(uuid) to authenticated;

-- Any signed-in visitor can join the demo brand as a member (demo visitors are anonymous users).
create or replace function public.join_demo()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  demo uuid;
begin
  if caller is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select o.id into demo from public.organizations o join private.demo_seed s on s.org_id = o.id where o.is_demo;
  if demo is null then raise exception 'The demo isn''t set up yet.'; end if;
  insert into public.memberships (org_id, user_id, role) values (demo, caller, 'member') on conflict do nothing;
  return demo;
end;
$$;
revoke all on function public.join_demo() from public, anon;
grant execute on function public.join_demo() to authenticated;
