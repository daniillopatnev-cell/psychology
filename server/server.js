'use strict';
/*
 * Mindly — сервер: раздаёт сайт и хранит аккаунты.
 * node:http + встроенный SQLite (Node 22.5+). Единственная внешняя зависимость — @anthropic-ai/sdk,
 * и она нужна только коту-ассистенту с ИИ: без неё сервер работает как обычно.
 *
 *   PORT=8080 node server/server.js
 *
 * Переменные окружения:
 *   PORT             порт (8080)
 *   HOST             адрес (0.0.0.0)
 *   DB_PATH          файл базы (server/data/psy.db)
 *   COOKIE_SECURE    1 — ставить cookie с флагом Secure (нужно за HTTPS)
 *   ALLOWED_ORIGINS  список через запятую, если сайт и API на разных доменах;
 *                    вместе с COOKIE_SECURE=1 cookie ставится с SameSite=None,
 *                    чтобы браузер отправлял её с сайта на другом домене
 *   TRUST_PROXY      1 — брать IP клиента из X-Forwarded-For (за nginx и т. п.)
 *
 * Кот-ассистент с ИИ (необязательно; без него кот отвечает по базе сайта прямо в браузере):
 *   ANTHROPIC_API_KEY  ключ Claude API (или ANTHROPIC_AUTH_TOKEN / профиль `ant auth login` с CAT_AI=1)
 *   CAT_AI           0 — выключить ИИ даже при наличии ключа; 1 — включить без переменной с ключом
 *   CAT_MODEL        модель (claude-opus-5-5)
 *   CAT_DAILY_LIMIT  сколько ответов ИИ в сутки на весь сервер (500)
 *   CAT_USER_LIMIT   сколько ответов в час на одного пользователя (30)
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'psy.db');
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
// Сайт на другом домене (например, GitHub Pages): cookie должна уходить в межсайтовых запросах.
// От CSRF защищают проверка Origin и обязательный JSON (он требует CORS preflight).
const SAME_SITE = COOKIE_SECURE && ALLOWED_ORIGINS.length ? 'None' : 'Lax';

const COOKIE = 'psy_sid';
const SESSION_DAYS = 30;
const MAX_BODY = 64 * 1024;
const LANGS = ['ru', 'uk', 'en'];
const THEMES = ['light', 'dark'];
const BM_TYPES = { t: 'topics', a: 'authors', g: 'glossary' };
const CAT_MODEL = process.env.CAT_MODEL || 'claude-opus-5-5';
const CAT_DAILY_LIMIT = Number(process.env.CAT_DAILY_LIMIT) || 500;
const CAT_USER_LIMIT = Number(process.env.CAT_USER_LIMIT) || 30;

/* ---------- справочник: какие id вообще существуют ---------- */
function loadCore() {
  const code = fs.readFileSync(path.join(ROOT, 'data', 'core.js'), 'utf8');
  const sandbox = {};
  sandbox.window = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'core.js' });
  const core = sandbox.PSY.core;
  const ids = (arr) => new Set(arr.map((x) => x.id));
  return {
    topics: ids(core.topics),
    authors: ids(core.authors),
    glossary: ids(core.glossary),
    tests: new Map(Object.keys(core.tests).map((k) => [k, core.tests[k].length]))
  };
}
const CORE = loadCore();
const known = {
  t: (id) => CORE.topics.has(id),
  a: (id) => CORE.authors.has(id),
  g: (id) => CORE.glossary.has(id)
};

