import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
  MAAT_SSO_APP,
  MaatSsoError,
  activeMaatBinding,
  beginMaatLogin,
  checkMaatStartOrigin,
  completeMaatLogin,
  readMaatSsoConfig,
} from '../apps/backend/src/services/auth/maat-sso.ts';

const cfg = {
  issuer: 'https://identity.example.invalid/realms/maat',
  frontendUrl: 'https://postiz.example.invalid',
  loginUrl: 'https://broker.example.invalid/login',
  exchangeUrl: 'https://broker.example.invalid/exchange',
  credential: randomBytes(32).toString('base64url'),
};
const native = {
  issuer: cfg.issuer, subject: 'verified-subject', userId: 'native-user-id',
  validUntil: null,
};
const code = randomBytes(32).toString('base64url');

function fixture(actor = { issuer: cfg.issuer, subject: native.subject, email: 'same@example.invalid' }, grant = native) {
  const attempts = new Map();
  let exchanged = 0;
  let stored;
  return {
    attempts,
    get exchanged() { return exchanged; },
    async begin() {
      const result = await beginMaatLogin(cfg, async (state, verifier) => {
        attempts.set(state, verifier);
        stored = verifier;
        return true;
      });
      const url = new URL(result.url);
      assert.equal(url.origin + url.pathname, cfg.loginUrl);
      assert.equal(url.searchParams.get('app'), MAAT_SSO_APP);
      assert.equal(url.searchParams.get('state'), result.state);
      assert.equal(url.searchParams.get('challenge'), createHash('sha256').update(stored).digest('base64url'));
      return result;
    },
    complete(input) {
      return completeMaatLogin(cfg, input,
        async (state) => {
          const verifier = attempts.get(state) ?? null;
          attempts.delete(state);
          return verifier;
        },
        async (issuer, subject) => {
          assert.equal(issuer, cfg.issuer);
          assert.equal(subject, actor.subject);
          return grant;
        },
        async (url, opts) => {
          exchanged++;
          assert.equal(url, cfg.exchangeUrl);
          assert.equal(opts.method, 'POST');
          assert.equal(opts.redirect, 'error');
          assert.equal(opts.headers.Authorization, 'Bearer ' + cfg.credential);
          assert.equal(opts.body.get('app'), MAAT_SSO_APP);
          assert.equal(opts.body.get('code'), code);
          assert.equal(opts.body.get('verifier'), stored);
          return Response.json(actor);
        });
    },
  };
}

test('disabled and insecure configurations fail closed', () => {
  assert.throws(() => readMaatSsoConfig({}), e => e instanceof MaatSsoError && e.status === 404);
  assert.throws(() => readMaatSsoConfig({ MAAT_SSO_ENABLED: 'true', NOT_SECURED: 'true' }), /Accesso MAAT/);
  assert.throws(() => readMaatSsoConfig({ MAAT_SSO_ENABLED: 'true', MAAT_SSO_LOGIN_URL: 'http://localhost/login' }), e => e.reason === 'configuration');
});

test('broker handoff binds state cookie, PKCE verifier and exact existing native user', async () => {
  const f = fixture();
  const attempt = await f.begin();
  const input = { state: attempt.state, code, cookie: attempt.state };
  assert.deepEqual(await f.complete(input), native);
  assert.equal(f.attempts.size, 0);
  assert.equal(f.exchanged, 1);
  await assert.rejects(() => f.complete(input), e => e.reason === 'expired_or_replayed_state');
  assert.equal(f.exchanged, 1);
});

test('wrong browser cookie does not consume or exchange valid state', async () => {
  const f = fixture();
  const attempt = await f.begin();
  await assert.rejects(() => f.complete({ state: attempt.state, code, cookie: randomBytes(32).toString('base64url') }), e => e.reason === 'callback_state');
  assert.equal(f.exchanged, 0);
  assert.equal(f.attempts.size, 1);
});

test('wrong issuer is denied before looking up native account', async () => {
  const f = fixture({ issuer: 'https://other.example.invalid', subject: native.subject });
  const a = await f.begin();
  await assert.rejects(() => f.complete({ state: a.state, code, cookie: a.state }), e => e.reason === 'exchange_identity');
});

test('same email does not bind unknown subject or register a new account', async () => {
  const f = fixture({ issuer: cfg.issuer, subject: 'stranger', email: 'same@example.invalid' }, null);
  const a = await f.begin();
  await assert.rejects(() => f.complete({ state: a.state, code, cookie: a.state }), e => e.reason === 'unmapped_or_expired_identity');
});

test('expired binding is rejected, and current session mapping cannot switch native user', async () => {
  const f = fixture(undefined, { ...native, validUntil: new Date(0) });
  const a = await f.begin();
  await assert.rejects(() => f.complete({ state: a.state, code, cookie: a.state }), e => e.reason === 'unmapped_or_expired_identity');
  assert.equal(activeMaatBinding(null, cfg.issuer, native.userId), false);
  assert.equal(activeMaatBinding(native, cfg.issuer, 'another-user'), false);
  assert.equal(activeMaatBinding(native, cfg.issuer, native.userId), true);
});

test('transport errors consume the state and never replay exchange', async () => {
  const a = await beginMaatLogin(cfg, async () => true);
  let consumed = false;
  const consume = async () => {
    if (consumed) return null;
    consumed = true;
    return randomBytes(32).toString('base64url');
  };
  const broken = async () => { throw new Error('redacted upstream'); };
  const input = { state: a.state, code, cookie: a.state };
  await assert.rejects(() => completeMaatLogin(cfg, input, consume, async () => native, broken), e => e.reason === 'exchange_transport');
  await assert.rejects(() => completeMaatLogin(cfg, input, consume, async () => native, broken), e => e.reason === 'expired_or_replayed_state');
});

test('two callback deliveries for one state produce only one exchange', async () => {
  const f = fixture();
  const a = await f.begin();
  const input = { state: a.state, code, cookie: a.state };
  const results = await Promise.allSettled([f.complete(input), f.complete(input)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(f.exchanged, 1);
});

test('malformed broker identity is denied and never reaches binding lookup', async () => {
  const a = await beginMaatLogin(cfg, async () => true);
  await assert.rejects(() => completeMaatLogin(
    cfg,
    { state: a.state, code, cookie: a.state },
    async () => randomBytes(32).toString('base64url'),
    async () => { throw new Error('must not resolve account'); },
    async () => new Response('not json', { status: 200 })
  ), e => e.reason === 'exchange_identity');
});

test('login initiation accepts only the configured frontend origin', () => {
  assert.doesNotThrow(() => checkMaatStartOrigin(cfg, 'https://postiz.example.invalid'));
  assert.throws(() => checkMaatStartOrigin(cfg, 'https://other.example.invalid'), e => e.reason === 'start_origin');
  assert.throws(() => checkMaatStartOrigin(cfg, undefined), e => e.reason === 'start_origin');
});
