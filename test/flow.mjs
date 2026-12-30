// Signs in to a real Jellyfin server with a provider that can lie. See README.md for how to run it.
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';

const J = process.env.JELLYFIN_URL ?? 'http://127.0.0.1:8096';
const [ADMIN, PASSWORD] = (process.env.JELLYFIN_ADMIN ?? 'bryant:admin-pass').split(':');
const ID = '6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e';
const SECRET = 'a-client-secret-that-is-long-enough-to-sign-with';
const encode = (data) => Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64url');

// ---------- The provider ----------

const [real, fake] = [0, 1].map(() => generateKeyPairSync('rsa', { modulusLength: 2048 }));
const codes = new Map();
const pictures = new Map();
let issuer;
const signed = (payload, key = real.privateKey, header = { alg: 'RS256', kid: 'k' }) => {
  const body = `${encode(header)}.${encode(payload)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
};
const provider = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, issuer);
  const say = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  if (pathname.endsWith('openid-configuration')) return say(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`, response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_post'] });
  if (pictures.has(pathname)) return res.writeHead(200).end(pictures.get(pathname));
  if (pathname === '/keys') return say(200, { keys: [{ ...real.publicKey.export({ format: 'jwk' }), kid: 'k', use: 'sig', alg: 'RS256' }] });
  let text = '';
  for await (const part of req) text += part;
  const form = new URLSearchParams(text);
  const about = codes.get(form.get('code'));
  codes.delete(form.get('code'));
  const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
  if (!about || challenge !== about.challenge || form.get('client_secret') !== SECRET) return say(400, { error: 'invalid_grant' });
  say(200, { access_token: 'x', token_type: 'Bearer', id_token: about.token });
});
await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
issuer = `http://127.0.0.1:${provider.address().port}`;
test.after(() => provider.close());

// ---------- A browser ----------

const DEVICE = 'MediaBrowser Client="Test", Device="Test", DeviceId="flow", Version="1"';
const call = async (path, { method = 'GET', body, token, cookie, origin, device = 'flow' } = {}) => {
  const response = await fetch(`${J}${path}`, {
    method, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: DEVICE.replace('flow', device) + (token ? `, Token="${token}"` : ''), ...(cookie && { cookie }), ...(origin && { origin }) },
  });
  const text = await response.text();
  return { status: response.status, to: response.headers.get('location'), cookie: response.headers.getSetCookie()[0]?.split(';')[0], setCookie: response.headers.getSetCookie()[0], body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
};
const password = (Username, Pw) => call('/Users/AuthenticateByName', { method: 'POST', body: { Username, Pw } });
const admin = (await password(ADMIN, PASSWORD)).body.AccessToken;
const as = (path, more) => call(path, { token: admin, ...more });
const save = async (changes = {}) => {
  const r = await as(`/Plugins/${ID}/Configuration`, { method: 'POST', body: { ServerAddress: J, IssuerUrl: issuer, ClientId: 'jelly', ClientSecret: SECRET, ButtonText: 'Sign In', ButtonColor: '#5865f2', ButtonIcon: 'key', CreateAccounts: true, ...changes } });
  assert.equal(r.status, 204);
};
const userNamed = async (name) => (await as('/Users')).body.find((u) => u.Name === name);
const newUser = async (name, pw = 'pw') => (await as('/Users/New', { method: 'POST', body: { Name: name, Password: pw } })).body;
const unique = (name) => `${name}${randomUUID().slice(0, 6)}`;

/** Through the provider. Returns where it ends, and the cookie. */
async function arrive(claims, lie = {}) {
  const start = await call('/SignOn/Start');
  const ask = new URL(start.to).searchParams;
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: issuer, aud: 'jelly', iat: now, exp: now + 300, nonce: ask.get('nonce'), ...claims, ...lie.claims };
  const code = randomUUID();
  codes.set(code, { challenge: ask.get('code_challenge'), token: lie.token?.(payload) ?? signed(payload, lie.key) });
  const path = `/SignOn/Callback?${new URLSearchParams({ code, state: lie.state ?? ask.get('state') })}`;
  const back = await call(path, { cookie: 'cookie' in lie ? lie.cookie : start.cookie });
  return { how: new URL(back.to).searchParams.get('signon'), cookie: back.cookie, start, path };
}
const enter = (cookie, body = {}, more) => call('/SignOn/Session', { method: 'POST', body, cookie, ...more });

