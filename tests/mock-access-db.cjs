// In-memory PostgREST stand-in for local access-gate integration tests.
// It holds no production data and is never deployed to Vercel.
const http = require('node:http');
const { randomUUID } = require('node:crypto');

const config = { admin_password_hash: null, site_password_hash: null, site_version: randomUUID(), max_devices: 1 };
const devices = [];
const admins = [];
const events = [];
const attempts = new Map();
let nextId = 1;

function log(kind, outcome, ip, path, deviceId = null) {
  events.unshift({ id: nextId++, occurred_at: new Date().toISOString(), kind, outcome, ip: ip || null, path, device_id: deviceId });
}
function adminState(hash) {
  const session = admins.find(a => a.hash === hash && !a.revoked && a.expires > Date.now());
  return session ? config.admin_password_hash ? 'ready' : 'setup' : null;
}
function activeDevices() { return devices.filter(d => !d.revoked && d.site_version === config.site_version); }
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
    case 'api_check_device': {
      const device = activeDevices().find(d => d.token_hash === p.p_token_hash);
      if (device) device.last_seen_at = now;
      return device?.id || null;
    }
    case 'api_claim_device': {
      if (!config.site_password_hash || config.site_version !== p.p_version) return { status: 'unavailable' };
      if (activeDevices().length >= config.max_devices) { log('site_login', 'full', p.p_ip, '/login'); return { status: 'full' }; }
      const id = randomUUID();
      devices.push({ id, token_hash: p.p_token_hash, site_version: config.site_version, created_at: now, last_seen_at: now, revoked: false });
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
    case 'api_set_site_password': {
      if (adminState(p.p_admin_hash) !== 'ready') return false;
      config.site_password_hash = p.p_hash;
      config.site_version = randomUUID();
      for (const d of devices) d.revoked = true;
      log('site_password', 'changed', p.p_ip, '/admin'); return true;
    }
    case 'api_set_limit': {
      if (adminState(p.p_admin_hash) !== 'ready' || !Number.isInteger(p.p_limit) || p.p_limit < 0 || p.p_limit > 1000) return false;
      config.max_devices = p.p_limit;
      activeDevices().slice(p.p_limit).forEach(d => d.revoked = true);
      log('limit', 'changed', p.p_ip, '/admin'); return true;
    }
    case 'api_revoke_device': {
      if (adminState(p.p_admin_hash) !== 'ready') return false;
      const device = activeDevices().find(d => d.id === p.p_device);
      if (!device) return false;
      device.revoked = true; log('revoke', 'revoked', p.p_ip, '/admin', device.id); return true;
    }
    case 'api_end_admin_session': {
      const session = admins.find(a => a.hash === p.p_token_hash);
      if (session) session.revoked = true;
      return null;
    }
    default: throw new Error(`Unknown RPC: ${name}`);
  }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let result;
  try {
    if (req.method === 'GET' && url.pathname === '/__test_state') result = { activeDevices: activeDevices().map(d => d.id), eventCount: events.length };
    else if (req.method === 'GET' && url.pathname === '/rest/v1/access_config') result = [config];
    else if (req.method === 'GET' && url.pathname === '/rest/v1/access_devices') result = activeDevices().map(({ id, created_at, last_seen_at }) => ({ id, created_at, last_seen_at }));
    else if (req.method === 'GET' && url.pathname === '/rest/v1/access_events') result = events.slice(0, 100);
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
