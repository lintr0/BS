// Storm Royale – Solo-Showdown-Server (autoritativ, 30 Ticks/s, 10 Spieler pro Match, Bots füllen auf)
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const W = 2400, H = 2400, N = 10, PORT = process.env.PORT || 3000;
const PL = [10, 8, 6, 4, 2, 0, -2, -4, -6, -8]; // Trophäen nach Platz 1–10 (angelehnt, frei einstellbar)

// Eigene Brawler. atk/sup: n Schüsse, sp Fächerwinkel, ring = 360°, dmg, v Tempo, l Lebensdauer (Ticks),
// rl Ticks pro Munition, pi durchschlägt, arc fliegt über Wände & explodiert (ex = Radius)
const BR = [
  { n: 'Pelle',  d: 'Schrotflinte: tödlich auf kurze Distanz',   hp: 160, spd: 4.4, hue: 15,  atk: { n: 5, sp: .5, dmg: 14, v: 14, l: 22, rl: 55 }, sup: { n: 11, sp: 1.3, dmg: 20, v: 14, l: 26 } },
  { n: 'Falk',   d: 'Scharfschütze: ein Schuss, hoher Schaden',  hp: 90,  spd: 4.2, hue: 200, atk: { n: 1, sp: 0, dmg: 70, v: 24, l: 42, rl: 85 },  sup: { n: 1, sp: 0, dmg: 160, v: 28, l: 50, pi: 1 } },
  { n: 'Bummer', d: 'Werfer: Geschosse fliegen über Wände',      hp: 120, spd: 4.2, hue: 120, atk: { n: 1, sp: 0, dmg: 60, v: 12, l: 36, rl: 70, arc: 1, ex: 85 }, sup: { n: 3, sp: .5, dmg: 80, v: 12, l: 40, arc: 1, ex: 120 } },
  { n: 'Brocken', d: 'Tank: viel Leben, kurze Reichweite',       hp: 320, spd: 3.9, hue: 30,  atk: { n: 3, sp: .3, dmg: 30, v: 14, l: 16, rl: 60 }, sup: { n: 12, ring: 1, dmg: 40, v: 13, l: 20 } },
  { n: 'Flitz',  d: 'Flink: schnell, Dauerfeuer',                hp: 100, spd: 5.4, hue: 285, atk: { n: 2, sp: .12, dmg: 20, v: 16, l: 28, rl: 36 }, sup: { n: 16, ring: 1, dmg: 26, v: 14, l: 26 } },
];
// Supabase (Service-Key nur hier auf dem Server!). Ohne Env-Variablen läuft ein Dev-Modus ohne Accounts.
const { createClient } = require('@supabase/supabase-js');
const sb = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null;
if (!sb) console.warn('⚠ Dev-Modus: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY fehlen, keine echten Accounts.');
const users = new Map(); // uid -> { name, tr: {brawlerId: trophies} }
async function auth(m) {
  if (!sb) { const id = 'dev-' + String(m.dev || 'x').slice(0, 20); if (!users.has(id)) users.set(id, { name: String(m.name || 'Dev').slice(0, 12), tr: {} }); return id; }
  const { data, error } = await sb.auth.getUser(String(m.jwt || ''));
  if (error || !data.user) return null;
  const id = data.user.id;
  if (!users.has(id)) {
    const [pr, rows] = await Promise.all([sb.from('profiles').select('username').eq('id', id).single(), sb.from('brawler_trophies').select('brawler_id,trophies').eq('user_id', id)]);
    users.set(id, { name: pr.data ? pr.data.username : 'Spieler', tr: Object.fromEntries((rows.data || []).map(r => [r.brawler_id, r.trophies])) });
  }
  return id;
}

const srv = http.createServer((q, r) => fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(d); }));
const wss = new WebSocketServer({ server: srv });