await save();

test('a new member creates an account, and gets back into it even after a rename', async () => {
  const name = unique('mia');
  const first = await arrive({ sub: name, preferred_username: name });
  assert.equal(first.how, 'done');
  const made = await enter(first.cookie);
  assert.deepEqual([made.status, made.body.User.Name, made.body.User.Policy.IsAdministrator], [200, name, false]);
  assert.equal((await call('/Users/Me', { token: made.body.AccessToken })).body.Name, name);
  assert.notEqual((await password(name, '')).status, 200, 'the name alone is not enough');
  assert.equal((await enter(first.cookie)).status, 410, 'each sign-in counts once');

  const again = await enter((await arrive({ sub: name, preferred_username: 'renamed' })).cookie);
  assert.deepEqual([again.status, again.body.User.Id], [200, made.body.User.Id]);
});

test('nobody gets an account by its name', async () => {
  const { cookie } = await arrive({ sub: unique('thief'), preferred_username: ADMIN.toUpperCase() });
  const question = await enter(cookie);
  assert.match(question.body.name, new RegExp(`^${ADMIN}-\\d+$`, 'i'));
  const { body } = await enter(cookie, { Action: 'create' });
  assert.notEqual(body.User.Id, (await userNamed(ADMIN)).Id);
  assert.equal(body.User.Policy.IsAdministrator, false);
  const odd = unique('odd');
  assert.equal((await enter((await arrive({ sub: odd, preferred_username: `<${odd}>../🎲` })).cookie)).body.User.Name, odd);
});

test('an existing account is connected with its password, once', async () => {
  const name = unique('old');
  const { Id } = await newUser(name);
  const { cookie } = await arrive({ sub: name, preferred_username: name });
  assert.deepEqual((await enter(cookie)).body, { name: `${name}-2`, canCreate: true }, 'it may be theirs, so they are asked');
  assert.equal((await enter(cookie, { Action: 'connect', Username: name, Password: 'wrong' })).status, 422);
  const done = await enter(cookie, { Action: 'connect', Username: name, Password: 'pw' });
  assert.deepEqual([done.status, done.body.User.Id], [200, Id]);
  assert.equal((await enter((await arrive({ sub: name })).cookie)).body.User.Id, Id);

  const other = await arrive({ sub: unique('other') });
  const taken = await enter(other.cookie, { Action: 'connect', Username: name, Password: 'pw' });
  assert.deepEqual([taken.status, /already connected/.test(taken.body.detail)], [403, true]);

  await as(`/SignOn/Accounts/${Id}`, { method: 'DELETE' });
  assert.equal((await call('/Users/Me', { token: done.body.AccessToken })).status, 401, 'and signed out');
  assert.equal((await enter((await arrive({ sub: name, preferred_username: name })).cookie)).status, 409, 'disconnected');
});