/* ---------- база ---------- */
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 3000;

  CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY,
    email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name        TEXT NOT NULL,
    pass_hash   TEXT NOT NULL,
    lang        TEXT,
    theme       TEXT,
    last_topic  TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
  CREATE TABLE IF NOT EXISTS reads (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic_id    TEXT NOT NULL,
    at          INTEGER NOT NULL,
    PRIMARY KEY (user_id, topic_id)
  );
  CREATE TABLE IF NOT EXISTS bookmarks (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN ('t','a','g')),
    item_id     TEXT NOT NULL,
    at          INTEGER NOT NULL,
    PRIMARY KEY (user_id, type, item_id)
  );
  CREATE TABLE IF NOT EXISTS best_scores (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section     TEXT NOT NULL,
    score       INTEGER NOT NULL,
    PRIMARY KEY (user_id, section)
  );
  CREATE TABLE IF NOT EXISTS test_results (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section     TEXT NOT NULL,
    score       INTEGER NOT NULL,
    total       INTEGER NOT NULL,
    taken_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS results_user ON test_results(user_id, id);
  CREATE TABLE IF NOT EXISTS notes (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note_id     TEXT NOT NULL,
    topic       TEXT NOT NULL DEFAULT '',
    title       TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL DEFAULT '',
    updated     INTEGER NOT NULL,
    PRIMARY KEY (user_id, note_id)
  );
`);

const q = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (email, name, pass_hash, lang, theme) VALUES (?, ?, ?, ?, ?)'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  setPass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),

  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
  session: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
  touchSession: db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),

  reads: db.prepare('SELECT topic_id FROM reads WHERE user_id = ? ORDER BY at, rowid'),
  addRead: db.prepare('INSERT OR IGNORE INTO reads (user_id, topic_id, at) VALUES (?, ?, ?)'),
  delRead: db.prepare('DELETE FROM reads WHERE user_id = ? AND topic_id = ?'),

  bookmarks: db.prepare('SELECT type, item_id FROM bookmarks WHERE user_id = ? ORDER BY at DESC, rowid DESC'),
  addBm: db.prepare('INSERT OR IGNORE INTO bookmarks (user_id, type, item_id, at) VALUES (?, ?, ?, ?)'),
  delBm: db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND type = ? AND item_id = ?'),

  best: db.prepare('SELECT section, score FROM best_scores WHERE user_id = ?'),
  upBest: db.prepare(`INSERT INTO best_scores (user_id, section, score) VALUES (?, ?, ?)
                      ON CONFLICT (user_id, section) DO UPDATE SET score = MAX(score, excluded.score)`),
  addResult: db.prepare('INSERT INTO test_results (user_id, section, score, total) VALUES (?, ?, ?, ?)'),
  results: db.prepare('SELECT section, score, total, taken_at FROM test_results WHERE user_id = ? ORDER BY id DESC LIMIT 20'),

  notes: db.prepare('SELECT note_id AS id, topic, title, body AS text, updated FROM notes WHERE user_id = ? ORDER BY updated DESC'),
  noteCount: db.prepare('SELECT COUNT(*) AS n FROM notes WHERE user_id = ?'),
  noteUpdated: db.prepare('SELECT updated FROM notes WHERE user_id = ? AND note_id = ?'),
  putNote: db.prepare(`INSERT INTO notes (user_id, note_id, topic, title, body, updated) VALUES (?, ?, ?, ?, ?, ?)
                       ON CONFLICT (user_id, note_id) DO UPDATE SET topic = excluded.topic, title = excluded.title, body = excluded.body, updated = excluded.updated`),
  delNote: db.prepare('DELETE FROM notes WHERE user_id = ? AND note_id = ?')
};

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/* ---------- пароли ---------- */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
function scrypt(password, salt, opts) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, opts.keylen, { N: opts.N, r: opts.r, p: opts.p, maxmem: 64 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key));
  });
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}
async function verifyPassword(password, stored) {
  const [alg, N, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p, keylen: expected.length });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}
// чтобы время ответа не выдавало, существует ли почта
let DUMMY_HASH = null;
hashPassword(crypto.randomBytes(12).toString('hex')).then((h) => { DUMMY_HASH = h; });

/* ---------- сессии ---------- */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DAY = 24 * 3600 * 1000;

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  q.insertSession.run(sha(token), userId, now, now + SESSION_DAYS * DAY);
  setCookie(res, token, SESSION_DAYS * 24 * 3600);
  return token;
}
function setCookie(res, value, maxAge) {
  const parts = [COOKIE + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=' + SAME_SITE, 'Max-Age=' + maxAge];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function readCookie(req) {
  const h = req.headers.cookie || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}
function currentSession(req) {
  const token = readCookie(req);
  if (!token || token.length > 100) return null;
  const s = q.session.get(sha(token));
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at < now) { q.deleteSession.run(s.token_hash); return null; }
  // продлеваем, если прошло больше суток с прошлого продления
  if (s.expires_at - now < (SESSION_DAYS - 1) * DAY) q.touchSession.run(now + SESSION_DAYS * DAY, s.token_hash);
  const user = q.userById.get(s.user_id);
  return user ? { token, hash: s.token_hash, user } : null;
}
setInterval(() => q.purgeSessions.run(Date.now()), 6 * 3600 * 1000).unref();

/* ---------- ограничение частоты попыток входа ---------- */
const attempts = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  attempts.set(key, list);
  return list.length > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of attempts) if (!list.some((t) => now - t < 15 * 60 * 1000)) attempts.delete(k);
}, 10 * 60 * 1000).unref();

/* ---------- данные пользователя ---------- */
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, lang: u.lang, theme: u.theme, created_at: u.created_at };
}
function stateOf(userId) {
  const bookmarks = { t: [], a: [], g: [] };
  for (const r of q.bookmarks.all(userId)) bookmarks[r.type].push(r.item_id);
  const tests = {};
  for (const r of q.best.all(userId)) tests[r.section] = r.score;
  const u = q.userById.get(userId);
  return { read: q.reads.all(userId).map((r) => r.topic_id), bookmarks, tests, last: u.last_topic || null };
}

/* ---------- проверка входных данных ---------- */
class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; }
}
const bad = (code) => new HttpError(400, code);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function cleanEmail(v) {
  const e = typeof v === 'string' ? v.trim() : '';
  if (e.length > 254 || !EMAIL_RE.test(e)) throw bad('invalid_email');
  return e;
}
function cleanName(v) {
  const n = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!n || [...n].length > 60 || /[\u0000-\u001f<>]/.test(n)) throw bad('invalid_name');
  return n;
}
function cleanPassword(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw bad('weak_password');
  return v;
}
const optLang = (v) => (LANGS.includes(v) ? v : null);
const optTheme = (v) => (THEMES.includes(v) ? v : null);

/* ---------- HTTP ---------- */
function send(res, status, data) {
  const body = data === undefined ? '' : JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0, over = false;
    const chunks = [];
    req.on('data', (c) => {
      if (over) return; // остаток тела просто отбрасываем
      size += c.length;
      if (size > MAX_BODY) {
        over = true; chunks.length = 0;
        reject(new HttpError(413, 'too_large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (over) return;
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch (e) { reject(bad('bad_json')); }
    });
    req.on('error', reject);
  });
}
function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || '?';
}
function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // не браузер или тот же источник без Origin
  const host = req.headers.host;
  try {
    if (new URL(origin).host === host) return true;
  } catch (e) { return false; }
  return ALLOWED_ORIGINS.includes(origin);
}

/* ---------- маршруты API ---------- */
const routes = [];
const route = (method, pattern, auth, fn) => routes.push({ method, pattern, auth, fn });

route('GET', /^\/api\/health$/, false, () => ({ ok: true }));

route('GET', /^\/api\/me$/, true, (ctx) => ({ user: publicUser(ctx.user), state: stateOf(ctx.user.id) }));

/* То же, что /api/me, но без ошибки для гостя: сайт так узнаёт, что сервер есть. */
route('GET', /^\/api\/session$/, false, (ctx) => {
  const s = currentSession(ctx.req);
  const out = s ? { user: publicUser(s.user), state: stateOf(s.user.id) } : { user: null };
  if (catClient()) out.cat = true;
  return out;
});

route('POST', /^\/api\/auth\/register$/, false, async (ctx) => {
  if (limited('reg:' + ctx.ip, 10, 60 * 60 * 1000)) throw new HttpError(429, 'rate_limited');
  const b = ctx.body;
  const name = cleanName(b.name);
  const email = cleanEmail(b.email);
  const password = cleanPassword(b.password);
  if (q.userByEmail.get(email)) throw new HttpError(409, 'email_taken');
  const hash = await hashPassword(password);
  let id;
  try {
    id = Number(q.insertUser.run(email, name, hash, optLang(b.lang), optTheme(b.theme)).lastInsertRowid);
  } catch (e) {
    if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'email_taken');
    throw e;
  }
  createSession(ctx.res, id);
  return [201, { user: publicUser(q.userById.get(id)) }];
});

route('POST', /^\/api\/auth\/login$/, false, async (ctx) => {
  const email = typeof ctx.body.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
  if (limited('login:' + ctx.ip, 20, 15 * 60 * 1000) || limited('login:' + email, 8, 15 * 60 * 1000)) {
    throw new HttpError(429, 'rate_limited');
  }
  const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
  const user = email ? q.userByEmail.get(email) : null;
  const ok = await verifyPassword(password.slice(0, 200), user ? user.pass_hash : DUMMY_HASH || 'scrypt$16384$8$1$AA==$AA==');
  if (!user || !ok) throw new HttpError(401, 'invalid_credentials');
  attempts.delete('login:' + email);
  createSession(ctx.res, user.id);
  return { user: publicUser(user) };
});

route('POST', /^\/api\/auth\/logout$/, false, (ctx) => {
  const s = currentSession(ctx.req);
  if (s) q.deleteSession.run(s.hash);
  setCookie(ctx.res, '', 0);
  return { ok: true };
});

route('PATCH', /^\/api\/me$/, true, (ctx) => {
  const b = ctx.body, sets = [], vals = [];
  if ('name' in b) { sets.push('name = ?'); vals.push(cleanName(b.name)); }
  if ('lang' in b) { if (!optLang(b.lang)) throw bad('invalid_lang'); sets.push('lang = ?'); vals.push(b.lang); }
  if ('theme' in b) { if (!optTheme(b.theme)) throw bad('invalid_theme'); sets.push('theme = ?'); vals.push(b.theme); }
  if ('last' in b) {
    if (b.last !== null && !known.t(b.last)) throw bad('invalid_topic');
    sets.push('last_topic = ?'); vals.push(b.last);
  }
  if (sets.length) db.prepare('UPDATE users SET ' + sets.join(', ') + ' WHERE id = ?').run(...vals, ctx.user.id);
  return { user: publicUser(q.userById.get(ctx.user.id)) };
});

route('DELETE', /^\/api\/me$/, true, async (ctx) => {
  if (limited('del:' + ctx.user.id, 8, 15 * 60 * 1000)) throw new HttpError(429, 'rate_limited');
  const ok = await verifyPassword(String(ctx.body.password || '').slice(0, 200), ctx.user.pass_hash);
  if (!ok) throw new HttpError(403, 'wrong_password');
  q.deleteUser.run(ctx.user.id);
  setCookie(ctx.res, '', 0);
  return { ok: true };
});

route('POST', /^\/api\/me\/password$/, true, async (ctx) => {
  if (limited('pass:' + ctx.user.id, 8, 15 * 60 * 1000)) throw new HttpError(429, 'rate_limited');
  const next = cleanPassword(ctx.body.next);
  const ok = await verifyPassword(String(ctx.body.current || '').slice(0, 200), ctx.user.pass_hash);
  if (!ok) throw new HttpError(403, 'wrong_password');
  q.setPass.run(await hashPassword(next), ctx.user.id);
  q.deleteOtherSessions.run(ctx.user.id, ctx.session.hash);
  return { ok: true };
});

/* Слияние: всё, что человек отметил в браузере до входа, добавляется к аккаунту. */
route('POST', /^\/api\/me\/sync$/, true, (ctx) => {
  const b = ctx.body, uid = ctx.user.id, now = Date.now();
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max).filter((x) => typeof x === 'string') : []);
  tx(() => {
    list(b.read, 2000).forEach((id, i) => { if (known.t(id)) q.addRead.run(uid, id, now + i); });
    const bms = b.bookmarks && typeof b.bookmarks === 'object' ? b.bookmarks : {};
    Object.keys(BM_TYPES).forEach((type) => {
      // в браузере свежие закладки стоят первыми — сохраняем этот порядок
      const items = list(bms[type], 2000);
      items.forEach((id, i) => { if (known[type](id)) q.addBm.run(uid, type, id, now - i); });
    });
    const tests = b.tests && typeof b.tests === 'object' ? b.tests : {};
    Object.keys(tests).forEach((sec) => {
      const total = CORE.tests.get(sec), score = tests[sec];
      if (total && Number.isInteger(score) && score >= 0 && score <= total) q.upBest.run(uid, sec, score);
    });
    const u = q.userById.get(uid);
    if (!u.last_topic && typeof b.last === 'string' && known.t(b.last)) db.prepare('UPDATE users SET last_topic = ? WHERE id = ?').run(b.last, uid);
  });
  return stateOf(uid);
});

route('PUT', /^\/api\/me\/read\/([\w-]+)$/, true, (ctx) => {
  if (!known.t(ctx.params[0])) throw new HttpError(404, 'not_found');
  q.addRead.run(ctx.user.id, ctx.params[0], Date.now());
  return { ok: true };
});
route('DELETE', /^\/api\/me\/read\/([\w-]+)$/, true, (ctx) => {
  q.delRead.run(ctx.user.id, ctx.params[0]);
  return { ok: true };
});
route('PUT', /^\/api\/me\/bookmarks\/([tag])\/([\w-]+)$/, true, (ctx) => {
  const [type, id] = ctx.params;
  if (!known[type](id)) throw new HttpError(404, 'not_found');
  q.addBm.run(ctx.user.id, type, id, Date.now());
  return { ok: true };
});
route('DELETE', /^\/api\/me\/bookmarks\/([tag])\/([\w-]+)$/, true, (ctx) => {
  q.delBm.run(ctx.user.id, ctx.params[0], ctx.params[1]);
  return { ok: true };
});

route('POST', /^\/api\/me\/tests$/, true, (ctx) => {
  const { section, score } = ctx.body;
  const total = CORE.tests.get(section);
  if (!total) throw bad('invalid_section');
  if (!Number.isInteger(score) || score < 0 || score > total) throw bad('invalid_score');
  tx(() => {
    q.addResult.run(ctx.user.id, section, score, total);
    q.upBest.run(ctx.user.id, section, score);
  });
  return [201, { ok: true }];
});
route('GET', /^\/api\/me\/tests$/, true, (ctx) => ({ results: q.results.all(ctx.user.id) }));

/* ---------- конспекты ----------
   Заметка к теме — id «t_<тема>», свободная заметка — «n_<случайные символы>».
   Из двух версий одной заметки остаётся более поздняя (updated — время правки в браузере). */
const NOTE_LIMITS = { count: 500, title: 200, text: 20000 };
route('GET', /^\/api\/me\/notes$/, true, (ctx) => ({ notes: q.notes.all(ctx.user.id) }));
route('PUT', /^\/api\/me\/notes\/(t_[\w-]{1,80}|n_[a-z0-9]{6,32})$/, true, (ctx) => {
  const id = ctx.params[0], uid = ctx.user.id, b = ctx.body;
  const topic = id.startsWith('t_') ? id.slice(2) : '';
  if (topic && !known.t(topic)) throw new HttpError(404, 'not_found');
  const title = typeof b.title === 'string' ? b.title : '';
  const text = typeof b.text === 'string' ? b.text : '';
  if (title.length > NOTE_LIMITS.title || text.length > NOTE_LIMITS.text) throw bad('note_too_long');
  const updated = Number.isInteger(b.updated) && b.updated > 0 && b.updated < Date.now() + 864e5 ? b.updated : Date.now();
  let kept = true;
  tx(() => {
    const cur = q.noteUpdated.get(uid, id);
    if (!cur && q.noteCount.get(uid).n >= NOTE_LIMITS.count) throw bad('too_many_notes');
    if (cur && cur.updated > updated) { kept = false; return; }   // на сервере уже более свежая версия
    q.putNote.run(uid, id, topic, title, text, updated);
  });
  return { ok: true, kept };
});
route('DELETE', /^\/api\/me\/notes\/(t_[\w-]{1,80}|n_[a-z0-9]{6,32})$/, true, (ctx) => {
  q.delNote.run(ctx.user.id, ctx.params[0]);
  return { ok: true };
});

/* ---------- кот-ассистент: ответы Claude ---------- */
let catOverride; // для тестов: setCatClient(fake)
let catSdk;      // { client, Anthropic } после первого обращения
function catClient() {
  if (catOverride !== undefined) return catOverride;
  if (catSdk !== undefined) return catSdk && catSdk.client;
  const flag = process.env.CAT_AI;
  const wanted = flag === '1' || (flag !== '0' && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN));
  catSdk = null;
  if (wanted) {
    try {
      const Anthropic = require('@anthropic-ai/sdk').default;
      catSdk = { client: new Anthropic(), Anthropic };
    } catch (e) {
      console.warn('Кот без ИИ: не удалось подключить @anthropic-ai/sdk (npm install):', e.message);
    }
  }
  return catSdk && catSdk.client;
}
function setCatClient(c) { catOverride = c; }

// названия тем и короткие тексты на всех языках — для подсказки модели
const TEXTS = (() => {
  const ctx = {};
  ctx.window = ctx;
  const run = (f) => vm.runInNewContext(fs.readFileSync(f, 'utf8'), ctx, { filename: path.relative(ROOT, f) });
  run(path.join(ROOT, 'data', 'core.js'));
  run(path.join(ROOT, 'data', 'assistants.js'));
  const core = ctx.PSY.core;
  const sections = [...new Set(core.topics.map((t) => t.section))];
  for (const l of LANGS) {
    const dir = path.join(ROOT, 'data', 'i18n', l);
    ['sections', 'authors'].concat(sections.map((sec) => 'topics/' + sec)).forEach((f) => {
      const file = path.join(dir, f + '.js');
      if (fs.existsSync(file)) run(file);
    });
  }
  return { core, i18n: ctx.PSY.i18n, assistants: ctx.PSY.assistants };
})();

const catSystemCache = new Map();
function catSystem(lang, persona) {
  const key = lang + ':' + persona;
  if (catSystemCache.has(key)) return catSystemCache.get(key);
  const X = TEXTS.i18n[lang] || TEXTS.i18n.ru;
  const info = {
    sections: TEXTS.core.sections.filter((sec) => sec.status === 'open').map((sec) => ({
      title: (X.sections[sec.id] || {}).title || sec.id,
      topics: TEXTS.core.topics.filter((t) => t.section === sec.id).map((t) => [t.id, (X.topics[t.id] || {}).title || t.id])
    })),
    authors: TEXTS.core.authors.map((a) => [a.id, (X.authors[a.id] || {}).name || a.id])
  };
  const text = TEXTS.assistants.prompt(persona, lang, info);
  catSystemCache.set(key, text);
  return text;
}
function catPageContext(lang, topicId) {
  if (!topicId || !known.t(topicId)) return null;
  const X = TEXTS.i18n[lang] || TEXTS.i18n.ru;
  const t = X.topics[topicId];
  if (!t) return null;
  return 'The user is now reading the topic "' + t.title + '" (' + topicId + ').\n' + t.lead + '\n' + t.body.join('\n') + '\nKey points: ' + t.points.join(' ');
}

let catDay = { date: '', n: 0 };
function catDailyAllowed() {
  const d = new Date().toISOString().slice(0, 10);
  if (catDay.date !== d) catDay = { date: d, n: 0 };
  if (catDay.n >= CAT_DAILY_LIMIT) return false;
  catDay.n++;
  return true;
}

function cleanCatMessages(v) {
  if (!Array.isArray(v) || !v.length || v.length > 12) throw bad('invalid_messages');
  return v.map((m, i) => {
    const role = m && m.role, content = m && typeof m.content === 'string' ? m.content.trim() : '';
    if (role !== (i % 2 ? 'assistant' : 'user')) throw bad('invalid_messages');
    if (!content || content.length > 1500) throw bad('invalid_messages');
    return { role, content };
  });
}

route('POST', /^\/api\/cat$/, true, async (ctx) => {
  const client = catClient();
  if (!client) throw new HttpError(404, 'cat_off');
  const messages = cleanCatMessages(ctx.body.messages);
  if (messages[messages.length - 1].role !== 'user') throw bad('invalid_messages');
  const lang = optLang(ctx.body.lang) || ctx.user.lang || 'ru';
  const persona = ctx.body.persona == null ? 'cat' : ctx.body.persona;
  if (!TEXTS.assistants.ids.includes(persona)) throw bad('invalid_persona');
  if (limited('cat:' + ctx.user.id, CAT_USER_LIMIT, 60 * 60 * 1000)) throw new HttpError(429, 'rate_limited');
  if (!catDailyAllowed()) throw new HttpError(429, 'cat_tired');

  const system = [{ type: 'text', text: catSystem(lang, persona), cache_control: { type: 'ephemeral' } }];
  const page = catPageContext(lang, typeof ctx.body.page === 'string' ? ctx.body.page : null);
  if (page) system.push({ type: 'text', text: page });

  const Anthropic = catSdk && catSdk.Anthropic;
  let resp;
  try {
    resp = await client.beta.messages.create({
      model: CAT_MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system,
      messages
    });
  } catch (e) {
    catDay.n = Math.max(0, catDay.n - 1);
    if (Anthropic) {
      if (e instanceof Anthropic.NotFoundError) { console.error('Кот: модель не найдена —', CAT_MODEL); throw new HttpError(503, 'cat_unavailable'); }
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error('Кот: ключ API не принят'); throw new HttpError(503, 'cat_unavailable'); }
      if (e instanceof Anthropic.RateLimitError) throw new HttpError(503, 'cat_busy');
      if (e instanceof Anthropic.APIConnectionError) throw new HttpError(503, 'cat_unavailable');
      if (e instanceof Anthropic.APIError) { console.error('Кот: ошибка API', e.status, e.message); throw new HttpError(502, 'cat_unavailable'); }
    }
    console.error('Кот:', e);
    throw new HttpError(503, 'cat_unavailable');
  }
  if (resp.stop_reason === 'refusal') return { refusal: true };
  const reply = (resp.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!reply) throw new HttpError(502, 'cat_unavailable');
  return { reply: reply.slice(0, 4000) };
});

async function handleApi(req, res, pathname) {
  if (ALLOWED_ORIGINS.length && req.headers.origin && ALLOWED_ORIGINS.includes(req.headers.origin)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
      res.setHeader('Access-Control-Max-Age', '600');
      res.writeHead(204); return res.end();
    }
  }
  const matching = routes.filter((r) => r.pattern.test(pathname));
  if (!matching.length) return send(res, 404, { error: 'not_found' });
  const r = matching.find((x) => x.method === req.method);
  if (!r) { res.setHeader('Allow', matching.map((x) => x.method).join(', ')); return send(res, 405, { error: 'method_not_allowed' }); }

  if (req.method !== 'GET') {
    // защита от CSRF: чужие сайты не могут отправить JSON без предварительного CORS-запроса
    if (!originAllowed(req)) return send(res, 403, { error: 'forbidden_origin' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json_required' });
  }

  const ctx = { req, res, ip: clientIp(req), params: pathname.match(r.pattern).slice(1), body: {} };
  try {
    if (r.auth) {
      const s = currentSession(req);
      if (!s) return send(res, 401, { error: 'unauthorized' });
      ctx.session = s; ctx.user = s.user;
    }
    if (req.method !== 'GET') ctx.body = await readBody(req);
    const out = await r.fn(ctx);
    if (Array.isArray(out)) send(res, out[0], out[1]); else send(res, 200, out);
  } catch (e) {
    if (e instanceof HttpError) {
      if (e.status === 413) res.setHeader('Connection', 'close');
      return send(res, e.status, { error: e.message });
    }
    console.error(e);
    send(res, 500, { error: 'server' });
  }
}

/* ---------- статика ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
};
const PUBLIC = ['index.html', 'assets', 'data']; // всё остальное (server/, .git и т. д.) не раздаётся

// встроенных скриптов сейчас нет (тема ставится из assets/js/boot.js); если появятся — в CSP попадут только их хеши
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const inlineHashes = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((m) => "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
const CSP = [
  "default-src 'self'",
  ("script-src 'self' " + inlineHashes.join(' ')).trim(),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' " + ALLOWED_ORIGINS.join(' '),
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'"
].join('; ');

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel === '') rel = 'index.html';
  const file = path.resolve(ROOT, rel);
  const top = path.relative(ROOT, file).split(path.sep)[0];
  if (!file.startsWith(ROOT + path.sep) || !PUBLIC.includes(top) || rel.split('/').some((p) => p.startsWith('.'))) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    const etag = '"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"';
    const headers = {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'ETag': etag,
      'Cache-Control': rel === 'index.html' ? 'no-cache' : 'public, max-age=3600'
    };
    if (rel === 'index.html') headers['Content-Security-Policy'] = CSP;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------- запуск ---------- */
const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) { res.writeHead(400); return res.end(); }
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'server' }); });
  } else {
    serveStatic(req, res, pathname);
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log('Mindly: http://localhost:' + PORT + '  (база: ' + path.relative(process.cwd(), DB_PATH) + ')');
  });
  const stop = () => { server.close(); db.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

module.exports = { server, db, setCatClient };
