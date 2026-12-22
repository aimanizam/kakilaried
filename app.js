'use strict';
const CFG = window.KAKI_CONFIG;
const DEMO = !CFG.url && !CFG.key;
const DAILY_CAP = 60;
const TYPES = ['Walk', 'Run', 'Gym', 'Cycle', 'Swim', 'Badminton', 'Other'];
const COLORS = { Tortoise: '#22c55e', Rabbit: '#f97316', Flamingo: '#ec4899', Dolphin: '#06b6d4' };
const TEAMS = Object.keys(COLORS);

// Pixel sprites from the original KakiLariED page.
const SPRITES = {
  Tortoise: `<rect x="4" y="5" width="7" height="5" fill="#16a34a"/><rect x="5" y="4" width="5" height="1" fill="#4ade80"/><rect x="6" y="6" width="3" height="2" fill="#86efac"/><rect x="3" y="9" width="9" height="1" fill="#14532d"/><rect x="11" y="7" width="3" height="2" fill="#4ade80"/><rect x="13" y="7" width="1" height="1" fill="#0f172a"/><rect x="2" y="8" width="1" height="1" fill="#4ade80"/><rect x="4" y="10" width="2" height="2" fill="#22c55e"/><rect x="9" y="10" width="2" height="2" fill="#22c55e"/>`,
  Rabbit: `<rect x="4" y="2" width="2" height="4" fill="#fb923c"/><rect x="8" y="2" width="2" height="4" fill="#fb923c"/><rect x="5" y="3" width="1" height="2" fill="#fed7aa"/><rect x="9" y="3" width="1" height="2" fill="#fed7aa"/><rect x="4" y="6" width="6" height="4" fill="#f97316"/><rect x="5" y="7" width="1" height="1" fill="#0f172a"/><rect x="8" y="7" width="1" height="1" fill="#0f172a"/><rect x="6" y="8" width="2" height="1" fill="#fed7aa"/><rect x="4" y="10" width="6" height="2" fill="#ea580c"/><rect x="10" y="10" width="2" height="2" fill="#fff7ed"/><rect x="4" y="12" width="2" height="2" fill="#fb923c"/><rect x="8" y="12" width="2" height="2" fill="#fb923c"/>`,
  Flamingo: `<rect x="9" y="2" width="3" height="2" fill="#f472b6"/><rect x="12" y="3" width="1" height="1" fill="#f8fafc"/><rect x="13" y="3" width="1" height="2" fill="#0f172a"/><rect x="10" y="2" width="1" height="1" fill="#0f172a"/><rect x="9" y="4" width="2" height="3" fill="#ec4899"/><rect x="8" y="6" width="2" height="2" fill="#ec4899"/><rect x="4" y="7" width="6" height="3" fill="#f472b6"/><rect x="5" y="8" width="4" height="2" fill="#ec4899"/><rect x="3" y="8" width="1" height="2" fill="#db2777"/><rect x="7" y="10" width="1" height="4" fill="#fb7185"/><rect x="6" y="11" width="1" height="1" fill="#fb7185"/><rect x="5" y="12" width="2" height="1" fill="#fb7185"/><rect x="6" y="14" width="3" height="1" fill="#fb7185"/>`,
  Dolphin: `<rect x="5" y="5" width="7" height="4" fill="#06b6d4"/><rect x="7" y="3" width="2" height="2" fill="#22d3ee"/><rect x="12" y="7" width="2" height="2" fill="#22d3ee"/><rect x="10" y="6" width="1" height="1" fill="#0f172a"/><rect x="5" y="8" width="6" height="2" fill="#a5f3fc"/><rect x="3" y="6" width="2" height="3" fill="#0891b2"/><rect x="1" y="5" width="2" height="2" fill="#22d3ee"/><rect x="2" y="9" width="2" height="2" fill="#22d3ee"/><rect x="7" y="10" width="2" height="2" fill="#0891b2"/>`,
};
const sprite = (team, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" role="img" aria-label="${team}">${SPRITES[team]}</svg>`;

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const sum = list => list.reduce((a, b) => a + b, 0);

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3500);
}

/* ---------- Dates: plain YYYY-MM-DD strings, "today" in Malaysia time ---------- */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const mondayOf = day => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
const nice = day => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function monthRange(day) {
  const from = day.slice(0, 8) + '01';
  const to = addDays(addDays(from, 31).slice(0, 8) + '01', -1); // day before the next 1st
  return { label: new Date(from).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }), from, to };
}