test('an administrator changes which account someone signs in to', async () => {
  const [name, mine] = [unique('new'), unique('mine')];
  const { Id } = await newUser(mine);
  const made = (await enter((await arrive({ sub: name, preferred_username: name })).cookie)).body.User;
  const move = (from, to) => as(`/SignOn/Accounts/${from}`, { method: 'PUT', body: to });
  assert.deepEqual([(await move(made.Id, randomUUID())).status, (await move(Id, made.Id)).status, (await move(made.Id, Id)).status], [404, 404, 204]);
  pictures.set('/moved.png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('moved')]));
  assert.equal((await enter((await arrive({ sub: name, picture: `${issuer}/moved.png` })).cookie)).body.User.Id, Id);
  assert.ok((await userNamed(mine)).PrimaryImageTag, 'with their picture');
  const other = (await enter((await arrive({ sub: unique('b'), preferred_username: unique('b') })).cookie)).body.User;
  assert.equal((await move(other.Id, Id)).status, 409, 'an account belongs to one person');
});

test('merging moves everything to the other account, and deletes the one they leave', async () => {
  const [name, old] = [unique('fresh'), unique('before')];
  const to = await newUser(old);
  await as(`/Users/${to.Id}/Policy`, { method: 'POST', body: { ...to.Policy, EnableContentDownloading: false } });
  const { Id: from } = (await enter((await arrive({ sub: name, preferred_username: name })).cookie)).body.User;
  const other = await newUser(unique('friend'));
  // Playlists are titles too, so this needs no library.
  const list = async (UserId, more) => (await as('/Playlists', { method: 'POST', body: { Name: unique('list'), UserId, MediaType: 'Video', ...more } })).body.Id;
  const [both, mine] = [await list(other.Id, { IsPublic: true }), await list(other.Id, { IsPublic: true })];
  const write = (user, item, body) => as(`/UserItems/${item}/UserData?userId=${user}`, { method: 'POST', body });
  const read = async (item) => (await as(`/UserItems/${item}/UserData?userId=${to.Id}`)).body;
  await write(to.Id, both, { Played: true, PlayCount: 2, PlaybackPositionTicks: 5, IsFavorite: false, LastPlayedDate: '2026-01-01T00:00:00Z' });
  await write(from, both, { Played: false, PlayCount: 1, PlaybackPositionTicks: 77, IsFavorite: true, LastPlayedDate: '2026-02-01T00:00:00Z' });
  await write(from, mine, { Played: true, PlayCount: 3 });
  const [owned, shared] = [await list(from, { IsPublic: false }), await list(other.Id, { IsPublic: false, Users: [{ UserId: from, CanEdit: true }, { UserId: to.Id, CanEdit: false }] })];

  const merge = (user, next) => as(`/SignOn/Accounts/${user}?merge=true`, { method: 'PUT', body: next });
  assert.deepEqual((await Promise.all([merge(from, to.Id), merge(from, to.Id)])).map((r) => r.status).sort(), [204, 404], 'twice at once is once');
  const now = await read(both);
  assert.deepEqual([now.Played, now.PlayCount, now.PlaybackPositionTicks, now.IsFavorite, now.LastPlayedDate.slice(0, 10)], [true, 3, 77, true, '2026-02-01']);
  assert.deepEqual([(await read(mine)).Played, (await read(mine)).PlayCount], [true, 3]);
  const lists = (await as(`/Items?userId=${to.Id}&recursive=true&includeItemTypes=Playlist`)).body.Items.map((i) => i.Id);
  assert.ok(lists.includes(owned) && lists.includes(shared), 'their playlists, and the ones shared with them');
  const owner = (await password(other.Name, 'pw')).body.AccessToken;
  assert.deepEqual((await call(`/Playlists/${shared}/Users`, { token: owner })).body, [{ UserId: to.Id, CanEdit: true }]);
  assert.equal(await userNamed(name), undefined, 'the one they leave is gone');
  const { body } = await enter((await arrive({ sub: name })).cookie);
  assert.deepEqual([body.User.Id, body.User.Policy.EnableContentDownloading], [to.Id, false], 'the other keeps its permissions');

  // Whoever is an administrator stays.
  await as(`/Users/${to.Id}/Policy`, { method: 'POST', body: { ...to.Policy, IsAdministrator: true } });
  assert.equal((await merge(to.Id, other.Id)).status, 409);
  assert.ok(await userNamed(old));
  await as(`/Users/${to.Id}/Policy`, { method: 'POST', body: to.Policy });
});

test('passwords can not be guessed forever', async () => {
  const { cookie } = await arrive({ sub: unique('guess'), preferred_username: ADMIN });
  const tries = [];
  for (let i = 0; i < 6; i++) tries.push((await enter(cookie, { Action: 'connect', Username: unique('nobody'), Password: 'x' })).status);
  assert.deepEqual(tries, [422, 422, 422, 422, 403, 410]);
});

test('accounts have the picture of the person', async () => {
  const sub = unique('pic');
  const png = (bytes) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(bytes)]);
  const visit = async (claims) => (await enter((await arrive({ sub, preferred_username: sub, ...claims })).cookie)).body.User;
  pictures.set('/1.png', png('one')).set('/2.png', png('two')).set('/evil', '<script>');
  const made = await visit({ picture: `${issuer}/1.png` });
  const tag = async () => (await as('/Users')).body.find((u) => u.Id === made.Id).PrimaryImageTag;
  const first = await tag();
  assert.ok(first);
  await visit({ picture: `${issuer}/1.png` });
  assert.equal(await tag(), first, 'the same one is not loaded again');
  await visit({ picture: `${issuer}/2.png` });
  const second = await tag();
  assert.ok(second && second !== first, 'a new one is');
  for (const picture of [`${issuer}/evil`, `${issuer}/none`, 'http://example.com/x.png', 'https://127.0.0.1/x.png', 'https://localhost/x.png', 'https://[::1]/x.png', 'file:///etc/passwd', 'nonsense']) {
    assert.equal((await visit({ picture })).Id, made.Id, `${picture} keeps nobody out`);
    assert.equal(await tag(), second, picture);
  }
  const own = await fetch(`${J}/UserImage?userId=${made.Id}`, { method: 'POST', headers: { 'content-type': 'image/png', authorization: `${DEVICE}, Token="${admin}"` }, body: png('mine').toString('base64') });
  assert.equal(own.status, 204);
  const mine = await tag();
  await visit({ picture: `${issuer}/1.png` });
  assert.equal(await tag(), mine, 'what they picked here stays');
});