let ps = new Map(), bs = [], walls = [], boxes = [], bushes = [], cubes = [], fx = [], nid = 1;
let state = 'lobby', timer = 0, age = 0, msg = '', zone = { x: W / 2, y: H / 2, r: 1750 };
const R = (a, b) => a + Math.random() * (b - a);
const inR = (p, w) => p.x > w.x && p.x < w.x + w.w && p.y > w.y && p.y < w.y + w.h;
const mh = p => BR[p.bid].hp * (1 + .1 * p.cubes);

function mkMap() {
  walls = []; boxes = []; bushes = []; cubes = [];
  for (let i = 0; i < 28; i++) walls.push({ x: R(100, W - 300), y: R(100, H - 300), w: R(60, 190), h: R(60, 190) });
  for (let i = 0; i < 16; i++) bushes.push({ x: R(80, W - 300), y: R(80, H - 300), w: R(120, 260), h: R(120, 260) });
  for (let i = 0; i < 40; i++) boxes.push({ x: R(100, W - 150), y: R(100, H - 150), w: 46, h: 46, hp: 120 });
}
function spawn(p) {
  const a = Math.random() * 6.283, d = R(300, 1100);
  Object.assign(p, { x: W / 2 + Math.cos(a) * d, y: H / 2 + Math.sin(a) * d, cubes: 0, alive: true, cd: 0, kills: 0, ang: 0, ammo: 3, sc: 0, dt: 0 });
  p.hp = BR[p.bid].hp;
}
function mk(name, bid, bot, tok) {
  const p = { id: nid++, name, bid, bot, tok, in: {}, ws: null, inM: false }; spawn(p); ps.set(p.id, p); return p;
}
const humans = () => [...ps.values()].filter(p => !p.bot);
function start() {
  mkMap(); bs = []; fx = []; age = 0; zone = { x: W / 2, y: H / 2, r: 1750 };
  for (const [id, p] of ps) if (p.bot) ps.delete(id);
  for (const p of ps.values()) { spawn(p); p.inM = true; }
  let i = 1; while (ps.size < N) { const b = mk('Bot ' + i++, Math.floor(Math.random() * BR.length), true); b.inM = true; }
  for (const p of ps.values()) push(p);
  state = 'play'; msg = '';
  for (const p of humans()) send(p, { t: 'map', walls, bushes });
}
function push(p) {
  for (const w of walls.concat(boxes)) {
    const cx = Math.max(w.x, Math.min(p.x, w.x + w.w)), cy = Math.max(w.y, Math.min(p.y, w.y + w.h));
    const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
    if (d < 22) { if (!d) p.x += 22; else { p.x += dx / d * (22 - d); p.y += dy / d * (22 - d); } }
  }
}
function send(p, o) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(o)); }
function result(p, place) {
  if (!p.inM || p.bot) return;
  const t = users.get(p.tok).tr, d = PL[Math.min(9, place - 1)];
  t[p.bid] = Math.max(0, (t[p.bid] || 0) + d);
  if (sb) sb.from('brawler_trophies').upsert({ user_id: p.tok, brawler_id: p.bid, trophies: t[p.bid], updated_at: new Date().toISOString() })
    .then(({ error }) => error && console.error('Trophäen speichern:', error.message));
  send(p, { t: 'res', place, d, tr: t[p.bid], bid: p.bid });
}
function die(p, by) {
  if (!p.alive) return;
  p.alive = false; p.hp = 0; if (by && by !== p) by.kills++;
  const place = [...ps.values()].filter(q => q.alive).length + 1;
  for (let i = 0; i < p.cubes; i++) cubes.push({ x: p.x + R(-40, 40), y: p.y + R(-40, 40) });
  p.cubes = 0; result(p, place);
}
function hurt(p, d, by) {
  if (!p.alive) return; p.hp -= d; p.dt = 0;
  if (by && by !== p) by.sc = Math.min(100, by.sc + d * .35);
  if (p.hp <= 0) die(p, by);
}
function fire(p, a) {
  const m = 1 + .1 * p.cubes;
  for (let k = 0; k < a.n; k++) {
    const an = p.ang + (a.ring ? k * 6.2832 / a.n : a.n > 1 ? (k / (a.n - 1) - .5) * a.sp : 0);
    bs.push({ x: p.x, y: p.y, vx: Math.cos(an) * a.v, vy: Math.sin(an) * a.v, o: p.id, l: a.l, d: a.dmg * m, pi: a.pi, arc: a.arc, ex: a.ex, bid: p.bid, h: new Set() });
  }
}
function boom(b) {
  fx.push([Math.round(b.x), Math.round(b.y), b.ex]); const o = ps.get(b.o);
  for (const p of ps.values()) if (p.alive && p.id !== b.o && Math.hypot(p.x - b.x, p.y - b.y) < b.ex) hurt(p, b.d, o);
  for (const x of boxes) if (Math.hypot(x.x + 23 - b.x, x.y + 23 - b.y) < b.ex) x.hp -= b.d;
}
function think(p) {
  const A = BR[p.bid], range = A.atk.v * A.atk.l * .85, i = p.in = {};
  let t = null, bd = 1e9, c = null, cd = 1e9;
  for (const o of ps.values()) if (o !== p && o.alive) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bd) { bd = d; t = o; } }
  for (const q of cubes) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < cd) { cd = d; c = q; } }
  const out = Math.hypot(p.x - zone.x, p.y - zone.y) > zone.r - 200;
  let g = out || !t ? zone : t, away = false;
  if (!out && c && cd < 500) g = c;
  else if (!out && t) { if (bd < range * .45) away = true; else if (bd < range * .8) g = p; }
  if (t && !out) p.ang = Math.atan2(t.y - p.y, t.x - p.x) + R(-.12, .12);
  const dx = g.x - p.x, dy = g.y - p.y;
  if (Math.abs(dx) > 25) (dx > 0) !== away ? i.r = 1 : i.l = 1;
  if (Math.abs(dy) > 25) (dy > 0) !== away ? i.d = 1 : i.u = 1;
  if (t && !out && bd < range && Math.random() < .5) i.sh = 1;
  if (t && bd < range * .7 && p.sc >= 100) i.sp = 1;
}
function tick() {
  fx = [];
  if (state === 'lobby') {
    if (humans().length) { if (timer <= 0) timer = 240; if (--timer <= 0) start(); } else timer = 0;
  } else if (state === 'play') {
    age++; if (age > 300) zone.r = Math.max(140, zone.r - .5);
    const gas = .12 + age * .00002;
    for (const p of ps.values()) {
      if (!p.alive) continue;
      if (p.bot) think(p);
      const A = BR[p.bid], i = p.in;
      p.x += ((i.r ? 1 : 0) - (i.l ? 1 : 0)) * A.spd; p.y += ((i.d ? 1 : 0) - (i.u ? 1 : 0)) * A.spd;
      p.x = Math.max(20, Math.min(W - 20, p.x)); p.y = Math.max(20, Math.min(H - 20, p.y)); push(p);
      if (Math.hypot(p.x - zone.x, p.y - zone.y) > zone.r) hurt(p, gas, null);
      if (!p.alive) continue;
      if (++p.dt > 90) p.hp = Math.min(mh(p), p.hp + mh(p) * .0045);
      p.ammo = Math.min(3, p.ammo + 1 / A.atk.rl); if (p.cd > 0) p.cd--;
      if (i.sp && p.sc >= 100) { p.sc = 0; fire(p, A.sup); }
      else if (i.sh && p.cd <= 0 && p.ammo >= 1) { p.ammo--; p.cd = 8; fire(p, A.atk); }
    }
    bs = bs.filter(b => {
      b.x += b.vx; b.y += b.vy; b.l--;
      if (b.arc) { if (b.l <= 0) { boom(b); return false; } return true; }
      if (b.l <= 0 || walls.some(w => inR(b, w))) return false;
      for (const x of boxes) if (inR(b, x) && !b.h.has(x)) { b.h.add(x); x.hp -= b.d; if (!b.pi) return false; }
      for (const p of ps.values())
        if (p.alive && p.id !== b.o && !b.h.has(p.id) && Math.hypot(p.x - b.x, p.y - b.y) < 24) { b.h.add(p.id); hurt(p, b.d, ps.get(b.o)); if (!b.pi) return false; }
      return true;
    });
    boxes = boxes.filter(x => { if (x.hp > 0) return true; cubes.push({ x: x.x + 23, y: x.y + 23 }); return false; });
    cubes = cubes.filter(c => {
      for (const p of ps.values()) if (p.alive && Math.hypot(p.x - c.x, p.y - c.y) < 36) { p.cubes++; p.hp += BR[p.bid].hp * .1; return false; }
      return true;
    });
    const alive = [...ps.values()].filter(p => p.alive);
    if (alive.length <= 1) {
      state = 'over'; timer = 180;
      if (alive[0]) { result(alive[0], 1); msg = alive[0].name + ' gewinnt!'; } else msg = 'Unentschieden';
    }
  } else if (--timer <= 0) {
    for (const [id, p] of ps) if (p.bot) ps.delete(id);
    for (const p of ps.values()) { spawn(p); p.inM = false; }
    state = 'lobby'; timer = 0; msg = '';
  }
  // Snapshot pro Spieler (Büsche verstecken Gegner)
  const list = [...ps.values()], inBush = p => bushes.some(b => inR(p, b));
  for (const v of humans()) {
    const spectate = !v.alive;
    send(v, {
      t: 's', st: state, tm: Math.ceil(timer / 30), z: zone, m: msg, me: v.id, a: v.ammo, sc: Math.round(v.sc),
      p: list.filter(q => q === v || spectate || !q.alive || !inBush(q) || Math.hypot(q.x - v.x, q.y - v.y) < 230)
        .map(q => [q.id, q.name, Math.round(q.x), Math.round(q.y), Math.round(q.hp), Math.round(mh(q)), +q.ang.toFixed(2), q.bid, q.alive ? 1 : 0, q.cubes, q.kills]),
      b: bs.map(b => [Math.round(b.x), Math.round(b.y), b.bid, b.arc ? 1 : 0]),
      c: cubes.map(c => [Math.round(c.x), Math.round(c.y)]), bx: boxes.map(x => [x.x, x.y, x.hp]), fx });
  }
}
const prof = tok => ({ t: 'prof', name: users.get(tok).name, br: BR.map(b => ({ n: b.n, d: b.d, hp: b.hp, spd: b.spd, hue: b.hue })), tr: users.get(tok).tr });

