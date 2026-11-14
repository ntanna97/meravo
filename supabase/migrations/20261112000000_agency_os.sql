-- Agency OS (design: docs/superpowers/specs/2026-11-12-agency-os-design.md), phases 1, 2, 3 and 5.
-- Running a client's paid media: guardrails, a monthly media plan, change sets that must be approved before they
-- are exported for the ad platform's bulk tool, and a weekly client report shared by private link.
-- Everything is append-only: nothing below can be edited or deleted, only added to (a report link can be turned off).
--   client_settings        newest row per brand wins (owner): daily budget limit, client sign-off
--   media_plans            every save is a new version (member); media_plan_approvals locks one (owner)
--   change_sets            proposed changes (member); change_set_decisions approves/rejects once (owner, guardrails
--                          re-checked here); change_set_events records "exported" and "applied"
--   client_reports         a frozen weekly report + private link; public.shared_client_report(token) is the only way in
-- Meravo still never changes an ad account itself: an approved change set is exported and applied by a person.

-- ---------------------------------------------------------------------------
-- Guardrails
-- ---------------------------------------------------------------------------
create table public.client_settings (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations (id) on delete cascade,
  max_daily_change_pct  integer not null default 20 check (max_daily_change_pct between 1 and 100),
  client_signoff        boolean not null default false,
  created_by            uuid default auth.uid(),
  created_at            timestamptz not null default now()
);
create index client_settings_latest on public.client_settings (org_id, created_at desc);

create or replace function private.stamp_agency_row()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then new.created_by := (select auth.uid()); end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_agency_row() from public, anon, authenticated;

-- Newest guardrails for a brand (defaults when none were saved).
create or replace function private.client_guardrails(p_org uuid, out max_pct integer, out signoff boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.max_daily_change_pct from public.client_settings s where s.org_id = p_org order by s.created_at desc, s.id desc limit 1), 20),
         coalesce((select s.client_signoff from public.client_settings s where s.org_id = p_org order by s.created_at desc, s.id desc limit 1), false);
$$;
revoke all on function private.client_guardrails(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Media plans
-- ---------------------------------------------------------------------------
create table public.media_plans (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  month        date not null check (extract(day from month) = 1),
  version      integer not null default 0,
  total_usd    numeric(12,2) not null check (total_usd > 0 and total_usd <= 100000000),
  channels     jsonb not null check (jsonb_typeof(channels) = 'array' and jsonb_array_length(channels) between 1 and 12),
  target_roas  numeric(8,2) check (target_roas is null or target_roas > 0),
  target_cpa   numeric(10,2) check (target_cpa is null or target_cpa > 0),
  target_mer   numeric(8,2) check (target_mer is null or target_mer > 0),
  note         text check (note is null or char_length(note) <= 1000),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, month, version)
);

create or replace function private.check_media_plan()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c jsonb; total numeric := 0; names text[] := '{}'; nm text;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  for c in select * from jsonb_array_elements(new.channels) loop
    nm := lower(trim(coalesce(c ->> 'channel', '')));
    if jsonb_typeof(c) <> 'object' or nm = '' or char_length(nm) > 80 or jsonb_typeof(c -> 'budget') is distinct from 'number' or (c ->> 'budget')::numeric < 0 then
      raise exception 'Every channel needs a name and a budget of $0 or more.' using errcode = 'check_violation';
    end if;
    if nm = any(names) then
      raise exception 'Each channel can appear once in a plan.' using errcode = 'check_violation';
    end if;
    names := names || nm;
    total := total + (c ->> 'budget')::numeric;
  end loop;
  if abs(total - new.total_usd) > 1 then
    raise exception 'The channel budgets must add up to the total.' using errcode = 'check_violation';
  end if;
  new.version := coalesce((select max(p.version) from public.media_plans p where p.org_id = new.org_id and p.month = new.month), 0) + 1;
  new.created_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_media_plan() from public, anon, authenticated;
create trigger media_plans_check before insert on public.media_plans for each row execute function private.check_media_plan();
create trigger media_plans_refuse_demo before insert on public.media_plans for each row execute function private.refuse_demo_spend();

create table public.media_plan_approvals (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  plan_id      uuid not null unique,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (plan_id, org_id) references public.media_plans (id, org_id) on delete cascade
);
create or replace function private.check_owner_row()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner(new.org_id) then
    raise exception 'Only an owner can do this.' using errcode = 'insufficient_privilege';
  end if;
  new.created_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_owner_row() from public, anon, authenticated;
create trigger media_plan_approvals_check before insert on public.media_plan_approvals for each row execute function private.check_owner_row();
create trigger client_settings_check before insert on public.client_settings for each row execute function private.check_owner_row();
create trigger client_settings_refuse_demo before insert on public.client_settings for each row execute function private.refuse_demo_spend();

-- ---------------------------------------------------------------------------
-- Change sets
-- ---------------------------------------------------------------------------
create table public.change_sets (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  platform    text not null check (platform in ('google', 'meta', 'tiktok')),
  title       text not null check (char_length(trim(title)) between 1 and 120),
  note        text check (note is null or char_length(note) <= 1000),
  source      text not null default 'manual' check (source in ('manual', 'pacing', 'negatives')),
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 200),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (id, org_id)
);
create index change_sets_org_idx on public.change_sets (org_id, created_at desc);

