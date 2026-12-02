// In-memory PostgREST stand-in for local access-gate integration tests.
// It holds no production data and is never deployed to Vercel.
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const config = { admin_password_hash: null, site_password_hash: null, site_version: randomUUID(), max_devices: 1 };
const passwords = [];
const devices = [];
const admins = [];
const events = [];
const attempts = new Map();
let deviceCheckUnavailable = false;
let nextId = 1;

function log(kind, outcome, ip, path, deviceId = null, details = {}) {
  const fields = ['user_agent', 'accept_language', 'referrer_origin', 'country', 'region', 'city', 'geo_timezone', 'client_info'];
  events.unshift({ id: nextId++, occurred_at: new Date().toISOString(), kind, outcome,
    ip: ip || null, path, device_id: deviceId,
    ...Object.fromEntries(fields.map(field => [field, details?.[field] ?? null])) });
}
function adminState(hash) {
  const session = admins.find(a => a.hash === hash && !a.revoked && a.expires > Date.now());
  return session ? config.admin_password_hash ? 'ready' : 'setup' : null;
}
function activeDevices() { return devices.filter(d => !d.revoked && d.site_version === config.site_version); }
function activePasswords() { return passwords.filter(p => !p.disabled_at); }
function rate(kind, ip) {
  const now = Date.now();
  function inc(key) {
    const previous = attempts.get(key);
    const value = previous && previous.time > now - 15 * 60 * 1000 ? previous.count + 1 : 1;
    attempts.set(key, { count: value, time: now }); return value;
  }
  const local = inc(`${kind}:${ip}`), global = inc(`${kind}:*`);
  return local <= (kind === 'admin' ? 5 : 8) && global <= (kind === 'admin' ? 60 : 300);
}

function rpc(name, p) {
  const now = new Date().toISOString();
  switch (name) {
    case 'api_rate_limit': return rate(p.p_kind, p.p_ip);
    case 'api_log_event': log(p.p_kind, p.p_outcome, p.p_ip, p.p_path, p.p_device); return null;
    case 'api_log_request': {
      if (p.p_kind === 'site_open' && p.p_outcome === 'browser_details' && p.p_device &&
        events.some(e => e.device_id === p.p_device && e.kind === 'site_open' && e.outcome === 'browser_details' &&
          Date.parse(e.occurred_at) > Date.now() - 5 * 60 * 1000)) return null;
      log(p.p_kind, p.p_outcome, p.p_ip, p.p_path, p.p_device, p.p_details); return null;
    }
    case 'api_check_device': {
      if (deviceCheckUnavailable) throw new Error('Simulated temporary access-check outage');
      const device = activeDevices().find(d => d.token_hash === p.p_token_hash);
      if (device) device.last_seen_at = now;
      return device?.id || null;
    }
    case 'api_claim_device': {
      // Existing deployment route, during the additive migration.
      const legacy = passwords.find(entry => entry.is_legacy);
      if (!legacy || !config.site_password_hash) return { status: 'unavailable' };
      return rpc('api_claim_device_v2', { ...p, p_password: legacy.id, p_password_hash: legacy.password_hash });
    }
    case 'api_claim_device_v2': {
      const pass = passwords.find(entry => entry.id === p.p_password && !entry.disabled_at && entry.password_hash === p.p_password_hash);
      if (!pass || config.site_version !== p.p_version) return { status: 'unavailable' };
      if (activeDevices().length >= config.max_devices) { log('site_login', 'site_full', p.p_ip, '/login'); return { status: 'full' }; }
      if (pass.max_devices !== null && activeDevices().filter(d => d.password_id === pass.id).length >= pass.max_devices) {
        log('site_login', 'password_full', p.p_ip, '/login'); return { status: 'full' };
      }
      const id = randomUUID();
      devices.push({ id, token_hash: p.p_token_hash, site_version: config.site_version, password_id: pass.id,
        created_at: now, last_seen_at: now, revoked: false });
      log('site_login', 'allowed', p.p_ip, '/login', id);
      return { status: 'allowed', id };
    }
    case 'api_create_admin_session': {
      if (!config.admin_password_hash && admins.some(a => !a.revoked && a.expires > Date.now())) return 'setup_in_use';
      for (const a of admins) a.revoked = true;
      admins.push({ hash: p.p_token_hash, revoked: false, expires: Date.now() + (config.admin_password_hash ? 7 * 86400000 : 1800000) });
      log('admin_login', 'allowed', p.p_ip, '/admin/login');
      return config.admin_password_hash ? 'ready' : 'setup';
    }
    case 'api_check_admin_session': return adminState(p.p_token_hash);
    case 'api_set_admin_password': {
      if (!adminState(p.p_session_hash) || config.admin_password_hash !== p.p_previous_hash) return false;
      config.admin_password_hash = p.p_hash;
      for (const a of admins) if (a.hash !== p.p_session_hash) a.revoked = true;
      admins.find(a => a.hash === p.p_session_hash).expires = Date.now() + 7 * 86400000;
      log('admin_password', 'changed', p.p_ip, '/admin'); return true;
    }
    case 'api_set_site_password': return false; // Legacy replace-and-revoke operation is disabled.
    case 'api_add_site_password': {
      if (adminState(p.p_admin_hash) !== 'ready') return { status: 'unauthorized' };
      if (typeof p.p_label !== 'string' || !p.p_label.length || p.p_label.length > 40 ||
        p.p_label !== p.p_label.trim() || !/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(p.p_hash) ||
        (p.p_limit !== null && (!Number.isInteger(p.p_limit) || p.p_limit < 0 || p.p_limit > 1000))) return { status: 'invalid' };
      if (activePasswords().some(entry => entry.label.toLowerCase() === p.p_label.toLowerCase())) return { status: 'duplicate_label' };
      if (activePasswords().length >= 50) return { status: 'too_many' };
      const id = randomUUID();
      passwords.push({ id, label: p.p_label, password_hash: p.p_hash, max_devices: p.p_limit,
        created_at: now, disabled_at: null, is_legacy: false });
      log('site_password', 'added', p.p_ip, '/admin'); return { status: 'created', id };
    }
    case 'api_set_password_limit': {
      if (adminState(p.p_admin_hash) !== 'ready' || (p.p_limit !== null &&
        (!Number.isInteger(p.p_limit) || p.p_limit < 0 || p.p_limit > 1000))) return false;
      const pass = activePasswords().find(entry => entry.id === p.p_password);
      if (!pass) return false;
      pass.max_devices = p.p_limit;
      log('site_password', 'limit_changed', p.p_ip, '/admin'); return true;
    }
    case 'api_disable_site_password': {
      if (adminState(p.p_admin_hash) !== 'ready') return false;
      const pass = activePasswords().find(entry => entry.id === p.p_password);
      if (!pass) return false;
      pass.disabled_at = now;
      log('site_password', 'disabled', p.p_ip, '/admin'); return true;
    }
    case 'api_set_limit': {
      if (adminState(p.p_admin_hash) !== 'ready' || !Number.isInteger(p.p_limit) || p.p_limit < 0 || p.p_limit > 1000) return false;
      config.max_devices = p.p_limit;
      log('limit', 'changed', p.p_ip, '/admin'); return true;
    }
    case 'api_revoke_device': {
      if (adminState(p.p_admin_hash) !== 'ready') return false;
      const device = activeDevices().find(d => d.id === p.p_device);
      if (!device) return false;
      device.revoked = true; log('revoke', 'revoked', p.p_ip, '/admin', device.id); return true;
    }
    case 'api_end_device_session': {
      const device = activeDevices().find(d => d.token_hash === p.p_token_hash);
      if (!device) return false;
      device.revoked = true;
      log('revoke', 'visitor_logout', p.p_ip, '/api/auth/site/logout', device.id);
      return true;
    }
    case 'api_end_admin_session': {
      const session = admins.find(a => a.hash === p.p_token_hash);
      if (session) session.revoked = true;
      return null;
    }
    default: throw new Error(`Unknown RPC: ${name}`);
  }
}