wss.on('connection', ws => {
  let me = null, tok = '';
  ws.on('message', async raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'hello') {
      const id = await auth(m).catch(() => null);
      if (!id) return ws.send(JSON.stringify({ t: 'err', m: 'Login ungültig, bitte neu anmelden.' }));
      tok = id; ws.send(JSON.stringify(prof(tok)));
    } else if (m.t === 'join' && !me && tok) {
      if (humans().length >= 30) return;
      if (humans().some(p => p.tok === tok)) return ws.send(JSON.stringify({ t: 'err', m: 'Dieser Account ist schon im Spiel.' }));
      me = mk(users.get(tok).name, Math.max(0, Math.min(BR.length - 1, m.bid | 0)), false, tok); me.ws = ws;
      if (state !== 'lobby') me.alive = false; // wartet auf die nächste Runde
      send(me, { t: 'map', walls, bushes });
    } else if (m.t === 'in' && me) {
      me.in = { u: m.u, d: m.d, l: m.l, r: m.r, sh: m.sh, sp: m.sp };
      if (typeof m.ang === 'number') me.ang = m.ang;
    } else if (m.t === 'leave' && me) { if (me.alive && me.inM) die(me, null); ps.delete(me.id); me = null; ws.send(JSON.stringify(prof(tok))); }
  });
  ws.on('close', () => { if (me) { if (me.alive && me.inM) die(me, null); ps.delete(me.id); } });
});
setInterval(tick, 1000 / 30);
srv.listen(PORT, () => console.log('Storm Royale läuft auf http://localhost:' + PORT));