create or replace function private.check_change_set()
returns trigger language plpgsql security definer set search_path = '' as $$
declare it jsonb; k text;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  for it in select * from jsonb_array_elements(new.items) loop
    k := it ->> 'kind';
    if jsonb_typeof(it) <> 'object' or trim(coalesce(it ->> 'campaign', '')) = '' or char_length(it ->> 'campaign') > 200 then
      raise exception 'Every change needs a campaign.' using errcode = 'check_violation';
    end if;
    if k = 'budget' then
      if jsonb_typeof(it -> 'from') is distinct from 'number' or jsonb_typeof(it -> 'to') is distinct from 'number'
         or (it ->> 'from')::numeric < 0 or (it ->> 'to')::numeric < 0 or (it ->> 'from')::numeric = (it ->> 'to')::numeric then
        raise exception 'A budget change needs a current and a new budget that differ.' using errcode = 'check_violation';
      end if;
    elsif k = 'status' then
      if (it ->> 'to') is null or (it ->> 'to') not in ('paused', 'enabled') then
        raise exception 'A status change is pause or resume.' using errcode = 'check_violation';
      end if;
    elsif k = 'negative' then
      if new.platform <> 'google' or trim(coalesce(it ->> 'keyword', '')) = '' or char_length(it ->> 'keyword') > 80
         or (it ->> 'match') is null or (it ->> 'match') not in ('exact', 'phrase', 'broad') then
        raise exception 'A negative keyword needs a keyword and a match type, on Google Ads.' using errcode = 'check_violation';
      end if;
    else
      raise exception 'Unknown kind of change.' using errcode = 'check_violation';
    end if;
  end loop;
  new.created_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_change_set() from public, anon, authenticated;
create trigger change_sets_check before insert on public.change_sets for each row execute function private.check_change_set();
create trigger change_sets_refuse_demo before insert on public.change_sets for each row execute function private.refuse_demo_spend();

-- One decision per change set, by an owner. Approval re-checks the daily budget limit in the database, so no
-- screen or script can approve a bigger move, and stamps a fingerprint of exactly what was approved.
create table public.change_set_decisions (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations (id) on delete cascade,
  set_id                uuid not null unique,
  decision              text not null check (decision in ('approve', 'reject')),
  note                  text check (note is null or char_length(note) <= 1000),
  client_ok_by          text check (client_ok_by is null or char_length(client_ok_by) <= 120),
  fingerprint           text,
  max_daily_change_pct  integer,
  created_by            uuid default auth.uid(),
  created_at            timestamptz not null default now(),
  foreign key (set_id, org_id) references public.change_sets (id, org_id) on delete cascade
);

create or replace function private.check_change_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; g record; it jsonb; a numeric; b numeric;
begin
  if not private.is_owner(new.org_id) then
    raise exception 'Only an owner can approve or reject changes.' using errcode = 'insufficient_privilege';
  end if;
  select * into s from public.change_sets c where c.id = new.set_id and c.org_id = new.org_id;
  if s is null then
    raise exception 'That change set does not exist.' using errcode = 'check_violation';
  end if;
  select * into g from private.client_guardrails(new.org_id);
  if new.decision = 'approve' then
    for it in select * from jsonb_array_elements(s.items) loop
      if it ->> 'kind' = 'budget' then
        a := (it ->> 'from')::numeric; b := (it ->> 'to')::numeric;
        if a = 0 or abs(b - a) / a > g.max_pct / 100.0 then
          raise exception 'A budget in this set moves more than this client''s limit of % percent in one day.', g.max_pct using errcode = 'check_violation';
        end if;
      end if;
    end loop;
    if g.signoff and trim(coalesce(new.client_ok_by, '')) = '' then
      raise exception 'This client signs off every change: record who at the client said yes.' using errcode = 'check_violation';
    end if;
  end if;
  new.fingerprint := encode(sha256(convert_to(s.platform || s.items::text, 'UTF8')), 'hex');
  new.max_daily_change_pct := g.max_pct;
  new.client_ok_by := nullif(trim(coalesce(new.client_ok_by, '')), '');
  new.created_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_change_decision() from public, anon, authenticated;
create trigger change_set_decisions_check before insert on public.change_set_decisions for each row execute function private.check_change_decision();

-- What happened to an approved set: its file was downloaded, and a person said they applied it.
create table public.change_set_events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  set_id      uuid not null,
  kind        text not null check (kind in ('exported', 'applied')),
  applied_on  date,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (set_id, org_id) references public.change_sets (id, org_id) on delete cascade
);
create unique index change_set_applied_once on public.change_set_events (set_id) where kind = 'applied';
create index change_set_events_set_idx on public.change_set_events (set_id, created_at);