function periodRange(id) {
  const week = mondayOf(today());
  if (id === 'week') return { label: 'This week', from: week, to: addDays(week, 6) };
  if (id === 'last') return { label: 'Last week', from: addDays(week, -7), to: addDays(week, -1) };
  if (id === 'month') return monthRange(today());
  if (id === 'lastmonth') return monthRange(addDays(monthRange(today()).from, -1));
  return { label: 'All time', from: '2000-01-01', to: '2999-12-31' };
}

/* ---------- Scoring: 1 point per active minute, at most 60 a day ---------- */
let data = { players: [], activities: [] };
let me = null;

function stats(playerId, range) {
  const list = data.activities.filter(a => a.player_id === playerId && a.day >= range.from && a.day <= range.to);
  const perDay = {};
  for (const a of list) perDay[a.day] = (perDay[a.day] || 0) + a.minutes;
  return {
    points: sum(Object.values(perDay).map(m => Math.min(m, DAILY_CAP))),
    minutes: sum(list.map(a => a.minutes)),
    km: sum(list.map(a => Number(a.km) || 0)),
    days: Object.keys(perDay).length,
    list, perDay,
  };
}

const ranking = range => data.players
  .map(p => ({ ...p, ...stats(p.id, range) }))
  .sort((a, b) => b.points - a.points || b.days - a.days || a.name.localeCompare(b.name));

function teamRanking(rows) {
  return TEAMS.map(team => {
    const members = rows.filter(r => r.team === team);
    return { team, size: members.length, avg: members.length ? sum(members.map(m => m.points)) / members.length : 0 };
  }).sort((a, b) => b.avg - a.avg);
}

function awards(id) {
  const range = periodRange(id);
  const before = { from: addDays(range.from, -7), to: addDays(range.to, -7) };
  const rows = ranking(range);
  const improved = rows.map(r => ({ name: r.name, up: r.points - stats(r.id, before).points })).sort((a, b) => b.up - a.up)[0];
  const steady = [...rows].sort((a, b) => b.days - a.days || b.points - a.points)[0];
  return {
    improved: improved && improved.up > 0 ? improved : null,
    steady: steady && steady.days > 0 ? steady : null,
    goal: rows.filter(r => r.minutes >= r.weekly_goal),
  };
}

function badges(id) {
  const all = stats(id, periodRange('all'));
  const weeks = {};
  for (const a of all.list) (weeks[mondayOf(a.day)] ||= []).push(a);
  const weekly = Object.values(weeks);
  const goal = data.players.find(p => p.id === id).weekly_goal;
  return [
    ['First Step', 'Log one activity', all.list.length > 0],
    ['Goal Getter', 'Hit your weekly goal', weekly.some(w => sum(w.map(a => a.minutes)) >= goal)],
    ['Steady Five', '5 active days in a week', weekly.some(w => new Set(w.map(a => a.day)).size >= 5)],
    ['All-Rounder', 'Try 3 kinds of activity', new Set(all.list.map(a => a.type)).size >= 3],
    ['Four Weeks', 'Active in 4 different weeks', weekly.length >= 4],
    ['1,000 Club', 'Earn 1,000 points', all.points >= 1000],
  ];
}

/* ---------- Where the data lives ---------- */
const demoStore = {
  key: 'kakilaried-demo-v2',
  save() { localStorage.setItem(this.key, JSON.stringify(data)); },
  async start() {
    try { data = JSON.parse(localStorage.getItem(this.key)) || this.sample(); } catch { data = this.sample(); }
    return 'you';
  },
  sample() {
    const names = ['You (demo)', 'Player Amber', 'Player Blue', 'Player Coral', 'Player Dune', 'Player Ember', 'Player Fern', 'Player Gold'];
    const players = names.map((name, i) => ({ id: i ? `p${i}` : 'you', name, team: TEAMS[i % 4], weekly_goal: 90 + (i % 3) * 30 }));
    const activities = [];
    players.forEach((p, i) => {
      for (let d = 1; d <= 27; d++) {
        const dice = (i * 31 + d * 17 + i * d * 7) % 10;
        if (dice >= 3 + (i % 4)) continue;
        const type = TYPES[(i + d) % 4];
        const minutes = 15 + ((i * 13 + d * 11) % 8) * 5;
        const km = type === 'Walk' ? minutes / 12 : type === 'Run' ? minutes / 7 : null;
        activities.push({ id: activities.length + 1, player_id: p.id, day: addDays(today(), -d), type, minutes, km: km && Number(km.toFixed(1)), note: '' });
      }
    });
    return { players, activities };
  },
  async load() {},
  async add(a) { data.activities.push({ ...a, id: Date.now(), player_id: me.id }); this.save(); },
  async remove(id) { data.activities = data.activities.filter(a => String(a.id) !== id); this.save(); },
  async setGoal(goal) { me.weekly_goal = goal; this.save(); },
};

