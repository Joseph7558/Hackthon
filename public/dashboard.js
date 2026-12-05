export function dashboard(state, p) {
  const { E, nav, slot, name, weekly } = p;
  const milestones = state.roadmaps.flatMap(r => r.steps);
  const done = milestones.filter(s => s.done).length;
  const percent = milestones.length ? Math.round(done / milestones.length * 100) : 0;
  const upcoming = state.sessions.filter(s => s.status === 'booked').sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start);
  const incoming = state.exchanges.filter(e => !e.community && e.status === 'pending' &&
    !e.accepted.includes(state.me.id) && (e.requester || e.accepted[0]));
  const rankings = state.leaderboard?.[weekly ? 0 : 1] || [];
  const activity = Array.from({length:5}, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - 4 + i);
    return { label: day.toLocaleDateString(undefined,{weekday:'short'}), count: state.sessions.filter(s=>s.status==='completed'&&s.completedAt&&new Date(s.completedAt).toDateString()===day.toDateString()).length };
  });
  const max = Math.max(1, ...activity.map(d=>d.count));
  return `<div class="dashboard"><div class="stack">
    <section class="hero"><h1>Learn together.<br>Grow in loops.</h1><p>Find a compatible group, teach your skill and learn something new.</p><div>${nav('Find my SkillLoop →','Match')}${nav('Direct requests','Explore')}</div></section>
    ${incoming.length?`<section><h2>Incoming requests</h2>${incoming.map(e=>`<p><b>${E(name(e.requester||e.accepted[0]))}</b> requested a lesson · ${E(e.links.map(l=>l.skill).join(', '))}</p>`).join('')}${nav('Review requests','My Loops')}</section>`:''}
    <div class="stats"><section class="stat gold"><h2>SkillCoins</h2><div class="number">${state.me.credits}</div><small>Available · ${state.me.reserved||0} reserved</small></section><section class="stat purple"><h2>My skills</h2><div class="number">${state.me.teach.length+state.me.learn.length}</div><small>${state.me.teach.length} teaching · ${state.me.learn.length} learning</small></section></div>
    <section><h2>Upcoming sessions</h2>${upcoming.slice(0,4).map(s=>`<p><b>${E(s.skill)}</b> · ${E(slot(s))}</p>`).join('')||'<p class="muted">No upcoming sessions.</p>'}${upcoming.length?nav('Open sessions','Schedule'):nav('Find a match','Match')}</section>
    ${state.matches.length?`<section><h2>Recommended partners</h2>${state.matches.slice(0,3).map(m=>`<p>${E(name(m.trainer))} → ${E(name(m.learner))} · ${E(m.skill)}</p>`).join('')}${nav('Explore partners','Explore')}</section>`:''}
    </div><aside class="stack" aria-label="Learning insights">
    <section><h2>Learning progress</h2><div class="progress-top"><div><div class="number">${percent}%</div><p>Roadmap milestones</p>${nav('Learning plan →','Roadmaps')}</div><div class="ring" style="--value:${percent}"><span>${done}/${milestones.length}</span></div></div>
    ${activity.some(d=>d.count)?`<div class="activity" aria-label="Completed sessions in the last five days">${activity.map(d=>`<div style="height:${25+75*d.count/max}%">${E(d.label)} · ${d.count}</div>`).join('')}</div>`:'<small>Completed sessions will appear here.</small>'}</section>
    <section class="rankings"><h2>Leaderboard</h2><button data-period="weekly" aria-pressed="${weekly}">Weekly</button><button data-period="monthly" aria-pressed="${!weekly}">Monthly</button>${rankings.map(([id,count],i)=>`<div class="rank"><strong>#${i+1}</strong><span class="avatar">${E(name(id).slice(0,1))}</span><div><b>${E(name(id))}</b><br><small>${count} completed teaching session${count===1?'':'s'}</small></div></div>`).join('')||'<p>No completed teaching sessions in this period.</p>'}</section>
    </aside></div>`;
}

