import fs from 'node:fs';
import path from 'node:path';

export const blank = () => ({
  users: [], exchanges: [], sessions: [], transactions: [], reviews: [],
  messages: [], reports: [], roadmaps: [], notifications: [], assessments: [],
  tokens: {}, queue: [], audit: []
});

export class ConflictError extends Error {
  constructor(message = 'Concurrent database update detected') {
    super(message);
    this.name = 'ConflictError';
  }
}

export function redisConfig(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

const CAS_LUA = `
local cur = redis.call('GET', KEYS[1])
local ver = redis.call('GET', KEYS[2]) or '0'
if cur ~= false and ver ~= ARGV[2] then
  return -1
end
local nextVer = tonumber(ver) + 1
redis.call('SET', KEYS[1], ARGV[1])
redis.call('SET', KEYS[2], tostring(nextVer))
return nextVer
`;

async function redisCommand(config, body, endpoint = '', fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`${config.url}${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Redis request failed (${res.status}): ${text}`);
  return JSON.parse(text);
}

async function saveRedis(config, key, db, expectedVersion, fetchImpl) {
  const payload = await redisCommand(
    config,
    ['EVAL', CAS_LUA, 2, key, `${key}:ver`, JSON.stringify(db), String(expectedVersion)],
    '',
    fetchImpl
  );
  if (payload.error) throw new Error(`Redis error: ${payload.error}`);
  if (Number(payload.result) === -1) throw new ConflictError();
  return String(payload.result);
}

async function loadRedis(config, key, initFn, fetchImpl) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const results = await redisCommand(
      config,
      [['GET', key], ['GET', `${key}:ver`]],
      '/pipeline',
      fetchImpl
    );
    if (!Array.isArray(results) || results.length < 2) {
      throw new Error('Unexpected Redis pipeline response');
    }
    if (results[0]?.error || results[1]?.error) {
      throw new Error(`Redis error: ${results[0]?.error || results[1]?.error}`);
    }
    const raw = results[0].result;
    const ver = results[1].result;
    if (raw === null || raw === undefined) {
      const db = blank();
      if (initFn) initFn(db);
      try {
        const nextVer = await saveRedis(config, key, db, '0', fetchImpl);
        return { db, version: nextVer };
      } catch (err) {
        if (err instanceof ConflictError && attempt === 0) continue;
        throw err;
      }
    }
    return { db: { ...blank(), ...JSON.parse(raw) }, version: String(ver || '0') };
  }
  throw new ConflictError();
}

export function createStore({ demo = false, initFn = null, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = redisConfig(env);
  if (config) {
    const key = env.REDIS_KEY || (demo ? 'skillloop:demo:db' : 'skillloop:db');
    return {
      isRemote: true,
      mode: 'redis',
      key,
      async load() {
        return loadRedis(config, key, initFn, fetchImpl);
      },
      async save(db, version) {
        return saveRedis(config, key, db, version, fetchImpl);
      }
    };
  }

  const dir = env.DATA_DIR || (demo ? './demo-v2-data' : (env.VERCEL ? '/tmp/skillloop-data' : './data'));
  if (env.VERCEL && !env.DATA_DIR) {
    console.warn('SkillLoop is using ephemeral /tmp storage on Vercel. Configure Upstash Redis env vars for persistence.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'db.json');
  const db = { ...blank(), ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}) };
  if (initFn) initFn(db);
  const writeLocal = (state) => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };
  writeLocal(db);

  return {
    isRemote: false,
    mode: 'file',
    file,
    async load() {
      return { db, version: 'local' };
    },
    async save(state) {
      writeLocal(state);
      return 'local';
    }
  };
}