create or replace function private.check_change_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.change_set_decisions d where d.set_id = new.set_id and d.org_id = new.org_id and d.decision = 'approve') then
    raise exception 'Only an approved change set can be exported or applied.' using errcode = 'check_violation';
  end if;
  new.applied_on := case when new.kind = 'applied' then (now() at time zone 'America/New_York')::date end;
  new.created_by := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_change_event() from public, anon, authenticated;
create trigger change_set_events_check before insert on public.change_set_events for each row execute function private.check_change_event();

-- ---------------------------------------------------------------------------
-- Weekly client report: a frozen snapshot, shared by a private link (same rules as brief links)
-- ---------------------------------------------------------------------------
create table public.client_reports (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  week_to         date not null,
  body            jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) < 200000),
  token           text not null unique default encode(extensions.gen_random_bytes(32), 'hex') check (token ~ '^[a-f0-9]{64}$'),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '30 days',
  revoked_at      timestamptz,
  open_count      integer not null default 0,
  last_opened_at  timestamptz
);
create index client_reports_org_idx on public.client_reports (org_id, created_at desc);

create or replace function private.check_client_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_member(new.org_id) then
      raise exception 'permission denied' using errcode = 'insufficient_privilege';
    end if;
    new.token := encode(extensions.gen_random_bytes(32), 'hex');
    new.created_by := (select auth.uid());
    new.created_at := now(); new.expires_at := now() + interval '30 days';
    new.revoked_at := null; new.open_count := 0; new.last_opened_at := null;
    return new;
  end if;
  if new.revoked_at is distinct from old.revoked_at then
    if old.revoked_at is not null then
      raise exception 'This link is already off.' using errcode = 'check_violation';
    end if;
    new.revoked_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_client_report() from public, anon, authenticated;
create trigger client_reports_check before insert or update on public.client_reports for each row execute function private.check_client_report();
create trigger client_reports_refuse_demo before insert on public.client_reports for each row execute function private.refuse_demo_spend();

create or replace function public.shared_client_report(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select c.*, o.name as brand_name into r from public.client_reports c join public.organizations o on o.id = c.org_id where c.token = p_token;
  if r is null or r.revoked_at is not null or r.expires_at <= now() then return null; end if;
  update public.client_reports set open_count = open_count + 1, last_opened_at = now() where id = r.id;
  return jsonb_build_object('brand', r.brand_name, 'week_to', r.week_to, 'body', r.body, 'created_at', r.created_at, 'expires_at', r.expires_at);
end;
$$;
revoke all on function public.shared_client_report(text) from public;
grant execute on function public.shared_client_report(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- History + locks
-- ---------------------------------------------------------------------------
create trigger client_settings_audit after insert on public.client_settings for each row execute function private.write_audit_event();
create trigger media_plan_approvals_audit after insert on public.media_plan_approvals for each row execute function private.write_audit_event();
create trigger change_set_decisions_audit after insert on public.change_set_decisions for each row execute function private.write_audit_event();
create trigger change_set_events_audit after insert on public.change_set_events for each row execute function private.write_audit_event();
create trigger client_reports_audit after insert or update on public.client_reports for each row execute function private.write_audit_event();

do $rls$
declare t text;
begin
  foreach t in array array['client_settings', 'media_plans', 'media_plan_approvals', 'change_sets', 'change_set_decisions', 'change_set_events', 'client_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "members read %s" on public.%I for select to authenticated using ((select private.is_member(org_id)))', t, t);
    execute format('create policy "kitchen reads its brand %s" on public.%I for select to meravo_worker using (org_id = (select private.worker_org()))', t, t);
    execute format('revoke all on public.%I from anon, authenticated, meravo_worker', t);
    execute format('grant select on public.%I to authenticated, meravo_worker', t);
  end loop;
  -- Members add plans, change sets, events and reports; owners add settings, plan approvals and decisions.
  foreach t in array array['media_plans', 'change_sets', 'change_set_events', 'client_reports'] loop
    execute format('create policy "members add %s" on public.%I for insert to authenticated with check ((select private.is_member(org_id)))', t, t);
  end loop;
  foreach t in array array['client_settings', 'media_plan_approvals', 'change_set_decisions'] loop
    execute format('create policy "owners add %s" on public.%I for insert to authenticated with check ((select private.is_owner(org_id)))', t, t);
  end loop;
end
$rls$;

-- A report link can only be turned off (the trigger above allows nothing else).
create policy "members turn report links off" on public.client_reports for update to authenticated
  using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));

grant insert (org_id, max_daily_change_pct, client_signoff) on public.client_settings to authenticated;
grant insert (org_id, month, total_usd, channels, target_roas, target_cpa, target_mer, note) on public.media_plans to authenticated;
grant insert (org_id, plan_id) on public.media_plan_approvals to authenticated;
grant insert (org_id, platform, title, note, source, items) on public.change_sets to authenticated;
grant insert (org_id, set_id, decision, note, client_ok_by) on public.change_set_decisions to authenticated;
grant insert (org_id, set_id, kind) on public.change_set_events to authenticated;
grant insert (org_id, week_to, body) on public.client_reports to authenticated;
grant update (revoked_at) on public.client_reports to authenticated;