const liveStore = {
  async start() {
    if (/^sb_secret_/.test(CFG.key)) throw new Error('config.js contains a SECRET key. Remove it, delete that key in Supabase, and use the publishable key.');
    if (!CFG.url || !CFG.key) throw new Error('config.js needs both the url and the key.');
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    this.db = createClient(CFG.url, CFG.key);
    const { data: s } = await this.db.auth.getSession();
    return s.session?.user.id || null;
  },
  async ok(request) {
    const { data: result, error } = await request;
    if (error) throw error;
    return result;
  },
  async all(table) {
    const rows = [];
    for (;;) { // the server sends at most 1,000 rows at a time
      const page = await this.ok(this.db.from(table).select('*').order('id').range(rows.length, rows.length + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  },
  async load() {
    const [players, activities] = await Promise.all([this.all('players'), this.all('activities')]);
    data = { players, activities };
  },
  async signUp(email, password) {
    const r = await this.ok(this.db.auth.signUp({ email, password }));
    if (!r.session) throw new Error('Account not signed in. The organiser needs to turn off email confirmation in Supabase.');
    return r.user.id;
  },
  async signIn(email, password) { return (await this.ok(this.db.auth.signInWithPassword({ email, password }))).user.id; },
  signOut() { return this.ok(this.db.auth.signOut()); },
  join(name, code, goal) { return this.ok(this.db.rpc('join_challenge', { p_name: name, p_code: code, p_goal: goal })); },
  add(a) { return this.ok(this.db.from('activities').insert(a)); },
  remove(id) { return this.ok(this.db.from('activities').delete().eq('id', id)); },
  setGoal(goal) { return this.ok(this.db.from('players').update({ weekly_goal: goal }).eq('id', me.id)); },
};
const store = DEMO ? demoStore : liveStore;

/* ---------- Screens ---------- */
const ui = { userId: null, tab: 'board', period: 'week', auth: 'register' };

function explain(e) {
  if (/fetch/i.test(e.message)) return 'Cannot reach the database. Check your internet and try again.';
  if (e.code === '23505') return 'That name is already taken. Try another.';
  if (e.code === '42501') return 'Not allowed. You can only log days from the past week.';
  return e.message || 'Something went wrong.';
}

function onSubmit(selector, handler) {
  const form = $(selector);
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'), err = form.querySelector('.error');
    btn.disabled = true;
    err.textContent = '';
    try { await handler(Object.fromEntries(new FormData(form))); }
    catch (x) { err.textContent = explain(x); }
    finally { btn.disabled = false; }
  });
}

const joinFields = `
  <label>Name on the leaderboard<input name="name" required minlength="2" maxlength="24" autocomplete="nickname"></label>
  <div class="grid2">
    <label>Join code<input name="code" required autocomplete="off"></label>
    <label>Weekly goal (minutes)<input name="goal" type="number" required min="10" max="1000" value="150"></label>
  </div>`;
const joinNote = '<p class="muted">You get a random team. Coworkers in the challenge can see your name, team, goal and logged activities.</p>';

function renderAuth() {
  const reg = ui.auth === 'register';
  $('#app').innerHTML = `
    <nav class="tabs">
      <button class="tab" data-auth="register" aria-pressed="${reg}">Join</button>
      <button class="tab" data-auth="login" aria-pressed="${!reg}">Sign in</button>
    </nav>
    <form id="auth" class="card">
      ${reg ? joinFields : ''}
      <label>Email<input name="email" type="email" required autocomplete="email"></label>
      <label>Password (8 or more characters)<input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new' : 'current'}-password"></label>
      ${reg ? joinNote + '<p class="muted">Your email is only for signing in. Players cannot see it.</p>' : ''}
      <p class="error" role="alert"></p>
      <button class="btn go wide" type="submit">${reg ? 'Join the challenge' : 'Sign in'}</button>
      ${reg ? '' : '<p class="muted">Forgot your password? Ask the organiser to reset it.</p>'}
    </form>`;
  onSubmit('#auth', async f => {
    if (!reg) {
      ui.userId = await store.signIn(f.email, f.password);
      return refresh();
    }
    ui.userId = await store.signUp(f.email, f.password);
    try { await store.join(f.name, f.code, Number(f.goal)); }
    catch (x) { renderJoin(explain(x)); return; }
    await refresh();
    toast(`Welcome to Team ${me.team}!`);
  });
}

function renderJoin(message = '') {
  $('#app').innerHTML = `
    <form id="join" class="card">
      <h2>One last step</h2>
      ${joinFields}${joinNote}
      <p class="error" role="alert">${esc(message)}</p>
      <button class="btn go wide" type="submit">Join the challenge</button>
      <p><button class="btn small" type="button" data-act="signout">Sign out</button></p>
    </form>`;
  onSubmit('#join', async f => {
    await store.join(f.name, f.code, Number(f.goal));
    await refresh();
    toast(`Welcome to Team ${me.team}!`);
  });
}

function boardHtml() {
  const range = periodRange(ui.period);
  const rows = ranking(range), teams = teamRanking(rows), top = Math.max(1, teams[0].avg);
  const prev = periodRange('lastmonth');
  const hasPrev = data.activities.some(a => a.day >= prev.from && a.day <= prev.to);
  const chips = ['week', 'last', 'month', ...(hasPrev ? ['lastmonth'] : []), 'all'].map(id => {
    const r = periodRange(id), dates = id === 'all' ? 'Everything' : `${nice(r.from)} to ${nice(r.to)}`;
    return `<button class="chip" data-period="${id}" aria-pressed="${ui.period === id}">${r.label}<small>${dates}</small></button>`;
  }).join('');
  const aw = ui.period === 'week' || ui.period === 'last' ? awards(ui.period) : null;
  const km = sum(data.activities.map(a => Number(a.km) || 0));
  return `
    <div class="chips">${chips}</div>
    <section class="card">
      <h2>Team battle</h2>
      ${teams.map(t => `<div class="team">${sprite(t.team, 40)}<strong>${t.team}</strong><span>${t.avg.toFixed(0)} avg pts</span>
        <div class="bar"><i style="width:${t.avg / top * 100}%;background:${COLORS[t.team]}"></i></div></div>`).join('')}
      <p class="muted">Team score = average points per member. 1 active minute = 1 point, up to ${DAILY_CAP} a day.</p>
    </section>
    ${aw ? `<section class="card"><h2>Weekly awards</h2><div class="awards">
      <div><b>Most improved</b>${aw.improved ? `${esc(aw.improved.name)} (+${aw.improved.up})` : 'Up for grabs'}</div>
      <div><b>Most active days</b>${aw.steady ? `${esc(aw.steady.name)} (${aw.steady.days})` : 'Up for grabs'}</div>
      <div><b>Hit their own goal</b>${aw.goal.length ? esc(aw.goal.map(g => g.name).join(', ')) : 'Nobody yet'}</div>
    </div></section>` : ''}
    <section class="card">
      <h2>Players</h2>
      <table><thead><tr><th>#</th><th>Player</th><th class="num">Points</th><th class="num">Days</th><th class="num wide-only">Minutes</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.id === me.id ? 'me' : ''}"><td>${i + 1}</td><td><span class="name">${sprite(r.team)}${esc(r.name)}</span></td>
        <td class="num">${r.points}</td><td class="num">${r.days}</td><td class="num wide-only">${r.minutes}</td></tr>`).join('')}</tbody></table>
    </section>
    <section class="card">
      <h2>All of us together</h2>
      <p>${km.toFixed(1)} km of ${CFG.groupGoalKm.toLocaleString()} km</p>
      <div class="bar"><i style="width:${Math.min(100, km / CFG.groupGoalKm * 100)}%;background:var(--gold)"></i></div>
    </section>
    <section class="card">
      <div class="row"><h2>Group chat summary</h2><button class="btn small" data-act="summary">Copy last week</button></div>
      <textarea id="summary" readonly hidden aria-label="Weekly summary"></textarea>
    </section>`;
}

function logHtml() {
  const mine = data.activities.filter(a => a.player_id === me.id).sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id).slice(0, 20);
  return `
    <form id="log" class="card">
      <h2>What did you do?</h2>
      <div class="grid2">
        <label>Activity<select name="type">${TYPES.map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>Minutes<input name="minutes" type="number" required min="1" max="600" inputmode="numeric"></label>
        <label>Day<input name="day" type="date" required value="${today()}" min="${addDays(today(), -7)}" max="${today()}"></label>
        <label>Distance in km (optional)<input name="km" type="number" min="0" max="200" step="0.1" inputmode="decimal"></label>
      </div>
      <label>Note for everyone (optional)<input name="note" maxlength="80"></label>
      <p class="error" role="alert"></p>
      <button class="btn go wide" type="submit">Save activity</button>
    </form>
    <section class="card"><h2>My recent activities</h2>
      ${mine.length ? `<ul class="log">${mine.map(a => `<li><span>${nice(a.day)}: ${esc(a.type)}, ${a.minutes} min${Number(a.km) ? `, ${Number(a.km)} km` : ''}${a.note ? `<br><span class="muted">${esc(a.note)}</span>` : ''}</span>
        <button class="btn small" data-remove="${a.id}">Delete</button></li>`).join('')}</ul>` : '<p>Nothing yet. A 10-minute walk counts!</p>'}
    </section>`;
}

function meHtml() {
  const week = stats(me.id, periodRange('week')), pct = Math.min(100, week.minutes / me.weekly_goal * 100);
  return `
    <section class="card">
      <div class="name">${sprite(me.team, 48)}<strong>${esc(me.name)}</strong></div>
      <p>Team ${me.team}. This week: ${week.minutes} of ${me.weekly_goal} minutes.</p>
      <div class="bar"><i style="width:${pct}%;background:${COLORS[me.team]}"></i></div>
    </section>
    <section class="card"><h2>Badges</h2><div class="badges">
      ${badges(me.id).map(([n, how, got]) => `<div class="${got ? 'got' : 'no'}">${got ? '★' : '☆'} ${n}<br><span class="muted">${how}</span></div>`).join('')}
    </div></section>
    <form id="goal" class="card">
      <h2>My weekly goal</h2>
      <label>Minutes per week<input name="goal" type="number" required min="10" max="1000" value="${me.weekly_goal}"></label>
      <p class="error" role="alert"></p>
      <button class="btn" type="submit">Save goal</button>
    </form>
    ${DEMO ? '' : '<button class="btn" data-act="signout">Sign out</button>'}`;
}

function render() {
  const body = { board: boardHtml, log: logHtml, me: meHtml }[ui.tab]();
  $('#app').innerHTML = `<nav class="tabs">${[['board', 'Board'], ['log', '+ Log'], ['me', 'Me']]
    .map(([id, label]) => `<button class="tab" data-tab="${id}" aria-pressed="${ui.tab === id}">${label}</button>`).join('')}</nav>${body}`;
  onSubmit('#log', async f => {
    await store.add({ type: f.type, minutes: Number(f.minutes), day: f.day, km: f.km ? Number(f.km) : null, note: f.note.trim() });
    await refresh();
    toast('Saved. Nice work!');
  });
  onSubmit('#goal', async f => { await store.setGoal(Number(f.goal)); await refresh(); toast('Goal saved.'); });
}

function summaryText() {
  const range = periodRange('last'), rows = ranking(range), aw = awards('last');
  const lines = [`KakiLariED: ${nice(range.from)} to ${nice(range.to)}`, ''];
  teamRanking(rows).forEach((t, i) => lines.push(`${i + 1}. ${t.team}: ${t.avg.toFixed(0)} avg pts`));
  lines.push('');
  if (aw.improved) lines.push(`Most improved: ${aw.improved.name}`);
  if (aw.steady) lines.push(`Most active days: ${aw.steady.name} (${aw.steady.days})`);
  lines.push(`Hit their own goal: ${aw.goal.length} of ${rows.length}`);
  if (/^http/.test(location.protocol)) lines.push('', `Log yours: ${location.origin}${location.pathname}`);
  return lines.join('\n');
}

async function refresh() {
  if (!ui.userId) { renderAuth(); return; }
  await store.load();
  me = data.players.find(p => p.id === ui.userId);
  if (me) render(); else renderJoin();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  try {
    if (d.auth) { ui.auth = d.auth; renderAuth(); }
    else if (d.tab) { ui.tab = d.tab; await refresh(); }
    else if (d.period) { ui.period = d.period; render(); }
    else if (d.remove && confirm('Delete this activity?')) { await store.remove(d.remove); await refresh(); }
    else if (d.act === 'signout') { await store.signOut(); ui.userId = me = null; ui.auth = 'login'; renderAuth(); }
    else if (d.act === 'summary') {
      const box = $('#summary');
      box.value = summaryText();
      box.hidden = false;
      box.select();
      try { await navigator.clipboard.writeText(box.value); toast('Copied. Paste it in your group chat.'); }
      catch { toast('Press Ctrl+C to copy the selected text.'); }
    }
    else if (b.id === 'demo-reset') { localStorage.removeItem(demoStore.key); location.reload(); }
  } catch (x) { toast(explain(x)); }
});

(async () => {
  $('#sprites').innerHTML = TEAMS.map(t => sprite(t, 40)).join('');
  $('#demo-banner').hidden = !DEMO;
  try { ui.userId = await store.start(); await refresh(); }
  catch (x) { $('#app').innerHTML = `<p class="card">${esc(explain(x))}</p>`; }
})();
