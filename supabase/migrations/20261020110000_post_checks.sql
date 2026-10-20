-- Step 30: post check. When a creator has posted, the brand pastes the TikTok link; the kitchen reads the
-- caption, transcribes what is said and shown (Gemini), and plain code decides Pass / Have a look /
-- Needs a fix / Take it down. Meravo never contacts the creator: it drafts a message to copy.
-- * creator_posts: the posted links (per brand, per creator × product). Only for creators marked "posted".
-- * post_checks: one row per check (re-checking adds a row). Kitchen fills the result.

create table public.creator_posts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations (id) on delete cascade,
  creator_id     uuid not null,
  product_id     uuid not null,
  hypothesis_id  uuid,
  url            text not null check (url ~ '^https://(www\.tiktok\.com/@[a-z0-9._]{2,24}/video/[0-9]{8,25}|(vm|vt)\.tiktok\.com/[A-Za-z0-9]{5,20}/|www\.tiktok\.com/t/[A-Za-z0-9]{5,20}/)$'),
  tiktok_id      text check (tiktok_id is null or tiktok_id ~ '^[0-9]{8,25}$'),
  added_by       uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (org_id, url),
  unique (id, org_id),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade,
  foreign key (product_id, org_id) references public.products (id, org_id) on delete cascade,
  foreign key (hypothesis_id, org_id) references public.creative_hypotheses (id, org_id) on delete set null (hypothesis_id)
);
create index creator_posts_creator_idx on public.creator_posts (creator_id, product_id);

create or replace function private.check_creator_post()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.creator_pipeline_events e
                 where e.creator_id = new.creator_id and e.product_id = new.product_id and e.org_id = new.org_id
                   and e.stage in ('posted', 'measured')) then
    raise exception 'Mark this creator as "Posted" before adding their video.' using errcode = 'check_violation';
  end if;
  new.added_by := (select auth.uid());
  new.tiktok_id := case when new.url ~ '/video/[0-9]+$' then substring(new.url from '/video/([0-9]+)$') else null end;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_creator_post() from public, anon, authenticated;
create trigger creator_posts_check before insert on public.creator_posts
  for each row execute function private.check_creator_post();
create trigger creator_posts_audit after insert on public.creator_posts
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
create table public.post_checks (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  post_id         uuid not null,
  requested_by    uuid default auth.uid(),
  status          text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed', 'blocked')),
  verdict         text check (verdict is null or verdict in ('pass', 'check', 'fix', 'take_down')),
  findings        jsonb not null default '[]' check (jsonb_typeof(findings) = 'array'),
  disclosure      jsonb,
  transcript      jsonb,
  summary         text check (summary is null or char_length(summary) <= 1000),
  caption         text check (caption is null or char_length(caption) <= 5000),
  posted_by       text check (posted_by is null or char_length(posted_by) <= 100),
  platform_label  boolean,
  duration_s      numeric(7, 2),
  cost_usd        numeric(10, 4) not null default 0,
  model           text,
  version         integer,
  error           text check (error is null or char_length(error) <= 500),
  run_id          text,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  foreign key (post_id, org_id) references public.creator_posts (id, org_id) on delete cascade
);
create index post_checks_post_idx on public.post_checks (post_id, created_at desc);
-- One check at a time per post.
create unique index post_checks_one_active on public.post_checks (post_id) where status in ('pending', 'running');

create or replace function private.check_post_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  -- Requests always start empty; only the kitchen writes results.
  new.requested_by := (select auth.uid());
  new.status := 'pending';
  new.verdict := null; new.findings := '[]'; new.disclosure := null; new.transcript := null; new.summary := null;
  new.caption := null; new.posted_by := null; new.platform_label := null; new.duration_s := null; new.cost_usd := 0;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.check_post_check() from public, anon, authenticated;
create trigger post_checks_check before insert on public.post_checks
  for each row execute function private.check_post_check();
create trigger post_checks_refuse_demo before insert on public.post_checks
  for each row execute function private.refuse_demo_spend();
create trigger post_checks_audit after insert on public.post_checks
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.creator_posts enable row level security;
alter table public.post_checks enable row level security;

create policy "members read posts" on public.creator_posts
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members add posts" on public.creator_posts
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand posts" on public.creator_posts
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen fills its brand post ids" on public.creator_posts
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

create policy "members read post checks" on public.post_checks
  for select to authenticated using ((select private.is_member(org_id)));
create policy "members request post checks" on public.post_checks
  for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand post checks" on public.post_checks
  for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen fills its brand post checks" on public.post_checks
  for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

revoke all on public.creator_posts from anon, authenticated, meravo_worker;
revoke all on public.post_checks from anon, authenticated, meravo_worker;
grant select on public.creator_posts to authenticated, meravo_worker;
grant insert (org_id, creator_id, product_id, hypothesis_id, url) on public.creator_posts to authenticated;
grant update (tiktok_id) on public.creator_posts to meravo_worker;
grant select on public.post_checks to authenticated, meravo_worker;
grant insert (org_id, post_id) on public.post_checks to authenticated;
grant update (status, verdict, findings, disclosure, transcript, summary, caption, posted_by, platform_label, duration_s,
              cost_usd, model, version, error, run_id, completed_at) on public.post_checks to meravo_worker;
