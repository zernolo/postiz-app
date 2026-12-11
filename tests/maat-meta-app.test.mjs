import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  isMetaProvider, listMetaApps, resolveMetaApp, sameMetaAccount,
} from '../libraries/nestjs-libraries/src/integrations/meta-app.config.ts';

const original = process.env.MAAT_META_APPS;
afterEach(() => {
  if (original === undefined) delete process.env.MAAT_META_APPS;
  else process.env.MAAT_META_APPS = original;
});

const app = {
  key: 'maat', name: 'MAAT', appId: '123', appSecret: 'test-secret',
  instagramConfigId: '456', organizations: ['org-a'],
};
const second = {
  key: 'second', name: 'Second app', appId: '789', appSecret: 'second-secret',
  organizations: ['org-a', 'org-b'],
};
const configure = (...apps) => {
  process.env.MAAT_META_APPS = JSON.stringify(apps);
};

test('legacy channels do not depend on a new registry', () => {
  delete process.env.MAAT_META_APPS;
  assert.equal(resolveMetaApp(null, 'org-a'), undefined);
  assert.equal(resolveMetaApp('legacy', 'org-a'), undefined);
  assert.deepEqual(listMetaApps('org-a'), [
    { key: 'legacy', name: 'Existing Meta application' },
  ]);
});

test('app selection is independent and an absent config does not inherit legacy', () => {
  configure(app, second);
  assert.equal(resolveMetaApp('maat', 'org-a').appId, '123');
  assert.equal(resolveMetaApp('second', 'org-a').appId, '789');
  assert.equal(resolveMetaApp('maat', 'org-a').instagramConfigId, '456');
  assert.equal(resolveMetaApp('second', 'org-a').instagramConfigId, undefined);
  assert.equal(resolveMetaApp('maat', 'org-a').appSecret, 'test-secret');
});

test('application list is organization scoped and excludes secrets and IDs', () => {
  configure(app, second);
  assert.deepEqual(listMetaApps('org-b'), [
    { key: 'legacy', name: 'Existing Meta application' },
    { key: 'second', name: 'Second app' },
  ]);
  assert.deepEqual(listMetaApps('org-c'), [
    { key: 'legacy', name: 'Existing Meta application' },
  ]);
  assert.equal(JSON.stringify(listMetaApps('org-a')).includes('secret'), false);
  assert.throws(() => resolveMetaApp('maat', 'org-b'), /not available/);
  assert.throws(() => resolveMetaApp('missing', 'org-a'), /not available/);
  assert.throws(() => resolveMetaApp('maat'), /not available/);
});

test('invalid, duplicate or reserved keys fail without exposing secrets', () => {
  configure(app, { ...app, appSecret: 'do-not-log-this' });
  assert.throws(() => listMetaApps('org-a'), (error) =>
    error.message === 'Invalid MAAT_META_APPS configuration');
  configure({ ...app, key: 'legacy' });
  assert.throws(() => resolveMetaApp('maat', 'org-a'), /Invalid MAAT_META_APPS/);
  configure({ ...app, organizations: [] });
  assert.throws(() => listMetaApps('org-a'), /Invalid MAAT_META_APPS/);
  process.env.MAAT_META_APPS = '{"secret":"do-not-log-this"';
  assert.throws(() => listMetaApps('org-a'), (error) =>
    error.message === 'Invalid MAAT_META_APPS configuration');
  assert.equal(resolveMetaApp('legacy', 'org-a'), undefined);
});

test('only Facebook and Instagram Business use this registry', () => {
  assert.equal(isMetaProvider('facebook'), true);
  assert.equal(isMetaProvider('instagram'), true);
  assert.equal(isMetaProvider('instagram-standalone'), false);
  assert.equal(isMetaProvider('threads'), false);
});

test('migration requires the same nonempty account ID, never a username', () => {
  assert.equal(sameMetaAccount('123', '123'), true);
  assert.equal(sameMetaAccount('123', '456'), false);
  assert.equal(sameMetaAccount('', ''), false);
  assert.equal(sameMetaAccount(undefined, undefined), false);
  assert.equal(sameMetaAccount('123', undefined), false);
});