test('disabled accounts stay out, and new ones can be turned off', async () => {
  const name = unique('off');
  const made = await enter((await arrive({ sub: name, preferred_username: name })).cookie, { Action: 'create' });
  await as(`/Users/${made.body.User.Id}/Policy`, { method: 'POST', body: { ...made.body.User.Policy, IsDisabled: true } });
  const { status, body } = await enter((await arrive({ sub: name })).cookie);
  assert.deepEqual([status, /disabled/.test(body.detail)], [403, true]);

  await save({ CreateAccounts: false });
  const { cookie } = await arrive({ sub: unique('late'), preferred_username: unique('late') });
  assert.deepEqual([(await enter(cookie, { Action: 'create' })).status, (await enter(cookie)).body.canCreate], [409, false]);
  await save();
});

test('new accounts get the libraries and permissions that were picked', async () => {
  const [one, two] = [randomUUID(), randomUUID()].map((id) => id.replaceAll('-', ''));
  const create = async (changes) => {
    await save(changes);
    return (await enter((await arrive({ sub: unique('lib'), preferred_username: unique('lib') })).cookie, { Action: 'create' })).body.User.Policy;
  };
  const access = ({ EnableAllFolders, EnabledFolders, IsAdministrator }) => [EnableAllFolders, EnabledFolders, IsAdministrator];
  assert.deepEqual(access(await create()), [false, [], false], 'nothing until it is picked');
  assert.deepEqual(access(await create({ EnableAllFolders: true, EnabledFolders: [one] })), [true, [], false]);
  assert.deepEqual(access(await create({ EnabledFolders: [one, two] })), [false, [one, two], false]);

  const keys = ['EnableRemoteAccess', 'EnableContentDownloading', 'EnableVideoPlaybackTranscoding', 'EnableSharedDeviceControl', 'EnableLiveTvAccess', 'EnableLiveTvManagement', 'EnableCollectionManagement', 'EnableSubtitleManagement', 'EnableContentDeletion'];
  const usual = (await newUser(unique('usual'))).Policy;
  for (const [permissions, expected, syncPlay] of [[{}, Object.fromEntries(keys.map((key) => [key, usual[key]])), usual.SyncPlayAccess], ...[true, false].map((on) => { const all = Object.fromEntries(keys.map((key) => [key, on])); return [{ ...all, EnableSyncPlay: on }, all, on ? 'CreateAndJoinGroups' : 'None']; })]) {
    const policy = await create(permissions);
    assert.deepEqual([Object.fromEntries(keys.map((key) => [key, policy[key]])), policy.SyncPlayAccess], [expected, syncPlay]);
  }
  await save();
});

