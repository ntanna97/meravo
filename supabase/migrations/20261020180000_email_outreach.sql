-- Step 37: outreach on every channel. Email is sent automatically (Resend) once a message is approved;
-- Instagram and WhatsApp get one-click links (their rules don't allow automated cold messages).
-- * creator_contacts: how to reach a creator (email / Instagram / WhatsApp) and where it came from.
-- * email_settings: one per brand (owner-only): sender, reply domain, postal address (required by law), daily cap.
-- * email_sends: one per approved message × email address; the kitchen sends it and records it in
--   creator_messages. Every email carries an unsubscribe link (random token people can't read); unsubscribing
--   or a spam complaint puts the creator on do-not-contact.

create extension if not exists pgcrypto with schema extensions;

create table public.creator_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  creator_id  uuid not null,
  channel     text not null check (channel in ('email', 'instagram', 'whatsapp')),
  value       text not null check (
                (channel = 'email' and value ~ '^[a-z0-9._%+\-]{1,64}@[a-z0-9.\-]{1,190}\.[a-z]{2,24}$')
             or (channel = 'instagram' and value ~ '^[a-z0-9._]{1,30}$')
             or (channel = 'whatsapp' and value ~ '^\+[1-9][0-9]{7,14}$')),
  source      text not null check (source in ('creator_bio', 'creator_shared', 'brand_entered')),
  retired_at  timestamptz,
  added_by    uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, creator_id, channel, value),
  unique (id, org_id),
  foreign key (creator_id, org_id) references public.brand_creators (id, org_id) on delete cascade
);

create or replace function private.check_creator_contact()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    new.added_by := (select auth.uid()); new.created_at := now(); new.retired_at := null;
  elsif new.retired_at is not null then
    new.retired_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_creator_contact() from public, anon, authenticated;
create trigger creator_contacts_check before insert or update on public.creator_contacts
  for each row execute function private.check_creator_contact();
create trigger creator_contacts_audit after insert or update on public.creator_contacts
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
create table public.email_settings (
  org_id          uuid primary key references public.organizations (id) on delete cascade,
  from_name       text not null check (char_length(from_name) between 1 and 80),
  from_email      text not null check (from_email ~ '^[a-z0-9._%+\-]{1,64}@[a-z0-9.\-]{1,190}\.[a-z]{2,24}$'),
  reply_domain    text not null check (reply_domain ~ '^[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?)+$'),
  postal_address  text not null check (char_length(postal_address) between 10 and 300),
  daily_limit     integer not null default 40 check (daily_limit between 1 and 500),
  enabled         boolean not null default false,
  updated_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now()
);

create or replace function private.check_email_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not private.is_owner(new.org_id) then
    raise exception 'Only a brand owner can change email settings.' using errcode = 'insufficient_privilege';
  end if;
  new.updated_by := (select auth.uid()); new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_email_settings() from public, anon, authenticated;
create trigger email_settings_check before insert or update on public.email_settings
  for each row execute function private.check_email_settings();
create trigger email_settings_refuse_demo before insert on public.email_settings
  for each row execute function private.refuse_demo_spend();
create trigger email_settings_audit after insert or update on public.email_settings
  for each row execute function private.write_audit_event();

-- ---------------------------------------------------------------------------
create table public.email_sends (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  approval_id        uuid not null,
  contact_id         uuid not null,
  creator_id         uuid,
  product_id         uuid,
  kind               text not null check (kind in ('invitation', 'follow_up', 'reply')),
  subject_hint       text check (subject_hint is null or char_length(subject_hint) <= 120),
  status             text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'blocked')),
  provider_id        text,
  reply_token        text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  unsubscribe_token  text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  requested_by       uuid default auth.uid(),
  error              text check (error is null or char_length(error) <= 500),
  run_id             text,
  created_at         timestamptz not null default now(),
  sent_at            timestamptz,
  updated_at         timestamptz not null default now(),
  foreign key (approval_id, org_id) references public.creator_outreach_approvals (id, org_id) on delete cascade,
  foreign key (contact_id, org_id) references public.creator_contacts (id, org_id) on delete cascade
);
-- The same approved message goes to the same address once.
create unique index email_sends_once on public.email_sends (approval_id, contact_id) where status not in ('failed', 'blocked');
create index email_sends_org_day on public.email_sends (org_id, created_at);

create or replace function private.check_email_send()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a record; c record; s record;
begin
  if (select auth.uid()) is not null and not private.is_member(new.org_id) then
    raise exception 'permission denied' using errcode = 'insufficient_privilege';
  end if;
  select creator_id, product_id into a from public.creator_outreach_approvals where id = new.approval_id and org_id = new.org_id;
  select creator_id, channel, retired_at into c from public.creator_contacts where id = new.contact_id and org_id = new.org_id;
  if a is null or c is null then return new; end if; -- the foreign keys refuse it
  if c.creator_id <> a.creator_id or c.channel <> 'email' or c.retired_at is not null then
    raise exception 'Pick a current email address for this creator.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.creator_relationships r where r.creator_id = a.creator_id and r.org_id = new.org_id and r.status = 'do_not_contact') then
    raise exception 'This creator is on your do-not-contact list.' using errcode = 'check_violation';
  end if;
  select enabled into s from public.email_settings where org_id = new.org_id;
  if s is null or not s.enabled then
    raise exception 'Email sending isn''t switched on yet (Creators → Email settings).' using errcode = 'check_violation';
  end if;
  new.creator_id := a.creator_id; new.product_id := a.product_id;
  new.status := 'queued'; new.provider_id := null; new.error := null; new.sent_at := null;
  new.reply_token := encode(extensions.gen_random_bytes(16), 'hex');
  new.unsubscribe_token := encode(extensions.gen_random_bytes(32), 'hex');
  new.requested_by := (select auth.uid());
  new.created_at := now(); new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_email_send() from public, anon, authenticated;
