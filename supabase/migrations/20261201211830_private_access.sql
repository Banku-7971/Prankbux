-- Dedicated access-control database. All browser-facing reads and mutations go
-- through the Next.js server; no Supabase key is ever sent to a browser.
create table public.access_config (
  id integer primary key default 1 check (id = 1),
  admin_password_hash text,
  site_password_hash text,
  site_version uuid not null default gen_random_uuid(),
  max_devices integer not null default 1 check (max_devices between 0 and 1000),
  updated_at timestamptz not null default now()
);
insert into public.access_config (id) values (1);

create table public.access_devices (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  site_version uuid not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index access_devices_active_idx on public.access_devices (site_version, created_at) where revoked_at is null;

create table public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table public.access_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  kind text not null check (kind in ('site_open', 'admin_open', 'site_login', 'admin_login', 'site_password', 'admin_password', 'limit', 'revoke')),
  outcome text not null check (length(outcome) between 1 and 32),
  ip text check (length(ip) <= 45),
  path text not null check (length(path) <= 100),
  device_id uuid references public.access_devices(id) on delete set null
);
create index access_events_time_idx on public.access_events (occurred_at desc);
create index access_events_device_idx on public.access_events (device_id, occurred_at desc);

create table public.login_attempts (
  kind text not null check (kind in ('admin', 'site')),
  ip text not null check (length(ip) between 1 and 45),
  attempts integer not null default 0,
  last_attempt timestamptz not null default now(),
  primary key (kind, ip)
);

-- Defence in depth: even a mistakenly exposed publishable/anon key has no
-- access to the tables or RPCs. Only the server-held service role may call them.
alter table public.access_config enable row level security;
alter table public.access_devices enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.access_events enable row level security;
alter table public.login_attempts enable row level security;
revoke all on public.access_config, public.access_devices, public.admin_sessions, public.access_events, public.login_attempts from public, anon, authenticated;
grant select on public.access_config, public.access_devices, public.access_events to service_role;
grant all on public.access_config, public.access_devices, public.admin_sessions, public.access_events, public.login_attempts to service_role;
grant usage, select on sequence public.access_events_id_seq to service_role;

