-- A denied reconnect must preserve the previous verified grant. Only a matching
-- owner/provider/state may cancel, and a submitted code cannot be cancelled.
create function private.cancel_tiktok_connection(p_provider text,p_state_hash text)
returns uuid language plpgsql security definer set search_path='' as $$
declare a private.tiktok_oauth_attempts%rowtype; previous_attempt uuid;
begin
  select * into a from private.tiktok_oauth_attempts where provider=p_provider and state_hash=p_state_hash and user_id=auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || p_provider,0));
  select * into a from private.tiktok_oauth_attempts where id=a.id for update;
  if a.id is null or a.consumed_at is not null then raise exception 'Approval already used'; end if;
  select attempt_id into previous_attempt from private.tiktok_credentials where org_id=a.org_id and provider=p_provider;
  update public.tiktok_grants set active_attempt=previous_attempt,updated_at=now() where org_id=a.org_id and provider=p_provider and active_attempt=a.id;
  delete from private.tiktok_oauth_attempts where id=a.id;
  return a.org_id;
end $$;
create function public.cancel_tiktok_connection(p_provider text,p_state_hash text)
returns uuid language sql security invoker set search_path='' as $$ select private.cancel_tiktok_connection(p_provider,p_state_hash) $$;
revoke all on function private.cancel_tiktok_connection(text,text),public.cancel_tiktok_connection(text,text) from public,anon,authenticated,meravo_worker;
grant execute on function private.cancel_tiktok_connection(text,text),public.cancel_tiktok_connection(text,text) to authenticated;
