// Run after `npm run build`, the mock DB, and `npm start` with test-only env.
const assert = require('node:assert/strict');
const { createHash, randomBytes, scryptSync } = require('node:crypto');

const base = process.env.TEST_SITE_URL || 'http://localhost:3000';
const db = process.env.TEST_DB_URL || 'http://localhost:3101';
const setupCode = process.env.TEST_BOOTSTRAP_PASSWORD;
if (!setupCode) throw new Error('Set TEST_BOOTSTRAP_PASSWORD to a non-production test code');
const adminPassword = 'LocalTestAdminPassword!2026';
const oldPassword = 'LocalTestOldVisitor!2026';
const friendsPassword = 'LocalTestFriendsPassword!2026';
const publicPassword = 'LocalTestPublicPassword!2026';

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

async function state() { return fetch(db + '/__test_state').then(response => response.json()); }
async function seedExistingBrowser(browser) {
  const token = randomBytes(32).toString('base64url');
  const salt = randomBytes(16).toString('hex');
  const passwordHash = `scrypt$${salt}$${scryptSync(oldPassword, salt, 64).toString('hex')}`;
  const response = await fetch(db + '/__test_seed_legacy', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password_hash: passwordHash, token_hash: createHash('sha256').update(token).digest('hex') }),
  });
  assert.equal(response.status, 200);
  browser.cookies.set('pb_site', token);
  const seeded = await response.json();
  return { id: seeded.id, passwordId: seeded.passwordId, passwordHash, token };
}