create function public.api_log_event(p_kind text, p_outcome text, p_ip text, p_path text, p_device uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Retention is enforced on every visit or login; only the last 90 days are
  -- ever returned to the admin dashboard.
  delete from public.access_events where occurred_at < now() - interval '90 days';
  delete from public.login_attempts where last_attempt < now() - interval '1 day';
  insert into public.access_events (kind, outcome, ip, path, device_id)
    values (p_kind, left(p_outcome, 32), nullif(left(p_ip, 45), ''), left(p_path, 100), p_device);
end;
$$;

create function public.api_rate_limit(p_kind text, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  local_count integer;
  global_count integer;
begin
  if p_kind not in ('admin', 'site') or p_ip is null or length(p_ip) not between 1 and 45 then
    return false;
  end if;
  insert into public.login_attempts (kind, ip, attempts) values (p_kind, p_ip, 1)
    on conflict (kind, ip) do update set
      attempts = case when login_attempts.last_attempt < now() - interval '15 minutes' then 1 else login_attempts.attempts + 1 end,
      last_attempt = now()
    returning attempts into local_count;
  insert into public.login_attempts (kind, ip, attempts) values (p_kind, '*', 1)
    on conflict (kind, ip) do update set
      attempts = case when login_attempts.last_attempt < now() - interval '15 minutes' then 1 else login_attempts.attempts + 1 end,
      last_attempt = now()
    returning attempts into global_count;
  return local_count <= case when p_kind = 'admin' then 5 else 8 end
    and global_count <= case when p_kind = 'admin' then 60 else 300 end;
end;
$$;

-- Lock the singleton settings row to make concurrent slot claims and limit
-- changes serializable, including across multiple Vercel instances.
create function public.api_claim_device(p_token_hash text, p_version uuid, p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cfg public.access_config%rowtype;
  device uuid;
begin
  select * into cfg from public.access_config where id = 1 for update;
  if cfg.site_password_hash is null or cfg.site_version <> p_version then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if (select count(*) from public.access_devices where site_version = cfg.site_version and revoked_at is null) >= cfg.max_devices then
    perform public.api_log_event('site_login', 'full', p_ip, '/login');
    return jsonb_build_object('status', 'full');
  end if;
  insert into public.access_devices (token_hash, site_version) values (p_token_hash, p_version) returning id into device;
  perform public.api_log_event('site_login', 'allowed', p_ip, '/login', device);
  return jsonb_build_object('status', 'allowed', 'id', device);
end;
$$;

create function public.api_check_device(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  device uuid;
begin
  select d.id into device from public.access_devices d
  join public.access_config c on c.id = 1 and c.site_version = d.site_version
  where d.token_hash = p_token_hash and d.revoked_at is null and c.site_password_hash is not null;
  if device is not null then
    update public.access_devices set last_seen_at = now()
      where id = device and last_seen_at < now() - interval '5 minutes';
  end if;
  return device;
end;
$$;

create function public.api_create_admin_session(p_token_hash text, p_ip text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  cfg public.access_config%rowtype;
begin
  select * into cfg from public.access_config where id = 1 for update;
  if cfg.admin_password_hash is null and exists (
    select 1 from public.admin_sessions where revoked_at is null and expires_at > now()
  ) then
    perform public.api_log_event('admin_login', 'setup_in_use', p_ip, '/admin/login');
    return 'setup_in_use';
  end if;
  update public.admin_sessions set revoked_at = now() where revoked_at is null;
  insert into public.admin_sessions (token_hash, expires_at)
    values (p_token_hash, now() + case when cfg.admin_password_hash is null then interval '30 minutes' else interval '7 days' end);
  perform public.api_log_event('admin_login', 'allowed', p_ip, '/admin/login');
  return case when cfg.admin_password_hash is null then 'setup' else 'ready' end;
end;
$$;

create function public.api_check_admin_session(p_token_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  state text;
begin
  select case when c.admin_password_hash is null then 'setup' else 'ready' end into state
    from public.admin_sessions a cross join public.access_config c
    where c.id = 1 and a.token_hash = p_token_hash and a.revoked_at is null and a.expires_at > now();
  if state is not null then
    update public.admin_sessions set last_seen_at = now()
      where token_hash = p_token_hash and last_seen_at < now() - interval '5 minutes';
  end if;
  return state;
end;
$$;

create function public.api_set_admin_password(p_session_hash text, p_hash text, p_previous_hash text, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_hash text;
begin
  select admin_password_hash into current_hash from public.access_config where id = 1 for update;
  if current_hash is distinct from p_previous_hash or not exists (
    select 1 from public.admin_sessions where token_hash = p_session_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.access_config set admin_password_hash = p_hash, updated_at = now() where id = 1;
  update public.admin_sessions set revoked_at = now() where token_hash <> p_session_hash and revoked_at is null;
  update public.admin_sessions set expires_at = now() + interval '7 days' where token_hash = p_session_hash;
  perform public.api_log_event('admin_password', 'changed', p_ip, '/admin');
  return true;
end;
$$;

create function public.api_set_site_password(p_admin_hash text, p_hash text, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.access_config set site_password_hash = p_hash, site_version = gen_random_uuid(), updated_at = now() where id = 1;
  update public.access_devices set revoked_at = now() where revoked_at is null;
  perform public.api_log_event('site_password', 'changed', p_ip, '/admin');
  return true;
end;
$$;

create function public.api_set_limit(p_admin_hash text, p_limit integer, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_limit is null or p_limit < 0 or p_limit > 1000 then return false; end if;
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.access_config set max_devices = p_limit, updated_at = now() where id = 1;
  with ranked as (
    select id, row_number() over (order by created_at, id) as slot
    from public.access_devices where revoked_at is null
  )
  update public.access_devices d set revoked_at = now()
    from ranked r where d.id = r.id and r.slot > p_limit;
  perform public.api_log_event('limit', 'changed', p_ip, '/admin');
  return true;
end;
$$;

create function public.api_revoke_device(p_admin_hash text, p_device uuid, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  changed uuid;
begin
  perform 1 from public.access_config where id = 1 and admin_password_hash is not null for update;
  if not found or not exists (
    select 1 from public.admin_sessions where token_hash = p_admin_hash and revoked_at is null and expires_at > now()
  ) then return false; end if;
  update public.access_devices set revoked_at = now() where id = p_device and revoked_at is null returning id into changed;
  if changed is null then return false; end if;
  perform public.api_log_event('revoke', 'revoked', p_ip, '/admin', changed);
  return true;
end;
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
