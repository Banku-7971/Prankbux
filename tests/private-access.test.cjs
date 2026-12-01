// Run after `npm run build`, the mock DB, and `npm start` with test-only env.
const assert = require('node:assert/strict');

const base = process.env.TEST_SITE_URL || 'http://localhost:3000';
const db = process.env.TEST_DB_URL || 'http://localhost:3101';
const setupCode = process.env.TEST_BOOTSTRAP_PASSWORD;
if (!setupCode) throw new Error('Set TEST_BOOTSTRAP_PASSWORD to a non-production test code');
const adminPassword = 'LocalTestAdminPassword!2026';
const sitePassword = 'LocalTestSitePassword!2026';
const newerSitePassword = 'LocalTestNewSitePassword!2026';

class Browser {
  constructor(ip) { this.ip = ip; this.cookies = new Map(); }
  async send(path, method = 'GET', data, origin = base) {
    const headers = { 'x-forwarded-for': this.ip };
    if (this.cookies.size) headers.cookie = [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    if (method === 'POST') { headers.origin = origin; headers['Content-Type'] = 'application/json'; }
    const response = await fetch(base + path, {
      method, headers, body: method === 'POST' ? JSON.stringify(data || {}) : undefined, redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=');
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return { status: response.status, location: response.headers.get('location'), text: await response.text(), headers: response.headers };
  }
  get(path) { return this.send(path); }
  post(path, data, origin) { return this.send(path, 'POST', data, origin); }
}

(async () => {
  const owner = new Browser('203.0.113.10');
  const first = new Browser('203.0.113.11');
  const second = new Browser('203.0.113.12');
  const third = new Browser('203.0.113.13');

  let response = await first.get('/');
  assert.equal(response.status, 307);
  assert.match(response.location, /\/login$/);
  assert.doesNotMatch(response.text, /Robux packages|Recent previews/);
  response = await first.get('/login');
  assert.equal(response.status, 200);
  assert.match(response.text, /This page is locked/);
  assert.doesNotMatch(response.text, /Robux packages/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal((await first.get('/api/players?username=builderman')).status, 401);
  assert.equal((await first.get('/api/auth/site/status')).status, 401);
  assert.equal((await first.get('/admin')).status, 307);
  assert.equal((await first.post('/api/admin/limit', { limit: 2 })).status, 401);
  assert.equal((await first.post('/api/auth/site', { password: sitePassword })).status, 403);
  console.log('Unauthorized routes and unconfigured site: PASS');

  assert.equal((await owner.post('/api/auth/admin', { password: 'wrong' })).status, 403);
  response = await owner.post('/api/auth/admin', { password: setupCode });
  assert.equal(response.status, 200, response.text);
  assert.match(response.text, /admin\/setup/);
  assert.equal((await owner.get('/admin')).status, 307);
  assert.equal((await owner.get('/admin/setup')).status, 200);
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: sitePassword })).status, 401);
  assert.equal((await owner.post('/api/admin/password', { newPassword: 'short' })).status, 400);
  assert.equal((await owner.post('/api/admin/password', { newPassword: adminPassword })).status, 200);
  response = await owner.get('/admin');
  assert.equal(response.status, 200, response.text.slice(0, 200));
  assert.match(response.text, /Keep access in your hands/);
  assert.doesNotMatch(response.text, /Robux packages/);
  assert.doesNotMatch(response.text, new RegExp(adminPassword));
  assert.equal((await owner.post('/api/admin/limit', { limit: 2 }, 'https://evil.example')).status, 403);
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: adminPassword })).status, 400);
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: sitePassword })).status, 200);
  console.log('Owner bootstrap, forced change, and CSRF defence: PASS');

  assert.equal((await first.post('/api/auth/site', { password: 'incorrect' })).status, 403);
  response = await first.post('/api/auth/site', { password: sitePassword });
  assert.equal(response.status, 200, response.text);
  assert.equal((await first.get('/')).status, 200);
  assert.equal((await first.get('/api/auth/site/status')).status, 200);
  response = await first.get('/');
  assert.match(response.text, /Robux packages/);
  assert.equal((await first.get('/api/players?username=bad!')).status, 400);
  assert.equal((await first.post('/api/auth/site', { password: sitePassword })).status, 200); // Same browser, no second slot.
  assert.equal((await second.post('/api/auth/site', { password: sitePassword })).status, 403); // Correct password, no slot.
  assert.equal((await second.get('/')).status, 307);
  assert.equal((await fetch(db + '/__test_state').then(r => r.json())).activeDevices.length, 1);
  response = await owner.get('/admin');
  assert.match(response.text, /203\.0\.113\.11/);
  assert.match(response.text, /203\.0\.113\.12/);
  assert.doesNotMatch(response.text, new RegExp(sitePassword));
  console.log('Persistent browser slot, denied second browser, and IP log: PASS');

  const state = await fetch(db + '/__test_state').then(r => r.json());
  assert.equal((await owner.post('/api/admin/revoke', { id: state.activeDevices[0] })).status, 200);
  assert.equal((await first.get('/')).status, 307);
  assert.equal((await first.get('/api/auth/site/status')).status, 401);
  assert.equal((await second.post('/api/auth/site', { password: sitePassword })).status, 200);
  assert.equal((await owner.post('/api/admin/limit', { limit: 2 })).status, 200);
  assert.equal((await third.post('/api/auth/site', { password: sitePassword })).status, 200);
  assert.equal((await owner.post('/api/admin/limit', { limit: 1 })).status, 200);
  assert.equal((await second.get('/')).status, 200); // Oldest slot remains.
  assert.equal((await third.get('/')).status, 307); // Newest slot revoked.
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: newerSitePassword })).status, 200);
  assert.equal((await second.get('/')).status, 307);
  assert.equal((await first.post('/api/auth/site', { password: newerSitePassword })).status, 200);
  console.log('Revocation, limit changes, and password rotation: PASS');

  assert.equal((await owner.post('/api/admin/password', { currentPassword: 'bad', newPassword: 'SomeOtherAdminPassword#2026' })).status, 403);
  assert.equal((await owner.post('/api/auth/admin/logout', {})).status, 200);
  assert.equal((await owner.get('/admin')).status, 307);
  assert.equal((await owner.post('/api/auth/admin', { password: setupCode })).status, 403); // Bootstrap is no longer valid.
  assert.equal((await owner.post('/api/auth/admin', { password: adminPassword })).status, 200);
  console.log('Admin logout and disabled bootstrap code: PASS');

  const concurrentPassword = 'LocalTestConcurrentPassword!2026';
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: concurrentPassword })).status, 200);
  const [attempt1, attempt2] = await Promise.all([
    new Browser('203.0.113.21').post('/api/auth/site', { password: concurrentPassword }),
    new Browser('203.0.113.22').post('/api/auth/site', { password: concurrentPassword }),
  ]);
  assert.deepEqual([attempt1.status, attempt2.status].sort(), [200, 403]);
  console.log('Concurrent claims for one slot: PASS');
  console.log('Private-access integration suite: PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
