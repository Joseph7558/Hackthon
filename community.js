import { randomUUID } from 'node:crypto';
import { cycles, edges, norm } from './engine.js';

export const sizes = [4, 6, 8];
export const price = minutes => minutes / 15 * 10;
export const reserved = (db, user) => db.sessions
  .filter(s => s.learner === user && ['held', 'disputed'].includes(s.escrow))
  .reduce((sum, s) => sum + s.amount, 0);

export function timetable(links) {
  const options = [0, 1].map(parity => {
    const pairs = links.filter((_, index) => index % 2 === parity);
    return pairs[0].slots.flatMap(start => {
      const assigned = pairs.map(link => {
        const slot = link.slots.find(s => s.date === start.date && s.start === start.start);
        return slot && { ...slot, trainer: link.trainer, learner: link.learner, skill: link.skill };
      });
      return assigned.every(Boolean) ? [assigned] : [];
    });
  });
  for (const a of options[0]) for (const b of options[1]) {
    const end = round => Math.max(...round.map(s => s.end));
    const day = a[0].date.localeCompare(b[0].date);
    if (day < 0 || (!day && end(a) <= b[0].start)) return [a, b];
    if (day > 0 || (!day && end(b) <= a[0].start)) return [b, a];
  }
  return null;
}

export function queueProfile(u, q) {
  const preferences = { ...u.preferences };
  for (const key of ['mode', 'method', 'duration']) if (q[key]) preferences[key] = q[key];
  if (q.language) preferences.languages = preferences.languages.filter(l => norm(l) === norm(q.language));
  return {
    ...u, preferences,
    learn: u.learn.filter(s => (!q.skill || norm(s.skill) === norm(q.skill)) && (!q.specialization || norm(s.specialization) === norm(q.specialization)))
      .map(s => ({ ...s, target: Math.max(s.target || 2, q.level || 0) })),
    learning: q.date ? u.learning.filter(s => s.date === q.date) : u.learning
  };
}

export function candidates(db) {
  const queue = db.queue.filter(q => !q.proposal).slice(0, 40);
  const byId = new Map(queue.map(q => [q.user, q]));
  const users = db.users.filter(u => byId.has(u.id)).map(u => queueProfile(u, byId.get(u.id)));
  const links = edges(users, db.sessions, { allSlots: true, community: true })
    .filter(e => users.find(u => u.id === e.learner).credits >= price(e.slots[0].end - e.slots[0].start));
  const options = cycles(links, 8, { lengths: sizes, limit: 18000 }).flatMap(c => {
    const ids = c.links.map(e => e.trainer);
    if (ids.some(id => byId.get(id).size && byId.get(id).size !== ids.length)) return [];
    const rounds = timetable(c.links);
    return rounds ? [{ ids, rounds, links: c.links, weakest: Math.min(...c.links.map(e => e.score)),
      total: c.links.reduce((sum, e) => sum + e.score, 0),
      fairness: -db.sessions.filter(s => s.status === 'completed' && ids.includes(s.trainer)).length,
      waiting: -ids.reduce((sum, id) => sum + byId.get(id).at, 0) }] : [];
  });
  const priority = (a, b) => b.ids.length - a.ids.length || b.weakest - a.weakest ||
    b.total - a.total || b.fairness - a.fairness || b.waiting - a.waiting;
  options.sort(priority);
  let best = [];
  const rank = list => [list.reduce((sum, c) => sum + c.ids.length, 0),
    list.length ? Math.min(...list.map(c => c.weakest)) : 0,
    ...['total', 'fairness', 'waiting'].map(key => list.reduce((sum, c) => sum + c[key], 0))];
  const better = (a, b) => {
    const i = a.findIndex((v, index) => v !== b[index]);
    return i >= 0 && a[i] > b[i];
  };
  // Greedy baseline remains available when the bounded packing search runs out.
  const used = new Set();
  for (const c of options) if (!c.ids.some(id => used.has(id))) {
    best.push(c);
    c.ids.forEach(id => used.add(id));
  }
  let visits = 0;
  function pack(index, chosen, members) {
    if (++visits > 5000) return;
    if (better(rank(chosen), rank(best))) best = chosen;
    for (let i = index; i < Math.min(options.length, 80) && visits < 5000; i++) {
      const c = options[i];
      if (!c.ids.some(id => members.has(id))) pack(i + 1, [...chosen, c], new Set([...members, ...c.ids]));
    }
  }
  pack(0, [], new Set());
  return best;
}

export function restore(db, exchange, excluded = []) {
  db.queue = db.queue.filter(q => q.proposal !== exchange.id || !excluded.includes(q.user));
  for (const q of db.queue.filter(q => q.proposal === exchange.id)) delete q.proposal;
}

export function maintain(db, notify) {
  let changed = false;
  for (const e of db.exchanges.filter(e => e.community && e.status === 'pending' && e.expires <= Date.now())) {
    e.status = 'expired';
    restore(db, e, e.participants.filter(id => !e.accepted.includes(id)));
    e.participants.forEach(id => notify(id, 'Community proposal expired'));
    changed = true;
  }
  if (db.queue.filter(q => !q.proposal).length < 4) return changed;
  for (const c of candidates(db)) {
    const e = { id: randomUUID(), community: true, credit: true, participants: c.ids,
      accepted: [], status: 'pending', expires: Date.now() + 180000,
      links: c.links.map(({ slots, ...link }) => link), rounds: c.rounds };
    db.exchanges.push(e);
    for (const q of db.queue.filter(q => c.ids.includes(q.user))) q.proposal = e.id;
    c.ids.forEach(id => notify(id, 'A community loop is ready for your decision'));
    changed = true;
  }
  return changed;
}
