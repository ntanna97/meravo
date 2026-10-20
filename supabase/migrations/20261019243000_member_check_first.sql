-- Fix from lock test 011: these BEFORE-INSERT triggers run before Row-Level Security's
-- insert check, so their own error messages ("already approved", "only approved ideas",
-- "blocked") could tell another brand something about a row it can't see.
-- Now each one first refuses anyone who isn't a member of the row's brand, with the same
-- "permission denied" error RLS would give. (Kitchen/admin sessions have no signed-in user,
-- and the kitchen has no insert grant on these tables anyway.)

create or replace function private.stamp_experiment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  h public.creative_hypotheses%rowtype;
  latest text;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select * into h from public.creative_hypotheses where id = new.hypothesis_id and org_id = new.org_id;
  if not found or h.product_id <> new.product_id then
    raise exception 'That idea does not belong to this product.' using errcode = 'check_violation';
  end if;
  select d.decision into latest from public.hypothesis_decisions d where d.hypothesis_id = h.id order by d.seq desc limit 1;
  if h.guard_status = 'blocked' or latest is distinct from 'approve' then
    raise exception 'Only approved ideas can become tests.' using errcode = 'check_violation';
  end if;
  new.primary_metric := h.primary_metric;
  new.code := 'MRV-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  new.status := 'draft';
  new.approved_by := null; new.approved_at := null; new.manifest_hash := null;
  new.created_at := now();
  return new;
end;
$$;

create or replace function private.stamp_experiment_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e public.experiments%rowtype;
  stops integer;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select * into e from public.experiments where id = new.experiment_id and org_id = new.org_id for update;
  if not found then raise exception 'Unknown test plan.' using errcode = 'check_violation'; end if;
  if e.status <> 'draft' then raise exception 'This test plan was already approved.' using errcode = 'check_violation'; end if;
  select count(*) into stops from jsonb_array_elements(coalesce(e.feasibility -> 'warnings', '[]'::jsonb)) w where w ->> 'level' = 'stop';
  if stops > 0 and not new.accepted_risks then
    raise exception 'This plan has warnings. Tick the box to say you accept them, or change the plan.' using errcode = 'check_violation';
  end if;

  new.manifest := jsonb_build_object(
    'code', e.code, 'experiment_id', e.id, 'product_id', e.product_id, 'hypothesis_id', e.hypothesis_id,
    'primary_metric', e.primary_metric, 'baseline_rate', e.baseline_rate, 'cpm_usd', e.cpm_usd,
    'daily_budget_per_variant_usd', e.daily_budget_per_variant_usd, 'days', e.days, 'start_date', e.start_date,
    'target_lift', e.target_lift, 'variants', e.variants, 'decision_rule', e.decision_rule,
    'feasibility', e.feasibility, 'setup_steps', e.setup_steps);
  new.manifest_hash := encode(sha256(convert_to(new.manifest::text, 'UTF8')), 'hex');
  new.max_spend_usd := e.daily_budget_per_variant_usd * e.days * 2;
  new.created_at := now();

  update public.experiments
  set status = 'approved', approved_by = new.approved_by, approved_at = new.created_at, manifest_hash = new.manifest_hash
  where id = e.id;
  return new;
end;
$$;

create or replace function private.check_hypothesis_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  new.created_at := now();
  if new.decision = 'approve' and exists (
    select 1 from public.creative_hypotheses h where h.id = new.hypothesis_id and h.org_id = new.org_id and h.guard_status = 'blocked'
  ) then
    raise exception 'This idea was blocked by the safety check and cannot be approved.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