create trigger email_sends_check before insert on public.email_sends
  for each row execute function private.check_email_send();
create trigger email_sends_refuse_demo before insert on public.email_sends
  for each row execute function private.refuse_demo_spend();
create trigger email_sends_audit after insert on public.email_sends
  for each row execute function private.write_audit_event();

-- Anyone holding a valid link can unsubscribe that creator from that brand (and nothing else).
create or replace function public.email_unsubscribe(p_token text)
returns text language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select e.org_id, e.creator_id, o.name into s
    from public.email_sends e join public.organizations o on o.id = e.org_id
    where e.unsubscribe_token = p_token limit 1;
  if s is null then return null; end if;
  update public.creator_relationships set status = 'do_not_contact', dnc_reason = 'Unsubscribed from email'
    where org_id = s.org_id and creator_id = s.creator_id and status <> 'do_not_contact';
  return s.name;
end;
$$;
revoke all on function public.email_unsubscribe(text) from public;
grant execute on function public.email_unsubscribe(text) to anon, authenticated;

-- Kitchen lookups for webhooks (a reply or delivery event arrives without a brand; the token/ID says which).
create or replace function public.email_send_by_reply_token(p_token text)
returns table (send_id uuid, org_id uuid) language sql stable security definer set search_path = '' as $$
  select id, org_id from public.email_sends where reply_token = p_token limit 1;
$$;
create or replace function public.email_send_by_provider_id(p_provider_id text)
returns table (send_id uuid, org_id uuid) language sql stable security definer set search_path = '' as $$
  select id, org_id from public.email_sends where provider_id = p_provider_id limit 1;
$$;
revoke all on function public.email_send_by_reply_token(text), public.email_send_by_provider_id(text) from public, anon, authenticated;
grant execute on function public.email_send_by_reply_token(text), public.email_send_by_provider_id(text) to meravo_worker;

-- Kitchen: a spam complaint or hard bounce stops outreach to that creator (only for its own brand, only ever to "stop").
create or replace function public.email_suppress(p_creator uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update public.creator_relationships set status = 'do_not_contact', dnc_reason = left(p_reason, 200)
  where org_id = private.worker_org() and creator_id = p_creator and status <> 'do_not_contact';
$$;
revoke all on function public.email_suppress(uuid, text) from public, anon, authenticated;
grant execute on function public.email_suppress(uuid, text) to meravo_worker;

-- ---------------------------------------------------------------------------
-- The kitchen records what it sent / received, and can request reply sorting.
create policy "kitchen records its brand messages" on public.creator_messages
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
grant insert (org_id, creator_id, product_id, campaign_id, approval_id, direction, kind, channel, body, status, sent_at)
  on public.creator_messages to meravo_worker;
create policy "kitchen requests reply suggestions" on public.reply_suggestions
  for insert to meravo_worker with check (org_id = (select private.worker_org()));
grant insert (org_id, message_id) on public.reply_suggestions to meravo_worker;

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------
alter table public.creator_contacts enable row level security;
alter table public.email_settings enable row level security;
alter table public.email_sends enable row level security;

create policy "members read contacts" on public.creator_contacts for select to authenticated using ((select private.is_member(org_id)));
create policy "members add contacts" on public.creator_contacts for insert to authenticated with check ((select private.is_member(org_id)));
create policy "members retire contacts" on public.creator_contacts for update to authenticated using ((select private.is_member(org_id))) with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand contacts" on public.creator_contacts for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read email settings" on public.email_settings for select to authenticated using ((select private.is_member(org_id)));
create policy "owners set email settings" on public.email_settings for insert to authenticated with check ((select private.is_owner(org_id)));
create policy "owners change email settings" on public.email_settings for update to authenticated using ((select private.is_owner(org_id))) with check ((select private.is_owner(org_id)));
create policy "kitchen reads its brand email settings" on public.email_settings for select to meravo_worker using (org_id = (select private.worker_org()));

create policy "members read email sends" on public.email_sends for select to authenticated using ((select private.is_member(org_id)));
create policy "members request email sends" on public.email_sends for insert to authenticated with check ((select private.is_member(org_id)));
create policy "kitchen reads its brand email sends" on public.email_sends for select to meravo_worker using (org_id = (select private.worker_org()));
create policy "kitchen updates its brand email sends" on public.email_sends for update to meravo_worker using (org_id = (select private.worker_org())) with check (org_id = (select private.worker_org()));

revoke all on public.creator_contacts, public.email_settings, public.email_sends from anon, authenticated, meravo_worker;
grant select on public.creator_contacts, public.email_settings to authenticated, meravo_worker;
grant insert (org_id, creator_id, channel, value, source) on public.creator_contacts to authenticated;
grant update (retired_at) on public.creator_contacts to authenticated;
grant insert (org_id, from_name, from_email, reply_domain, postal_address, daily_limit, enabled) on public.email_settings to authenticated;
grant update (from_name, from_email, reply_domain, postal_address, daily_limit, enabled) on public.email_settings to authenticated;
-- People see a send's status but never its tokens.
grant select (id, org_id, approval_id, contact_id, creator_id, product_id, kind, subject_hint, status, error, created_at, sent_at, updated_at)
  on public.email_sends to authenticated;
grant select on public.email_sends to meravo_worker;
grant insert (org_id, approval_id, contact_id, kind, subject_hint) on public.email_sends to authenticated;
grant update (status, provider_id, error, run_id, sent_at, updated_at) on public.email_sends to meravo_worker;
