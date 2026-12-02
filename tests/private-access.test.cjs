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
    const headers = { 'x-forwarded-for': this.ip, 'user-agent': 'TestBrowser/1.0 (Linux)',
      'accept-language': 'en-US,en;q=0.9', 'referer': 'https://example.org/path?token=NEVER_STORE_ME',
      'x-vercel-ip-country': 'IN', 'x-vercel-ip-country-region': 'WB', 'x-vercel-ip-city': 'Kolkata' };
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
async function setDeviceCheckUnavailable(unavailable) {
  const response = await fetch(db + '/__test_device_check_unavailable', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unavailable }),
  });
  assert.equal(response.status, 200);
}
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
  assert.match(response.text, /Checking saved access/); // The client checks older Strict cookies before showing the form.
  assert.doesNotMatch(response.text, /Robux packages/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal((await first.get('/api/players?username=builderman')).status, 401);
  assert.equal((await first.get('/api/auth/site/status')).status, 401);
  assert.equal((await first.post('/api/visits', { browserInfo: { timezone: 'Asia/Kolkata' } })).status, 401);
  assert.equal((await first.get('/api/admin/device-details?id=00000000-0000-4000-8000-000000000001')).status, 401);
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
  assert.match(response.headers.get('set-cookie'), /SameSite=Strict/i); // Owner cookie is separate.
  assert.equal((await owner.get('/admin')).status, 307);
  assert.equal((await owner.get('/admin/setup')).status, 200);
  assert.equal((await owner.post('/api/admin/passwords', { label: 'Friends', password: friendsPassword, limit: 2 })).status, 401);
  assert.equal((await owner.post('/api/admin/password', { newPassword: '  ' })).status, 400);
  assert.equal((await owner.post('/api/admin/password', { newPassword: adminPassword })).status, 200);
  assert.equal((await owner.get('/admin/login')).status, 307); // The form cannot be opened again while signed in.
  const ownerToken = owner.cookies.get('pb_admin');
  response = await owner.post('/api/auth/admin', { password: adminPassword });
  assert.equal(response.status, 409, response.text); // No second owner sign-in, even with a valid password.
  assert.equal(owner.cookies.get('pb_admin'), ownerToken);
  response = await owner.get('/admin');
  assert.equal(response.status, 200, response.text.slice(0, 200));
  assert.match(response.text, /Keep access simple/);
  assert.doesNotMatch(response.text, /Robux packages/);
  assert.doesNotMatch(response.text, new RegExp(adminPassword));
  assert.equal((await owner.post('/api/admin/limit', { limit: 2 }, 'https://evil.example')).status, 403);
  assert.equal((await owner.post('/api/admin/site-password', { newPassword: oldPassword })).status, 410);
  console.log('Owner bootstrap, forced change, and CSRF defence: PASS');

  const legacy = await seedExistingBrowser(first);
  assert.equal((await first.get('/')).status, 200);
  response = await first.get('/api/auth/site/status');
  assert.equal(response.status, 200);
  const statusCookie = response.headers.get('set-cookie') || '';
  for (const attribute of [/pb_site=/, /Max-Age=31536000/i, /Path=\//i, /HttpOnly/i, /SameSite=lax/i]) {
    assert.match(statusCookie, attribute);
  }
  assert.equal((await first.get('/login')).status, 307); // Signed-in browser goes to the dashboard.
  const originalCookie = first.cookies.get('pb_site');
  await setDeviceCheckUnavailable(true);
  try {
    response = await first.get('/api/auth/site/status');
    assert.equal(response.status, 503); // An outage is not a revoked or missing session.
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(first.cookies.get('pb_site'), originalCookie);
    response = await first.get('/login');
    assert.equal(response.status, 200);
    assert.match(response.text, /verify access right now/i);
    assert.doesNotMatch(response.text, /Unlock site/); // Do not falsely prompt for another password.
    response = await first.get('/');
    assert(response.status >= 500); // Protected page fails closed, not a login redirect.
    assert.doesNotMatch(response.text, /Robux packages/);
  } finally {
    await setDeviceCheckUnavailable(false);
  }
  assert.equal((await first.get('/api/auth/site/status')).status, 200);
  assert.equal((await first.get('/')).status, 200);
  assert.equal(first.cookies.get('pb_site'), originalCookie);
  assert.equal((await state()).activeDevices.length, 1); // No extra slot consumed on recovery.
  console.log('Persistent visitor cookie and temporary access outage recovery: PASS');
  response = await first.post('/api/auth/site', { password: 'absolutely-not-the-password' });
  assert.equal(response.status, 409, response.text); // Regression: an existing cookie used to return 200 for ANY password.
  assert.match(response.text, /already signed in/i);
  assert.equal(first.cookies.get('pb_site'), originalCookie);
  assert.equal((await first.post('/api/auth/site', { password: oldPassword })).status, 409);
  assert.equal((await state()).activeDevices.length, 1);
  response = await second.post('/api/auth/site', { password: oldPassword }); // Existing 1-browser site cap.
  assert.equal(response.status, 403);
  assert.match(response.text, /site-wide browser slots are in use.*raise the site cap/i);
  response = await third.post('/api/auth/site', { password: 'not-a-valid-password' });
  assert.equal(response.status, 403);
  assert.match(response.text, /site-wide browser slots are in use/i); // No password validity oracle when full.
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
  const stranger = new Browser('203.0.113.35');
  response = await stranger.post('/api/auth/site', { password: 'definitely-wrong' });
  assert.equal(response.status, 403); // An unsigned browser with a free slot MUST know an enabled password.
  assert.equal(stranger.cookies.size, 0);
  assert.equal((await stranger.get('/')).status, 307);
  const forged = new Browser('203.0.113.36');
  forged.cookies.set('pb_site', randomBytes(32).toString('base64url'));
  assert.equal((await forged.post('/api/auth/site', { password: 'definitely-wrong' })).status, 403);
  assert.equal((await forged.get('/')).status, 307);
  response = await second.post('/api/auth/site', { password: friendsPassword });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /SameSite=lax/i); // New sign-ins also survive external links.
  assert.equal((await third.post('/api/auth/site', { password: friendsPassword })).status, 200);
  response = await fourth.post('/api/auth/site', { password: friendsPassword }); // Friends cap 2, overall still has room.
  assert.equal(response.status, 403);
  const perPasswordFullError = JSON.parse(response.text).error;
  const wrongPassword = await new Browser('203.0.113.30').post('/api/auth/site', { password: 'not-the-password' });
  assert.equal(wrongPassword.status, 403);
  assert.equal(JSON.parse(wrongPassword.text).error, perPasswordFullError); // No per-password guessing oracle.
  assert.equal((await fourth.post('/api/auth/site', { password: publicPassword })).status, 200);
  assert.equal((await fifth.post('/api/auth/site', { password: publicPassword })).status, 403); // Site cap 4.
  assert.equal((await second.post('/api/auth/site', { password: publicPassword })).status, 409); // Already signed in: no second login.
  snapshot = await state();
  assert.equal(snapshot.activeDevices.length, 4);
  assert.equal(snapshot.passwords.find(p => p.label === 'Friends').used, 2);
  assert.equal(snapshot.passwords.find(p => p.label === 'Anyone').used, 1);
  assert.equal((await first.get('/api/players?username=bad!')).status, 400);
  const friendDeviceId = snapshot.activeDevices.find(d => d.password_id === snapshot.passwords.find(p => p.label === 'Friends').id).id;
  const browserInfo = { timezone: 'Asia/Kolkata', language: 'en-IN', platform: 'Linux',
    screenWidth: 390, screenHeight: 844, viewportWidth: 380, viewportHeight: 760,
    pixelRatio: 2, touchPoints: 5, colorScheme: 'dark', secret: 'DO_NOT_STORE_THIS' };
  assert.equal((await second.post('/api/visits', { browserInfo }, 'https://evil.example')).status, 403);
  assert.equal((await second.post('/api/visits', { browserInfo })).status, 200);
  assert.equal((await second.post('/api/visits', { browserInfo })).status, 200); // Only one detail event per five minutes.
  response = await owner.get(`/api/admin/device-details?id=${friendDeviceId}`);
  assert.equal(response.status, 200);
  const detailEvents = JSON.parse(response.text).events;
  assert.equal(detailEvents.filter(e => e.outcome === 'browser_details').length, 1);
  const detail = detailEvents.find(e => e.outcome === 'browser_details');
  assert.equal(detail.client_info.timezone, 'Asia/Kolkata');
  assert.equal(detail.client_info.screenWidth, 390);
  assert.equal(detail.client_info.secret, undefined);
  assert.equal(detail.referrer_origin, 'https://example.org');
  assert.equal(detail.user_agent, 'TestBrowser/1.0 (Linux)');
  assert.equal(detail.country, 'IN');
  assert.equal(detail.city, 'Kolkata');
  assert(!JSON.stringify(detailEvents).includes('NEVER_STORE_ME'));
  assert.equal((await owner.get('/api/admin/device-details?id=bad')).status, 400);
  console.log('Independent password caps, slot errors, visit details, and owner-only device history: PASS');

  const friendId = snapshot.passwords.find(p => p.label === 'Friends').id;
  const anyoneId = snapshot.passwords.find(p => p.label === 'Anyone').id;
  assert.equal((await owner.post('/api/admin/passwords/limit', { id: friendId, limit: 0 })).status, 200);
  assert.equal((await owner.post('/api/admin/limit', { limit: 0 })).status, 200);
  for (const browser of [first, second, third, fourth]) assert.equal((await browser.get('/')).status, 200);
  response = await fifth.post('/api/auth/site', { password: publicPassword });
  assert.equal(response.status, 403);
  assert.match(response.text, /sign-ins are paused.*site-wide cap is 0/i);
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
  assert.equal((await second.post('/api/auth/site/logout', {})).status, 200); // Clears an already revoked cookie.
  assert.equal(second.cookies.has('pb_site'), false);
  assert.equal((await state()).activeDevices.length, 3);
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

  // No twelve-character minimum: one entry is enough. An omitted name gets
  // a generated label; no limit means unlimited, still capped site-wide.
  assert.equal((await owner.post('/api/admin/passwords', { password: 'z' })).status, 200);
  snapshot = await state();
  assert.equal(snapshot.passwords.find(p => /^Password \d+$/.test(p.label) && p.max_devices === null)?.used, 0);
  assert.equal((await owner.post('/api/admin/limit', { limit: 7 })).status, 200);
  const shortBrowser = new Browser('203.0.113.27');
  assert.equal((await shortBrowser.post('/api/auth/site', { password: 'z' })).status, 200);
  const shortToken = shortBrowser.cookies.get('pb_site');
  const slotsBeforeLogout = (await state()).activeDevices.length;
  assert.equal((await shortBrowser.post('/api/auth/site/logout', {}, 'https://evil.example')).status, 403);
  assert.equal((await state()).activeDevices.length, slotsBeforeLogout);
  assert.equal((await shortBrowser.get('/')).status, 200);
  response = await shortBrowser.post('/api/auth/site/logout', {});
  assert.equal(response.status, 200, response.text);
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/i);
  assert.match(response.headers.get('set-cookie'), /SameSite=lax/i);
  assert.equal(shortBrowser.cookies.has('pb_site'), false);
  assert.equal((await state()).activeDevices.length, slotsBeforeLogout - 1); // Logout releases the slot.
  assert.equal((await shortBrowser.get('/')).status, 307);
  assert.equal((await shortBrowser.get('/api/auth/site/status')).status, 401);
  assert.equal((await shortBrowser.get('/login')).status, 200);
  assert.equal((await shortBrowser.post('/api/auth/site', { password: 'wrong' })).status, 403);
  const replay = new Browser('203.0.113.28');
  replay.cookies.set('pb_site', shortToken);
  assert.equal((await replay.get('/')).status, 307); // Even a copied old cookie can't get back in.
  assert.equal((await replay.get('/api/auth/site/status')).status, 401);
  assert.equal((await shortBrowser.post('/api/auth/site', { password: 'z' })).status, 200);
  assert.notEqual(shortBrowser.cookies.get('pb_site'), shortToken);
  assert.equal((await state()).activeDevices.length, slotsBeforeLogout);
  assert.equal((await first.get('/')).status, 200); // No other browser is logged out.
  assert.equal((await owner.post('/api/admin/password', { currentPassword: adminPassword, newPassword: 'X' })).status, 200);
  assert.equal((await owner.post('/api/auth/admin/logout', {})).status, 200);
  assert.equal((await owner.post('/api/auth/admin', { password: adminPassword })).status, 403);
  assert.equal((await owner.post('/api/auth/admin', { password: 'X' })).status, 200);
  console.log('Short owner and visitor passwords, one-field creation, separate authentication: PASS');
  console.log('Private-access integration suite: PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