test('a forged or borrowed ID token is refused', async () => {
  const sub = 'x';
  const past = Math.floor(Date.now() / 1000) - 3600;
  const lies = {
    'another key': { key: fake.privateKey },
    'no signature': { token: (p) => `${encode({ alg: 'none' })}.${encode(p)}.` },
    'the shared secret': { token: (p) => { const body = `${encode({ alg: 'HS256', kid: 'k' })}.${encode(p)}`; return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`; } },
    'the public key as a secret': { token: (p) => { const body = `${encode({ alg: 'HS256', kid: 'k' })}.${encode(p)}`; return `${body}.${createHmac('sha256', real.publicKey.export({ type: 'spki', format: 'pem' })).update(body).digest('base64url')}`; } },
    'another app': { claims: { aud: 'someone-else' } },
    'another provider': { claims: { iss: 'https://evil.example' } },
    'too old': { claims: { iat: past, exp: past + 60 } },
    'another sign-in': { claims: { nonce: 'other' } },
    nobody: { claims: { sub: undefined } },
    'more than one app': { claims: { aud: ['jelly', 'other'] } },
    'an app that borrowed it': { claims: { azp: 'other' } },
  };
  for (const [what, lie] of Object.entries(lies)) assert.equal((await arrive({ sub }, lie)).how, 'failed', what);
});

test('a sign-in belongs to the browser that started it', async () => {
  assert.equal((await arrive({ sub: 'x' }, { state: 'other' })).how, 'expired');
  assert.equal((await arrive({ sub: 'x' }, { cookie: undefined })).how, 'expired');
  const good = await arrive({ sub: unique('x'), preferred_username: unique('x') });
  assert.equal(good.how, 'done');
  assert.match(good.setCookie ?? good.start.setCookie, /httponly/i);
  assert.match(good.start.setCookie, /samesite=lax/i);
  assert.equal((await enter(good.start.cookie)).status, 410, 'the cookie from before it is worth nothing');
  assert.equal(new URL((await call(good.path, { cookie: good.start.cookie })).to).searchParams.get('signon'), 'failed', 'the address works once');
  assert.equal((await arrive({ sub: 'x' }, { cookie: `${good.start.cookie.slice(0, -4)}AAAA` })).how, 'expired', 'a cookie that was changed');
  assert.equal((await enter(undefined)).status, 410);
  assert.equal((await enter(good.cookie, {}, { origin: 'https://files.example.com' })).status, 403, 'another website');
  const both = await Promise.all([1, 2, 3].map(() => enter(good.cookie, { Action: 'create' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410, 410], 'three clicks make one account');
});

test('only administrators see and change what is connected', async () => {
  const name = unique('nosy');
  const { body } = await enter((await arrive({ sub: name, preferred_username: name })).cookie, { Action: 'create' });
  for (const [path, more] of [['/SignOn/Accounts'], [`/SignOn/Accounts/${body.User.Id}`, { method: 'DELETE' }], [`/SignOn/Accounts/${body.User.Id}`, { method: 'PUT', body: body.User.Id }], ['/SignOn/Test', { method: 'POST', body: issuer }], ['/SignOn/Mine'], ['/SignOn/Mine', { method: 'DELETE' }], [`/Plugins/${ID}/Configuration`]]) {
    assert.equal((await call(path, more)).status, 401, path);
    if (path !== '/SignOn/Mine') assert.equal((await call(path, { ...more, token: body.AccessToken })).status, 403, path);
  }
  assert.ok((await as('/SignOn/Accounts')).body.some((a) => a.User === name));
  assert.ok(!JSON.stringify((await call('/SignOn/Button')).body).includes(SECRET));
});

test('the provider signs out who lost access, and nobody else does', async () => {
  const name = unique('lost');
  const { body } = await enter((await arrive({ sub: name, preferred_username: name })).cookie);
  const isIn = async () => (await call('/Users/Me', { token: body.AccessToken })).status === 200;
  const now = Math.floor(Date.now() / 1000);
  const good = { iss: issuer, aud: 'jelly', sub: name, iat: now, exp: now + 120, jti: randomUUID(), events: { 'http://schemas.openid.net/event/backchannel-logout': {} } };
  const tell = async (token) => (await fetch(`${J}/SignOn/Logout`, { method: 'POST', body: new URLSearchParams({ logout_token: token }) })).status;
  const { events, ...noEvents } = good;
  for (const [what, token] of Object.entries({
    nothing: '', 'another key': signed(good, fake.privateKey), 'no signature': `${encode({ alg: 'none' })}.${encode(good)}.`, 'another app': signed({ ...good, aud: 'other' }),
    'another provider': signed({ ...good, iss: 'https://evil.example' }), 'too old': signed({ ...good, iat: now - 900, exp: now - 600 }), 'an ID token': signed({ ...noEvents, nonce: 'x' }), 'one with a nonce': signed({ ...good, nonce: 'x' }), 'no event': signed(noEvents), 'nobody in it': signed({ ...good, sub: undefined }),
  })) assert.deepEqual([await tell(token), await isIn()], [400, true], what);
  assert.deepEqual([await tell(signed({ ...good, sub: 'stranger' })), await isIn()], [200, true], 'someone else');
  assert.deepEqual([await tell(signed(good, real.privateKey, { alg: 'RS256', kid: 'k', typ: 'logout+jwt' })), await isIn()], [200, false]);
});

test('people see who is connected to their account, and can end it', async () => {
  const name = unique('own');
  const { Id } = await newUser(name);
  const here = (await call('/Users/AuthenticateByName', { method: 'POST', body: { Username: name, Pw: 'pw' }, device: 'other' })).body.AccessToken;
  assert.equal((await call('/SignOn/Mine', { token: here })).status, 204);
  const sub = unique('friend');
  const { cookie } = await arrive({ sub, preferred_username: sub });
  const through = await enter(cookie, { Action: 'connect', Username: name, Password: 'pw' }, { device: 'third' });
  assert.deepEqual((await call('/SignOn/Mine', { token: here })).body, { name: sub });
  assert.equal((await call('/SignOn/Mine', { method: 'DELETE', token: here })).status, 204);
  assert.deepEqual(await Promise.all([here, through.body.AccessToken].map(async (token) => (await call('/Users/Me', { token })).status)), [200, 401], 'only who did it stays');
  assert.equal((await as('/SignOn/Accounts')).body.some((a) => a.UserId === Id), false);
});

test('the secret goes in and never comes out, and stays with its provider', async () => {
  const config = async () => (await as(`/Plugins/${ID}/Configuration`)).body;
  const works = async () => (await arrive({ sub: unique('s'), preferred_username: unique('s') })).how;
  const now = await config();
  assert.deepEqual([now.ClientSecret, now.HasClientSecret, JSON.stringify(now).includes(SECRET)], ['', true, false]);
  await save({ ClientSecret: '' });
  assert.equal(await works(), 'done', 'saving something else keeps it');
  await save({ ClientSecret: '', IssuerUrl: 'https://evil.example' });
  assert.equal((await config()).HasClientSecret, false, 'another provider does not get it');
  await save();
  assert.equal(await works(), 'done');
});

test('a provider has to be who it says it is, and encrypted unless it is at home', async () => {
  const tryOut = async (address) => { const { status, body } = await as('/SignOn/Test', { method: 'POST', body: address }); return [status, body.message]; };
  assert.equal((await tryOut(issuer))[0], 200);
  assert.equal((await tryOut(`${issuer}/.well-known/openid-configuration`))[0], 200);
  const [status, why] = await tryOut(`${issuer}/other`);
  assert.deepEqual([status, /calls itself http:\/\/127/.test(why)], [400, true]);
  for (const address of ['http://login.example.com', 'http://8.8.8.8', 'ftp://127.0.0.1', 'nonsense']) assert.match((await tryOut(address))[1], /must start with https/, address);
  await save({ ServerAddress: 'http://jellyfin.example.com' });
  assert.match((await call('/SignOn/Start')).to, /signon=unreachable/);
  await save();
});

test('a flood of sign-ins gets in nobody\'s way', async () => {
  const name = unique('calm');
  const { cookie } = await arrive({ sub: name, preferred_username: name });
  for (let i = 0; i < 60; i++) await Promise.all(Array.from({ length: 100 }, () => fetch(`${J}/SignOn/Start`, { redirect: 'manual' }).then((r) => r.arrayBuffer())));
  assert.equal((await enter(cookie)).status, 200);
});

test('the web app gets the script, however it is asked for', async () => {
  for (const path of ['/web/', '/web/index.html']) {
    const page = await fetch(J + path, { headers: { 'accept-encoding': 'gzip, br', 'if-none-match': '*' } });
    const text = await page.text();
    assert.deepEqual([page.status, text.split('SignOn/login.js').length, text.includes('</html>')], [200, 2, true], path);
  }
  assert.ok(!(await (await fetch(`${J}/web/config.json`)).text()).includes('SignOn'));
  const text = async (path) => (await fetch(J + path)).text();
  assert.match(await text('/web/?signon-preview'), /<head><script src="..\/SignOn\/preview.js">/, 'before all others');
  assert.ok(!(await text('/web/')).includes('preview.js'));
  assert.match(await text('/SignOn/preview.js'), /localStorage/);
});
