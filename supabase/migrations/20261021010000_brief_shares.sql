-- Step 43: share an APPROVED brief outside Meravo with a private link (no login), creator or agency version.
-- * brief_shares: members create links for approved briefs; a random 64-character token; 30 days; members can
--   only turn a link off (revoked_at). A later "reject" kills every link of that brief (checked on every open).
-- * public.shared_brief(token): the only way in for people without a login. Returns just what that version shows.
-- * Frames of a brief shared in the agency version can be read through signed links by anyone holding the page.

create table public.brief_shares (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  brief_id       uuid not null,
  view           text not null check (view in ('creator', 'agency')),
  token          text not null unique default encode(extensions.gen_random_bytes(32), 'hex') check (token ~ '^[a-f0-9]{64}$'),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '30 days',
  revoked_at     timestamptz,
  open_count     integer not null default 0,
  last_opened_at timestamptz,
  foreign key (brief_id, org_id) references public.reference_briefs (id, org_id) on delete cascade
);
create index brief_shares_brief_idx on public.brief_shares (brief_id, created_at desc);

-- Latest decision on a brief is "approve"?
create or replace function private.brief_approved(p_brief uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select d.decision = 'approve' from public.reference_brief_decisions d where d.brief_id = p_brief order by d.seq desc limit 1), false)
     and exists (select 1 from public.reference_briefs b where b.id = p_brief and b.status = 'completed' and b.guard_status is distinct from 'blocked');
$$;
revoke all on function private.brief_approved(uuid) from public, anon, authenticated;

create or replace function private.check_brief_share()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_member(new.org_id) then
      raise exception 'permission denied' using errcode = 'insufficient_privilege';
    end if;
    if not private.brief_approved(new.brief_id) then
      raise exception 'Only an approved brief can be shared.' using errcode = 'check_violation';
    end if;
    new.token := encode(extensions.gen_random_bytes(32), 'hex');
    new.created_by := (select auth.uid());
    new.created_at := now(); new.expires_at := now() + interval '30 days';
    new.revoked_at := null; new.open_count := 0; new.last_opened_at := null;
    return new;
  end if;
  -- UPDATE: people can only turn a link off, once (open counts change only inside shared_brief).
  if new.revoked_at is distinct from old.revoked_at then
    if old.revoked_at is not null then
      raise exception 'This link is already off.' using errcode = 'check_violation';
    end if;
    new.revoked_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_brief_share() from public, anon, authenticated;
create trigger brief_shares_check before insert or update on public.brief_shares
  for each row execute function private.check_brief_share();
create trigger brief_shares_audit after insert or update on public.brief_shares
  for each row execute function private.write_audit_event();

alter table public.brief_shares enable row level security;
create policy "members read share links" on public.brief_shares for select to authenticated using ((select private.is_member(org_id)));
create policy "members create share links" on public.brief_shares for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members turn share links off" on public.brief_shares for update to authenticated
  using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand share links" on public.brief_shares for select to meravo_worker using (org_id = (select private.worker_org()));
revoke all on public.brief_shares from anon, authenticated, meravo_worker;
grant select on public.brief_shares to authenticated, meravo_worker;
grant insert (org_id, brief_id, view) on public.brief_shares to authenticated;
grant update (revoked_at) on public.brief_shares to authenticated;

-- ---------------------------------------------------------------------------
-- The public way in: a valid, unexpired, not-turned-off link to a brief that is still approved.
-- ---------------------------------------------------------------------------
create or replace function public.shared_brief(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s record; b record; result jsonb; refs jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into s from public.brief_shares where token = p_token;
  if s is null or s.revoked_at is not null or s.expires_at <= now() then return null; end if;
  if not private.brief_approved(s.brief_id) then return null; end if;
  select r.*, o.name as brand_name, o.is_demo, p.name as product_name into b
    from public.reference_briefs r join public.organizations o on o.id = r.org_id join public.products p on p.id = r.product_id
    where r.id = s.brief_id;
  if b is null then return null; end if;

  update public.brief_shares set open_count = open_count + 1, last_opened_at = now() where id = s.id;

  if s.view = 'agency' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'n', array_position(b.teardown_ids, t.id), 'id', t.id, 'cohort', t.cohort, 'competitor', t.competitor_id is not null, 'ad', t.ad_id is not null,
        'creator', t.creator, 'tiktok_id', t.tiktok_id, 'details_url', a.details_url, 'views', t.views, 'gmv_usd', t.gmv_usd,
        'engagement_rate', t.engagement_rate, 'duration_s', t.duration_s, 'summary', t.summary,
        'frames', coalesce((select jsonb_agg(jsonb_build_object('at', f.at_s, 'n', f.n, 'path', f.storage_path) order by f.n)
                            from public.teardown_frames f where f.teardown_id = t.id), '[]'::jsonb))
        order by array_position(b.teardown_ids, t.id)), '[]'::jsonb)
      into refs
      from public.creative_teardowns t left join public.top_ads a on a.id = t.ad_id
      where t.id = any(b.teardown_ids) and t.org_id = b.org_id;
  else
    refs := '[]'::jsonb;
  end if;

  result := jsonb_build_object(
    'view', s.view, 'expires_at', s.expires_at, 'brand', b.brand_name, 'is_demo', b.is_demo, 'product', b.product_name,
    'title', b.title,
    'brief', case when s.view = 'agency' then b.brief else b.brief - 'why_it_works' - 'creator_profile' end,
    'claims', coalesce((select jsonb_agg(c.claim_text order by c.created_at) from public.product_claims c
                        where c.id = any(b.claim_ids) and c.status = 'verified'), '[]'::jsonb),
    'refs', refs);
  return result;
end;
$$;
revoke all on function public.shared_brief(text) from public;
grant execute on function public.shared_brief(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Frames in a brief that is live in the agency version may be read via signed links (the page holds the link;
-- frame paths are made of random ids). Turning the link off, its expiry or a "reject" closes this again.
-- ---------------------------------------------------------------------------
create or replace function public.frame_is_shared(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[];
begin
  parts := string_to_array(p_name, '/');
  if cardinality(parts) <> 3 or parts[1] !~ '^[0-9a-f\-]{36}$' or parts[2] !~ '^[0-9a-f\-]{36}$' then return false; end if;
  return exists (
    select 1 from public.brief_shares s join public.reference_briefs b on b.id = s.brief_id
    where s.view = 'agency' and s.revoked_at is null and s.expires_at > now()
      and b.org_id = parts[1]::uuid and parts[2]::uuid = any(b.teardown_ids) and private.brief_approved(b.id));
end;
$$;
revoke all on function public.frame_is_shared(text) from public;
grant execute on function public.frame_is_shared(text) to anon, authenticated;

create policy "frames of shared agency briefs" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'teardown-frames' and (select public.frame_is_shared(name)));
