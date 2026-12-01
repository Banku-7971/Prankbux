-- Additional, bounded visit diagnostics. This does not change any password,
-- cap, session cookie, active browser, or previous audit record. All details
-- live in access_events and inherit its existing 90-day deletion schedule.
-- Browsers may spoof these hints; proxy geolocation is approximate, not GPS.
alter table public.access_events
  add column user_agent text check (char_length(user_agent) <= 512),
  add column accept_language text check (char_length(accept_language) <= 128),
  add column referrer_origin text check (char_length(referrer_origin) <= 255),
  add column country text check (char_length(country) <= 2),
  add column region text check (char_length(region) <= 100),
  add column city text check (char_length(city) <= 100),
  add column geo_timezone text check (char_length(geo_timezone) <= 64),
  add column client_info jsonb check (
    jsonb_typeof(client_info) = 'object' and octet_length(client_info::text) <= 1536
  );

-- A separate RPC keeps the old five-argument logger and all existing SQL
-- callers working. Only the server-side service role can record visit data.
create function public.api_log_request(
  p_kind text, p_outcome text, p_ip text, p_path text, p_device uuid, p_details jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_events where occurred_at < now() - interval '90 days';
  delete from public.login_attempts where last_attempt < now() - interval '1 day';
  -- A page can report its screen size after rendering. Limit browser-detail
  -- updates to one per browser per five minutes, even if a caller spams POST.
  if p_kind = 'site_open' and p_outcome = 'browser_details' and p_device is not null and exists (
    select 1 from public.access_events
    where device_id = p_device and kind = 'site_open' and outcome = 'browser_details'
      and occurred_at >= now() - interval '5 minutes'
  ) then return; end if;
  insert into public.access_events (
    kind, outcome, ip, path, device_id, user_agent, accept_language,
    referrer_origin, country, region, city, geo_timezone, client_info
  ) values (
    p_kind, left(p_outcome, 32), nullif(left(p_ip, 45), ''), left(p_path, 100), p_device,
    nullif(left(p_details->>'user_agent', 512), ''),
    nullif(left(p_details->>'accept_language', 128), ''),
    nullif(left(p_details->>'referrer_origin', 255), ''),
    nullif(left(p_details->>'country', 2), ''),
    nullif(left(p_details->>'region', 100), ''),
    nullif(left(p_details->>'city', 100), ''),
    nullif(left(p_details->>'geo_timezone', 64), ''),
    case when jsonb_typeof(p_details->'client_info') = 'object' then p_details->'client_info' else null end
  );
end;
$$;

revoke execute on function public.api_log_request(text, text, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.api_log_request(text, text, text, text, uuid, jsonb) to service_role;
