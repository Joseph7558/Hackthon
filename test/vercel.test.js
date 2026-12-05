import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictError, createStore, redisConfig } from '../store.js';
import { createHandler } from '../server.js';

function mockRedis() {
  const data = new Map();
  let simulateConflictOnce = false;
  async function fetchImpl(url, options) {
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    const body = JSON.parse(options.body);
    if (url.endsWith('/pipeline')) {
      const results = body.map(([cmd, key]) => {
        assert.equal(cmd, 'GET');
        return { result: data.has(key) ? data.get(key) : null };
      });
      return new Response(JSON.stringify(results), { status: 200 });
    }
    const [cmd, , numKeys, key, verKey, serialized, expectedVer] = body;
    assert.equal(cmd, 'EVAL');
    assert.equal(numKeys, 2);
    if (simulateConflictOnce) {
      simulateConflictOnce = false;
      const curVer = Number(data.get(verKey) || '0') + 1;
      data.set(verKey, String(curVer));
    }
    const exists = data.has(key);
    const curVer = data.get(verKey) || '0';
    if (exists && curVer !== String(expectedVer)) {
      return new Response(JSON.stringify({ result: -1 }), { status: 200 });
    }
    const nextVer = Number(curVer) + 1;
    data.set(key, serialized);
    data.set(verKey, String(nextVer));
    return new Response(JSON.stringify({ result: nextVer }), { status: 200 });
  }
  return {
    data,
    fetchImpl,
    triggerConflictOnce() { simulateConflictOnce = true; }
  };
}

test('redisConfig supports both Upstash and Vercel KV env vars', () => {
  assert.equal(redisConfig({}), null);
  assert.deepEqual(
    redisConfig({ UPSTASH_REDIS_REST_URL: 'https://example.upstash.io/', UPSTASH_REDIS_REST_TOKEN: 'tok' }),
    { url: 'https://example.upstash.io', token: 'tok' }
  );
  assert.deepEqual(
    redisConfig({ KV_REST_API_URL: 'https://kv.example.com/', KV_REST_API_TOKEN: 'kvtok' }),
    { url: 'https://kv.example.com', token: 'kvtok' }
  );
});

test('Redis store initializes, persists, and detects CAS conflicts', async () => {
  const redis = mockRedis();
  const env = { UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'test-token' };
  const store = createStore({
    env,
    fetchImpl: redis.fetchImpl,
    initFn: db => { db.users.push({ id: 'u1', name: 'Init' }); }
  });
  assert.equal(store.isRemote, true);
  const first = await store.load();
  assert.equal(first.db.users.length, 1);
  assert.equal(first.version, '1');

  first.db.users.push({ id: 'u2', name: 'Second' });
  const v2 = await store.save(first.db, first.version);
  assert.equal(v2, '2');

  const reloaded = await store.load();
  assert.equal(reloaded.db.users.length, 2);
  assert.equal(reloaded.version, '2');

  await assert.rejects(() => store.save(first.db, '1'), ConflictError);
});

test('serverless handler supports pre-parsed req.body, cross-instance persistence, and CAS retry', async () => {
  const redis = mockRedis();
  const env = { KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 'test-token' };
  const store = createStore({ env, fetchImpl: redis.fetchImpl });

  async function callHandler(handler, { url, method = 'GET', body, headers = {} }) {
    const req = { url, method, headers: { 'x-forwarded-for': '203.0.113.9', ...headers }, body };
    const out = {};
    await handler(req, {
      writeHead(status) { out.status = status; },
      end(payload) { out.body = JSON.parse(payload); }
    });
    return out;
  }

  // Instance 1 registers a user with Vercel-style pre-parsed req.body
  const instance1 = createHandler({ store, demo: false });
  const reg = await callHandler(instance1, {
    url: '/api/register',
    method: 'POST',
    body: { name: 'Ada', email: 'ada@example.com', password: 'Password123' }
  });
  assert.equal(reg.status, 200);
  assert.ok(reg.body.token);

  // Trigger a simulated CAS conflict on next save; instance 2 should retry and succeed
  const instance2 = createHandler({ store, demo: false });
  redis.triggerConflictOnce();
  const msg = await callHandler(instance2, {
    url: '/api/assessment',
    method: 'POST',
    headers: { authorization: `Bearer ${reg.body.token}` },
    body: JSON.stringify({ skill: 'SQL', answer: 'Completed queries' })
  });
  assert.equal(msg.status, 200);

  // Instance 3 reads state persisted in Redis
  const instance3 = createHandler({ store, demo: false });
  const state = await callHandler(instance3, {
    url: '/api/state',
    headers: { authorization: `Bearer ${reg.body.token}` }
  });
  assert.equal(state.status, 200);
  assert.equal(state.body.me.name, 'Ada');
  assert.equal(state.body.assessments.length, 1);

  // Throwing req.body getter (malformed JSON in Vercel runtime) returns 400 Invalid JSON
  const badReq = { url: '/api/login', method: 'POST', headers: {} };
  Object.defineProperty(badReq, 'body', {
    get() { throw new Error('bad json'); },
    enumerable: true
  });
  const badOut = {};
  await instance3(badReq, {
    writeHead(status) { badOut.status = status; },
    end(payload) { badOut.body = JSON.parse(payload); }
  });
  assert.equal(badOut.status, 400);
  assert.equal(badOut.body.error, 'Invalid JSON');
});

test('Vercel api/[...path].js entrypoint exports default handler', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skillloop-vercel-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.DATA_DIR = dir;
  const { default: vercelHandler } = await import('../api/[...path].js');
  assert.equal(typeof vercelHandler, 'function');
  const out = {};
  await vercelHandler(
    { url: '/api/state', method: 'GET', headers: {} },
    {
      writeHead(status) { out.status = status; },
      end(payload) { out.body = JSON.parse(payload); }
    }
  );
  assert.equal(out.status, 401);
  assert.equal(out.body.error, 'Login required');
});
