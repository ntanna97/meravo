-- Fix: inside complete_shopify_connection the result column "org_id" clashed with the table column of the
-- same name ("column reference is ambiguous"), which broke finishing every Shopify approval. Qualify it.
create or replace function private.complete_shopify_connection(p_state_hash text, p_shop text, p_code text)
returns table (attempt_id uuid, org_id uuid) language plpgsql security definer set search_path = '' as $$
declare a private.shopify_oauth_attempts%rowtype;
begin
  select * into a from private.shopify_oauth_attempts t where t.state_hash = p_state_hash and t.user_id = auth.uid();
  if a.id is null or not private.is_owner(a.org_id) then raise exception 'Invalid approval' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.org_id::text || 'shopify', 0));
  select * into a from private.shopify_oauth_attempts t where t.id = a.id for update;
  if a.consumed_at is not null or a.expires_at <= now() or a.shop_domain <> p_shop
     or not exists (select 1 from public.shopify_connections c where c.org_id = a.org_id and c.active_attempt = a.id) then
    raise exception 'Approval expired';
  end if;
  if p_code is null or length(p_code) not between 1 and 512 then raise exception 'Invalid code'; end if;
  update private.shopify_oauth_attempts t set consumed_at = now(), code_secret = vault.create_secret(p_code) where t.id = a.id;
  update public.shopify_connections c set status = 'checking', shop_domain = a.shop_domain, error = null, updated_at = now() where c.org_id = a.org_id;
  return query select a.id, a.org_id;
end $$;
