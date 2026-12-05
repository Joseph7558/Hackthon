import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { candidates, timetable } from '../community.js';

const date = '2099-01-01';
const prefs = { languages: ['English'], duration: 30, style: 'Practical', mode: 'online', method: 'Live' };
function fixtures(size) {
  const availability = [{ date, start: 600, end: 660 }];
  const users = Array.from({ length: size }, (_, i) => ({
    id: String(i), credits: 100, preferences: prefs, teaching: availability, learning: availability,
    teach: [{ skill: 'Skill '+i, level: 4 }],
    learn: [{ skill: 'Skill '+((i+size-1)%size), level: 1, target: 3 }]
  }));
  return { users, sessions: [], queue: users.map(u => ({ user: u.id, at: 1 })) };
}

for (const size of [4, 6, 8]) test(`forms a two-round ${size}-member community`, () => {
  const [match] = candidates(fixtures(size));
  assert.equal(match.ids.length, size);
  assert.equal(new Set(match.ids).size, size);
  for (const round of match.rounds) {
    assert.equal(round.length, size / 2);
    assert.equal(new Set(round.flatMap(s => [s.trainer, s.learner])).size, size);
    assert.equal(new Set(round.map(s => s.start)).size, 1);
  }
  assert.ok(match.rounds[0].every(s => s.end <= match.rounds[1][0].start));
});

test('does not propose odd, incompatible, unavailable, blocked or unfunded communities', () => {
  assert.equal(candidates(fixtures(5)).length, 0);
  for (const invalidate of [
    u => { u.learn[0].skill = 'Unknown'; },
    u => { u.learning = []; },
    u => { u.credits = 19; },
    u => { u.blocked = ['1']; },
    u => { u.learning = [{ date, start: 600, end: 630 }]; u.teaching = u.learning; }
  ]) {
    const db = fixtures(4);
    invalidate(db.users[0]);
    assert.equal(candidates(db).length, 0);
  }
});

test('pairwise availability can fail simultaneous round scheduling', () => {
  const slot = start => [{ date, start, end: start + 30 }];
  assert.equal(timetable([600,630,630,660].map((start,i) => ({
    trainer: i, learner: (i+1)%4, skill: String(i), slots: slot(start)
  }))), null);
});

test('HTTP queue, consent, escrow, safe links, completion and cancellation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skillloop-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.DATA_DIR = dir;
  process.env.DEMO_MODE = '1';
  const { handleRequest } = await import('../server.js');
  async function invoke(url, body, token) {
    const req = {
      url, method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: 'Bearer '+token },
      socket: { remoteAddress: 'test' },
      async *[Symbol.asyncIterator]() { if (body !== undefined) yield JSON.stringify(body); }
    };
    const result = {};
    await handleRequest(req, {
      writeHead(code) { result.status = code; },
      end(data) { result.body = data; }
    });
    return result;
  }
  async function request(route, body, token, expected=200) {
    const res = await invoke('/api/'+route, body, token);
    const data = JSON.parse(res.body);
    assert.equal(res.status, expected, JSON.stringify(data));
    return data;
  }
  assert.equal((await invoke('/dashboard.js')).status, 200);
  await request('state', undefined, '', 401);
  const { token: josephToken } = await request('login', { email:'joseph@demo.local', password:'Demo12345' });
  const joseph = await request('state', undefined, josephToken);
  assert.equal(joseph.me.name, 'Joseph');
  assert.equal(joseph.users.length, 15);
  assert.equal(new Set(joseph.catalog.map(s => s.category)).size, 6);
  const incoming = joseph.exchanges.find(e => e.status === 'pending');
  assert.equal(joseph.users.find(u => u.id === incoming.requester).name, 'Priya');
  assert.equal(incoming.links[0].skill, 'Cybersecurity');
  assert.ok(joseph.notifications.some(n => n.exchange === incoming.id && !n.read));
  const tokens = [];
  for (let i=1; i<=4; i++) {
    const { token } = await request('login', { email: 'group-4-'+i+'@demo.local', password: 'Demo12345' });
    tokens.push(token);
    await request('queue', { size: 4 }, token);
  }
  await request('queue', { size: 4 }, tokens[0], 400);
  let state = await request('state', undefined, tokens[0]);
  const id = state.queue.proposal;
  assert.equal(state.exchanges[0].participants.length, 4);
  for (const token of tokens.slice(0,3)) await request('respond', { id, accept: true }, token);
  assert.equal((await request('state', undefined, tokens[0])).sessions.length, 0);
  await request('respond', { id, accept: true }, tokens[3]);
  state = await request('state', undefined, tokens[0]);
  assert.equal(state.sessions.length, 2);
  assert.equal(state.me.credits, 80);
  assert.equal(state.me.reserved, 20);
  const session = state.sessions.find(s => s.trainer === state.me.id);
  const learner = tokens[Number(session.learner.at(-1))-1];
  await request('session', { id: session.id, action: 'notes', meeting: 'javascript:alert(1)' }, tokens[0], 400);
  await request('session', { id: session.id, action: 'notes', meeting: 'https://example.com/meet' }, tokens[0]);
  await request('session', { id: session.id, action: 'complete' }, tokens[0]);
  await request('session', { id: session.id, action: 'complete' }, learner);
  await request('review', { session: session.id, rating: 5 }, learner);
  await request('review', { session: session.id, rating: 5 }, learner, 400);
  await request('cancelExchange', { id }, tokens[0]);
  state = await request('state', undefined, tokens[0]);
  assert.equal(state.me.credits, 100);
  assert.equal(state.me.reserved, 0);
  const completed = state.sessions.find(s => s.id===session.id);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.escrow, 'held');
});
