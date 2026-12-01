-- Sign-out invalidates the server-side admin session, not only its cookie.
-- Applied to the isolated project via SQL after the migration endpoint failed;
-- OR REPLACE lets a subsequent Supabase CLI migration apply safely too.
create or replace function public.api_end_admin_session(p_token_hash text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_sessions set revoked_at = now()
    where token_hash = p_token_hash and revoked_at is null;
end;
$$;
revoke execute on function public.api_end_admin_session(text) from public, anon, authenticated;
grant execute on function public.api_end_admin_session(text) to service_role;