function projectFields(rows, url) {
  const fields = url.searchParams.get('select')?.split(',');
  return fields ? rows.map(row => Object.fromEntries(fields.map(field => [field, row[field]]))) : rows;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let result;
  try {
    if (req.method === 'GET' && url.pathname === '/__test_state') {
      result = { activeDevices: activeDevices().map(d => ({ id: d.id, password_id: d.password_id })),
        passwords: passwords.map(p => ({ id: p.id, label: p.label, max_devices: p.max_devices, disabled_at: p.disabled_at,
          used: activeDevices().filter(d => d.password_id === p.id).length })),
        maxDevices: config.max_devices, eventCount: events.length };
    } else if (req.method === 'POST' && url.pathname === '/__test_device_check_unavailable') {
      let body = '';
      for await (const chunk of req) body += chunk;
      deviceCheckUnavailable = JSON.parse(body).unavailable === true;
      result = { unavailable: deviceCheckUnavailable };
    } else if (req.method === 'POST' && url.pathname === '/__test_seed_legacy') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const seed = JSON.parse(body);
      if (passwords.length || config.site_password_hash || !/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(seed.password_hash) ||
        !/^[0-9a-f]{64}$/.test(seed.token_hash)) throw new Error('Invalid test-only legacy seed');
      const now = new Date().toISOString(), id = randomUUID(), deviceId = randomUUID();
      config.site_password_hash = seed.password_hash;
      passwords.push({ id, label: 'Original password', password_hash: seed.password_hash,
        max_devices: config.max_devices, is_legacy: true, created_at: now, disabled_at: null });
      devices.push({ id: deviceId, password_id: id, token_hash: seed.token_hash, site_version: config.site_version,
        created_at: now, last_seen_at: now, revoked: false });
      log('site_login', 'allowed', '203.0.113.11', '/login', deviceId);
      result = { id: deviceId, passwordId: id };
    } else if (req.method === 'GET' && url.pathname === '/rest/v1/access_config') result = projectFields([config], url);
    else if (req.method === 'GET' && url.pathname === '/rest/v1/access_devices') result = projectFields(activeDevices(), url);
    else if (req.method === 'GET' && url.pathname === '/rest/v1/visitor_passwords') {
      result = projectFields(url.searchParams.get('disabled_at') === 'is.null' ? activePasswords() : passwords, url);
    } else if (req.method === 'GET' && url.pathname === '/rest/v1/access_events') {
      let matches = events;
      const deviceId = url.searchParams.get('device_id');
      const cutoff = url.searchParams.get('occurred_at');
      if (deviceId?.startsWith('eq.')) matches = matches.filter(e => e.device_id === deviceId.slice(3));
      if (cutoff?.startsWith('gte.')) matches = matches.filter(e => e.occurred_at >= cutoff.slice(4));
      const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 1000);
      result = projectFields(matches.slice(0, limit), url);
    }
    else if (req.method === 'POST' && url.pathname.startsWith('/rest/v1/rpc/')) {
      let body = '';
      for await (const chunk of req) body += chunk;
      result = rpc(url.pathname.split('/').pop(), JSON.parse(body));
    } else { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(result));
  } catch (error) {
    console.error(error);
    res.writeHead(500); res.end('Mock database error');
  }
}).listen(Number(process.env.MOCK_DB_PORT || 3101), '0.0.0.0', () => console.log('Mock access database listening'));
