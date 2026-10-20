-- Disambiguate the OUT org_id parameter from the unique-index columns.
create or replace function private.complete_tiktok_connection(p_provider text,p_state_hash text,p_code text)
returns table(attempt_id uuid,org_id uuid) language plpgsql security definer set search_path='' as $$
declare a private.tiktok_oauth_attempts%rowtype;
begin
  select * into a from private.tiktok_oauth_attempts where state_hash=p_state_hash and provider=p_provider and user_id=auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || p_provider, 0));
  select * into a from private.tiktok_oauth_attempts where id=a.id for update;
  if a.id is null or a.consumed_at is not null or a.expires_at <= now() or not exists(select 1 from public.tiktok_grants g where g.org_id=a.org_id and g.provider=p_provider and g.active_attempt=a.id) then raise exception 'Approval expired'; end if;
  if p_code is null or length(p_code) not between 1 and 4096 then raise exception 'Invalid code'; end if;
  update private.tiktok_oauth_attempts set consumed_at=now(), code_secret=vault.create_secret(p_code) where id=a.id;
  insert into public.tiktok_connections(org_id,capability,status)
    select a.org_id,c,'checking' from unnest(case when p_provider='shop' then array['shop','affiliate'] else array[p_provider] end) c
    on conflict on constraint tiktok_connections_org_id_capability_key do update set status='checking', error_code=null;
  return query select a.id,a.org_id;
end $$;