(async () => {
  const owner = new Browser('203.0.113.10');
  const first = new Browser('203.0.113.11');
  const second = new Browser('203.0.113.12');
  const third = new Browser('203.0.113.13');
  const fourth = new Browser('203.0.113.14');
  const fifth = new Browser('203.0.113.15');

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
  assert.equal((await first.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 2 })).status, 401);
  assert.equal((await first.post('/api/admin/passwords/disable', { id: 'bafdf7de-39d0-4bdc-94d1-d797e5dafaf6' })).status, 401);
  assert.equal((await first.post('/api/auth/site', { password: oldPassword })).status, 403);
  console.log('Unauthorized routes and unconfigured site: PASS');

  assert.equal((await owner.post('/api/auth/admin', { password: 'wrong' })).status, 403);
  response = await owner.post('/api/auth/admin', { password: setupCode });
  assert.equal(response.status, 200, response.text);
  assert.match(response.text, /admin\/setup/);
  assert.equal((await owner.get('/admin')).status, 307);
  assert.equal((await owner.get('/admin/setup')).status, 200);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 2 })).status, 401);
  assert.equal((await owner.post('/api/admin/password', { newPassword: 'short' })).status, 400);
  assert.equal((await owner.post('/api/admin/password', { newPassword: adminPassword })).status, 200);
  response = await owner.get('/admin');
  assert.equal(response.status, 200, response.text.slice(0, 200));
  assert.match(response.text, /Keep access in your hands/);
  assert.doesNotMatch(response.text, /Robux packages/);
  assert.doesNotMatch(response.text, new RegExp(adminPassword));
  assert.equal((await owner.post('/api/admin/limit', { limit: 2 }, 'https://evil.example')).status, 403);
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: oldPassword })).status, 410);
  console.log('Owner bootstrap, forced change, and CSRF defence: PASS');

  const legacy = await seedExistingBrowser(first);
  assert.equal((await first.get('/')).status, 200);
  assert.equal((await first.get('/api/auth/site/status')).status, 200);
  assert.equal((await second.post('/api/auth/site', { password: oldPassword })).status, 403); // Existing 1-browser site cap.
  response = await owner.get('/admin');
  assert.match(response.text, /Original password/);
  assert(!response.text.includes(legacy.passwordHash));
  assert(!response.text.includes(oldPassword));
  assert.match(response.text, /203\.0\.113\.11/);
  assert.match(response.text, /203\.0\.113\.12/);
  console.log('Legacy password and browser slot preserved: PASS');

  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: adminPassword, limit: 2 })).status, 400);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: oldPassword, limit: 2 })).status, 409);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 1001 })).status, 400);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 2 }, 'https://evil.example')).status, 403);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 2 })).status, 200);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'friends', password: 'AnotherFriendsPassword!2026', limit: 2 })).status, 409);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Anyone', password: publicPassword, limit: null })).status, 200);
  assert.equal((await first.get('/')).status, 200);
  assert.equal(first.cookies.get('pb_site'), legacy.token);
  let snapshot = await state();
  assert.equal(snapshot.activeDevices.length, 1);
  assert.equal(snapshot.maxDevices, 1);
  assert.equal(snapshot.passwords.length, 3);
  assert.equal(snapshot.passwords.find(p => p.label === 'Anyone').max_devices, null);
  assert.equal((await second.post('/api/auth/site', { password: friendsPassword })).status, 403); // Overall cap still 1.
  response = await owner.get('/admin');
  assert.match(response.text, /Friends/);
  assert.match(response.text, /Anyone/);
  assert.doesNotMatch(response.text, new RegExp(friendsPassword));
  console.log('Multiple passwords, per-password limits, unlimited option, and preserved site cap: PASS');

  assert.equal((await owner.post('/api/admin/limit', { limit: 4 })).status, 200);
  assert.equal((await second.post('/api/auth/site', { password: friendsPassword })).status, 200);
  assert.equal((await third.post('/api/auth/site', { password: friendsPassword })).status, 200);
  assert.equal((await fourth.post('/api/auth/site', { password: friendsPassword })).status, 403); // Friends cap 2, overall still has room.
  assert.equal((await fourth.post('/api/auth/site', { password: publicPassword })).status, 200);
  assert.equal((await fifth.post('/api/auth/site', { password: publicPassword })).status, 403); // Site cap 4.
  assert.equal((await second.post('/api/auth/site', { password: publicPassword })).status, 200); // Returning browser uses no second slot.
  snapshot = await state();
  assert.equal(snapshot.activeDevices.length, 4);
  assert.equal(snapshot.passwords.find(p => p.label === 'Friends').used, 2);
  assert.equal(snapshot.passwords.find(p => p.label === 'Anyone').used, 1);
  assert.equal((await first.get('/api/players?username=bad!')).status, 400);
  console.log('Independent password caps, site-wide cap, repeat browser, and IP log: PASS');

  const friendId = snapshot.passwords.find(p => p.label === 'Friends').id;
  const anyoneId = snapshot.passwords.find(p => p.label === 'Anyone').id;
  assert.equal((await owner.post('/api/admin/passwords/limit', { id: friendId, limit: 0 })).status, 200);
  assert.equal((await owner.post('/api/admin/limit', { limit: 0 })).status, 200);
  for (const browser of [first, second, third, fourth]) assert.equal((await browser.get('/')).status, 200);
  assert.equal((await owner.post('/api/admin/passwords/disable', { id: friendId })).status, 200);
  assert.equal((await owner.post('/api/admin/passwords/disable', { id: friendId })).status, 404);
  assert.equal((await owner.post('/api/admin/passwords/disable', { id: 'bad' })).status, 400);
  assert.equal((await owner.post('/api/admin/passwords/limit', { id: friendId, limit: 1 })).status, 404);
  assert.equal((await owner.post('/api/admin/passwords/limit', { id: anyoneId, limit: 1001 })).status, 400);
  assert.equal((await owner.post('/api/admin/limit', { limit: 6 })).status, 200);
  assert.equal((await fifth.post('/api/auth/site', { password: friendsPassword })).status, 403); // Disabled password.
  assert.equal((await second.get('/')).status, 200);
  assert.equal((await owner.post('/api/admin/passwords/disable', { id: legacy.passwordId })).status, 200);
  assert.equal((await first.get('/')).status, 200); // Existing legacy browser still valid.
  assert.equal(first.cookies.get('pb_site'), legacy.token);
  assert.equal((await fifth.post('/api/auth/site', { password: oldPassword })).status, 403);
  snapshot = await state();
  assert.equal(snapshot.activeDevices.length, 4);
  assert.equal(snapshot.passwords.find(p => p.label === 'Friends').used, 2);
  console.log('Lowering limits and disabling passwords do not log out admitted browsers: PASS');

  const secondId = snapshot.activeDevices.find(d => d.password_id === friendId).id;
  assert.equal((await owner.post('/api/admin/revoke', { id: secondId })).status, 200);
  assert.equal((await second.get('/')).status, 307);
  assert.equal((await second.get('/api/auth/site/status')).status, 401);
  assert.equal((await first.get('/')).status, 200);
  assert.equal((await third.get('/')).status, 200);
  assert.equal((await fourth.get('/')).status, 200);
  assert.equal((await fifth.post('/api/auth/site', { password: publicPassword })).status, 200);
  snapshot = await state();
  assert.equal(snapshot.activeDevices.length, 4);
  assert.equal(snapshot.passwords.find(p => p.label === 'Friends').used, 1);
  assert.equal((await owner.post('/api/admin/password', { currentPassword: 'wrong', newPassword: 'SomeOtherAdminPassword#2026' })).status, 403);
  assert.equal((await owner.post('/api/admin/password', { currentPassword: adminPassword, newPassword: publicPassword })).status, 400);
  assert.equal((await owner.post('/api/auth/admin/logout', {})).status, 200);
  assert.equal((await owner.get('/admin')).status, 307);
  assert.equal((await owner.post('/api/auth/admin', { password: setupCode })).status, 403);
  // Use a second test IP: this suite intentionally exhausted the five-attempt owner throttle.
  owner.ip = '203.0.113.16';
  assert.equal((await owner.post('/api/auth/admin', { password: adminPassword })).status, 200);
  console.log('Manual browser revocation and owner-session isolation: PASS');

  // A new password with one slot cannot be used concurrently by two first-time browsers.
  const racePassword = 'LocalTestConcurrentPassword!2026';
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Race', password: racePassword, limit: 1 })).status, 200);
  const [attempt1, attempt2] = await Promise.all([
    new Browser('203.0.113.21').post('/api/auth/site', { password: racePassword }),
    new Browser('203.0.113.22').post('/api/auth/site', { password: racePassword }),
  ]);
  assert.deepEqual([attempt1.status, attempt2.status].sort(), [200, 403]);
  assert.equal((await state()).passwords.find(p => p.label === 'Race').used, 1);
  assert.equal((await owner.post('/api/admin/limit', { limit: 6 })).status, 200);
  // Now five slots are occupied; only one more can be claimed across any password.
  const [attempt3, attempt4] = await Promise.all([
    new Browser('203.0.113.23').post('/api/auth/site', { password: publicPassword }),
    new Browser('203.0.113.24').post('/api/auth/site', { password: publicPassword }),
  ]);
  assert.deepEqual([attempt3.status, attempt4.status].sort(), [200, 403]);
  console.log('Concurrent per-password and site-wide claims: PASS');
  console.log('Private-access integration suite: PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
