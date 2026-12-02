-- A visitor may release only the browser slot represented by their own
-- random HttpOnly session cookie. This does not disable any visitor password
-- or affect other admitted browsers or the owner's session.
create function public.api_end_device_session(p_token_hash text, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  ended uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  update public.access_devices d set revoked_at = now()
    where d.token_hash = p_token_hash and d.revoked_at is null
      and exists (select 1 from public.access_config c where c.id = 1 and c.site_version = d.site_version)
    returning d.id into ended;
  if ended is null then return false; end if;
  perform public.api_log_event('revoke', 'visitor_logout', p_ip, '/api/auth/site/logout', ended);
  return true;
end;
$$;

revoke execute on function public.api_end_device_session(text, text) from public, anon, authenticated;
grant execute on function public.api_end_device_session(text, text) to service_role;
