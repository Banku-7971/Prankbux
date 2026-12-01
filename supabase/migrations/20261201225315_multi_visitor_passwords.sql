-- Add named visitor passwords without changing the existing site version or
-- revoking any browser. The legacy password becomes the first entry and the
-- current active browser keeps its existing token and slot.
create table public.visitor_passwords (
  id uuid primary key default gen_random_uuid(),
  label text not null check (
    char_length(label) between 1 and 40 and label = btrim(label) and label !~ '[[:cntrl:]]'
  ),
  password_hash text not null check (password_hash ~ '^scrypt[$][0-9a-f]{32}[$][0-9a-f]{128}$'),
  max_devices integer check (max_devices between 0 and 1000), -- NULL means unlimited, subject to the site-wide cap.
  is_legacy boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  disabled_at timestamptz
);
create unique index visitor_passwords_active_label_idx on public.visitor_passwords (lower(label)) where disabled_at is null;
create unique index visitor_passwords_legacy_idx on public.visitor_passwords (is_legacy) where is_legacy;

alter table public.access_devices add column password_id uuid references public.visitor_passwords(id);
create index access_devices_password_active_idx on public.access_devices (password_id) where revoked_at is null;

with migrated as (
  insert into public.visitor_passwords (label, password_hash, max_devices, is_legacy)
  select 'Original password', site_password_hash, max_devices, true
    from public.access_config where id = 1 and site_password_hash is not null
  returning id
)
update public.access_devices d set password_id = migrated.id
  from migrated, public.access_config c
  where c.id = 1 and d.site_version = c.site_version and d.revoked_at is null and d.password_id is null;

alter table public.visitor_passwords enable row level security;
revoke all on public.visitor_passwords from public, anon, authenticated;
grant select, insert, update on public.visitor_passwords to service_role;

-- Both counters are checked under the same config-row lock used by owner
-- changes. Disabling a password or reducing either limit affects NEW logins
-- only; existing device cookies remain valid until manually revoked.
create function public.api_claim_device_v2(
  p_token_hash text, p_version uuid, p_password uuid, p_password_hash text, p_ip text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cfg public.access_config%rowtype;
  pass public.visitor_passwords%rowtype;
  device uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'unavailable'); end if;
  select * into cfg from public.access_config where id = 1 for update;
  if not found or cfg.site_version <> p_version then return jsonb_build_object('status', 'unavailable'); end if;
  select * into pass from public.visitor_passwords where id = p_password for update;
  if not found or pass.disabled_at is not null or pass.password_hash is distinct from p_password_hash then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if (select count(*) from public.access_devices where site_version = cfg.site_version and revoked_at is null) >= cfg.max_devices then
    perform public.api_log_event('site_login', 'site_full', p_ip, '/login');
    return jsonb_build_object('status', 'full');
  end if;
  if pass.max_devices is not null and
    (select count(*) from public.access_devices where site_version = cfg.site_version and password_id = pass.id and revoked_at is null) >= pass.max_devices then
    perform public.api_log_event('site_login', 'password_full', p_ip, '/login');
    return jsonb_build_object('status', 'full');
  end if;
  insert into public.access_devices (token_hash, site_version, password_id)
    values (p_token_hash, cfg.site_version, pass.id) returning id into device;
  perform public.api_log_event('site_login', 'allowed', p_ip, '/login', device);
  return jsonb_build_object('status', 'allowed', 'id', device);
end;
$$;

-- While the old deployment is still serving, allow its existing login route
-- to work against the migrated password and record which password claimed the
-- slot. No password replacement or automatic logout is performed.
create or replace function public.api_claim_device(p_token_hash text, p_version uuid, p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  legacy public.visitor_passwords%rowtype;
begin
  select * into legacy from public.visitor_passwords where is_legacy = true;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  return public.api_claim_device_v2(p_token_hash, p_version, legacy.id, legacy.password_hash, p_ip);
end;
$$;

-- An admitted browser survives disabling its password and survives a lowered
-- cap; only explicit per-browser revocation invalidates its server-side token.
create or replace function public.api_check_device(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  device uuid;
begin
  select d.id into device from public.access_devices d
    join public.access_config c on c.id = 1 and c.site_version = d.site_version
    where d.token_hash = p_token_hash and d.revoked_at is null;
  if device is not null then
    update public.access_devices set last_seen_at = now()
      where id = device and last_seen_at < now() - interval '5 minutes';
  end if;
  return device;
end;
$$;

create or replace function public.api_set_limit(p_admin_hash text, p_limit integer, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_limit is null or p_limit < 0 or p_limit > 1000 then return false; end if;
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.access_config set max_devices = p_limit, updated_at = now() where id = 1;
  perform public.api_log_event('limit', 'changed', p_ip, '/admin');
  return true;
end;
$$;

-- Disable the old replace-and-revoke RPC. The new admin UI adds named
-- passwords instead. Even an old deployment can no longer accidentally sign
-- everyone out by calling the old RPC during or after the rollout.
create or replace function public.api_set_site_password(p_admin_hash text, p_hash text, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  return false;
end;
$$;

create function public.api_add_site_password(
  p_admin_hash text, p_label text, p_hash text, p_limit integer, p_ip text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  created uuid;
begin
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return jsonb_build_object('status', 'unauthorized'); end if;
  if p_label is null or char_length(p_label) not between 1 and 40 or p_label <> btrim(p_label) or
    p_label ~ '[[:cntrl:]]' or p_hash is null or p_hash !~ '^scrypt[$][0-9a-f]{32}[$][0-9a-f]{128}$' or
    (p_limit is not null and (p_limit < 0 or p_limit > 1000)) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from public.visitor_passwords where lower(label) = lower(p_label) and disabled_at is null) then
    return jsonb_build_object('status', 'duplicate_label');
  end if;
  if (select count(*) from public.visitor_passwords where disabled_at is null) >= 50 then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into public.visitor_passwords (label, password_hash, max_devices)
    values (p_label, p_hash, p_limit) returning id into created;
  perform public.api_log_event('site_password', 'added', p_ip, '/admin');
  return jsonb_build_object('status', 'created', 'id', created);
end;
$$;

create function public.api_set_password_limit(
  p_admin_hash text, p_password uuid, p_limit integer, p_ip text
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  if p_limit is not null and (p_limit < 0 or p_limit > 1000) then return false; end if;
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.visitor_passwords set max_devices = p_limit, updated_at = now()
    where id = p_password and disabled_at is null;
  get diagnostics changed = row_count;
  if changed = 0 then return false; end if;
  perform public.api_log_event('site_password', 'limit_changed', p_ip, '/admin');
  return true;
end;
$$;

create function public.api_disable_site_password(p_admin_hash text, p_password uuid, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.visitor_passwords set disabled_at = now(), updated_at = now()
    where id = p_password and disabled_at is null;
  get diagnostics changed = row_count;
  if changed = 0 then return false; end if;
  perform public.api_log_event('site_password', 'disabled', p_ip, '/admin');
  return true;
end;
$$;

revoke execute on function public.api_claim_device_v2(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.api_add_site_password(text, text, text, integer, text) from public, anon, authenticated;
revoke execute on function public.api_set_password_limit(text, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.api_disable_site_password(text, uuid, text) from public, anon, authenticated;
grant execute on function public.api_claim_device_v2(text, uuid, uuid, text, text) to service_role;
grant execute on function public.api_add_site_password(text, text, text, integer, text) to service_role;
grant execute on function public.api_set_password_limit(text, uuid, integer, text) to service_role;
grant execute on function public.api_disable_site_password(text, uuid, text) to service_role;
