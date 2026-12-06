'use strict';
/* Тесты API: npm test */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'psy-test-'));
process.env.DB_PATH = path.join(dir, 'test.db');
const { server, db, setCatClient } = require('./server.js');

let base;
test.before(() => new Promise((resolve) => server.listen(0, '127.0.0.1', () => { base = 'http://127.0.0.1:' + server.address().port; resolve(); })));
test.after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async function call(method, url, body, headers) {
    const h = Object.assign({ Accept: 'application/json' }, headers || {});
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = h['Content-Type'] || 'application/json';
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const set = r.headers.get('set-cookie');
    if (set) { const v = set.split(';')[0]; cookie = v.endsWith('=') ? '' : v; }
    const text = await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* не JSON */ }
    return { status: r.status, json, text, headers: r.headers };
  };
}

test('статика: сайт раздаётся, служебные файлы — нет', async () => {
  const c = client();
  const index = await c('GET', '/');
  assert.equal(index.status, 200);
  assert.match(index.text, /<div id="view"/);
  assert.match(index.headers.get('content-security-policy'), /script-src 'self'(;| 'sha256-)/);
  assert.doesNotMatch(index.headers.get('content-security-policy'), /unsafe-inline'[^;]*;[^;]*script|script-src[^;]*unsafe/);
  assert.equal((await c('GET', '/data/core.js')).status, 200);
  assert.equal((await c('GET', '/assets/css/style.css')).headers.get('content-type'), 'text/css; charset=utf-8');
  for (const p of ['/server/server.js', '/package.json', '/.git/config', '/assets/../server/server.js', '/%2e%2e/server/server.js', '/data/../../etc/passwd']) {
    assert.equal((await c('GET', p)).status, 404, p);
  }
});

test('без входа /api/me отвечает 401, а /api/session — гостем', async () => {
  const r = await client()('GET', '/api/me');
  assert.equal(r.status, 401);
  assert.deepEqual(r.json, { error: 'unauthorized' });
  const s = await client()('GET', '/api/session');
  assert.equal(s.status, 200);
  assert.deepEqual(s.json, { user: null });
});

test('регистрация, проверка полей и повторная почта', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/auth/register', { name: 'Аня', email: 'плохая', password: '12345678' })).json.error, 'invalid_email');
  assert.equal((await c('POST', '/api/auth/register', { name: 'Аня', email: 'a@b.co', password: '123' })).json.error, 'weak_password');
  assert.equal((await c('POST', '/api/auth/register', { name: '   ', email: 'a@b.co', password: '12345678' })).json.error, 'invalid_name');
  assert.equal((await c('POST', '/api/auth/register', { name: '<b>', email: 'a@b.co', password: '12345678' })).json.error, 'invalid_name');

  const ok = await c('POST', '/api/auth/register', { name: '  Аня   Ковальчук ', email: 'Anya@Example.com', password: 'correct horse', lang: 'uk', theme: 'dark' });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.user.name, 'Аня Ковальчук');
  assert.equal(ok.json.user.lang, 'uk');
  assert.equal(ok.json.user.theme, 'dark');
  assert.equal(ok.json.user.pass_hash, undefined);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);

  const me = await c('GET', '/api/session');
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, 'Anya@Example.com');
  assert.deepEqual(me.json.state, { read: [], bookmarks: { t: [], a: [], g: [] }, tests: {}, last: null });

  const dup = await client()('POST', '/api/auth/register', { name: 'X', email: 'anya@example.COM', password: '12345678' });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error, 'email_taken');
});

test('вход, выход и неверный пароль', async () => {
  const c = client();
  await c('POST', '/api/auth/register', { name: 'Борис', email: 'boris@example.com', password: 'password-1' });
  await c('POST', '/api/auth/logout', {});
  assert.equal((await c('GET', '/api/me')).status, 401);

  const wrong = await c('POST', '/api/auth/login', { email: 'boris@example.com', password: 'password-2' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error, 'invalid_credentials');
  const nobody = await c('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'password-1' });
  assert.equal(nobody.json.error, 'invalid_credentials');

  const ok = await c('POST', '/api/auth/login', { email: ' BORIS@example.com ', password: 'password-1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.name, 'Борис');
  assert.equal((await c('GET', '/api/me')).status, 200);
});

test('прогресс, закладки, тесты и слияние с браузером', async () => {
  const c = client();
  await c('POST', '/api/auth/register', { name: 'Вера', email: 'vera@example.com', password: 'password-1' });

  assert.equal((await c('PUT', '/api/me/read/memory', {})).status, 200);
  assert.equal((await c('PUT', '/api/me/read/no-such-topic', {})).status, 404);
  assert.equal((await c('PUT', '/api/me/bookmarks/a/vygotsky', {})).status, 200);
  assert.equal((await c('PUT', '/api/me/bookmarks/g/no-such-term', {})).status, 404);
  assert.equal((await c('PUT', '/api/me/bookmarks/x/vygotsky', {})).status, 404);
  assert.equal((await c('POST', '/api/me/tests', { section: 'general', score: 4 })).status, 201);
  assert.equal((await c('POST', '/api/me/tests', { section: 'general', score: 99 })).json.error, 'invalid_score');
  assert.equal((await c('POST', '/api/me/tests', { section: 'nope', score: 1 })).json.error, 'invalid_section');
  assert.equal((await c('PATCH', '/api/me', { last: 'memory', theme: 'dark', lang: 'en' })).json.user.lang, 'en');
  assert.equal((await c('PATCH', '/api/me', { lang: 'de' })).json.error, 'invalid_lang');

  const st = (await c('POST', '/api/me/sync', {
    read: ['attention', 'memory', 'bogus'],
    bookmarks: { t: ['emotions'], a: ['freud', 'vygotsky'], g: ['amnesia', 'bogus'] },
    tests: { general: 5, social: 3, fake: 2, cognitive: 100 },
    last: 'attention'
  })).json;
  assert.deepEqual(st.read, ['memory', 'attention']);
  assert.deepEqual(st.bookmarks.t, ['emotions']);
  assert.deepEqual(st.bookmarks.a.slice().sort(), ['freud', 'vygotsky']);
  assert.deepEqual(st.bookmarks.g, ['amnesia']);
  assert.deepEqual(st.tests, { general: 5, social: 3 });
  assert.equal(st.last, 'memory', 'последняя тема с сервера не перезаписывается');

  await c('DELETE', '/api/me/read/memory', {});
  await c('DELETE', '/api/me/bookmarks/a/freud', {});
  const me = (await c('GET', '/api/me')).json;
  assert.deepEqual(me.state.read, ['attention']);
  assert.deepEqual(me.state.bookmarks.a, ['vygotsky']);

  const res = (await c('GET', '/api/me/tests')).json.results;
  assert.equal(res.length, 1);
  assert.equal(res[0].section, 'general');
  assert.ok(res[0].total >= 4);
});

test('конспекты: создание, более свежая версия побеждает, удаление и чужие заметки', async () => {
  const c = client(), other = client();
  assert.equal((await c('GET', '/api/me/notes')).status, 401);
  await c('POST', '/api/auth/login', { email: 'boris@example.com', password: 'password-1' });
  await other('POST', '/api/auth/login', { email: 'vera@example.com', password: 'password-1' });   // регистрации с одного адреса ограничены — берём готовые аккаунты

  assert.equal((await c('PUT', '/api/me/notes/t_memory', { title: '', text: 'Миллер: 7±2', updated: 2000 })).status, 200);
  assert.equal((await c('PUT', '/api/me/notes/n_abc123', { title: 'Мысли', text: 'про сон', updated: 1000 })).status, 200);
  assert.equal((await c('PUT', '/api/me/notes/t_no-such-topic', { text: 'x' })).status, 404);
  assert.equal((await c('PUT', '/api/me/notes/bad', { text: 'x' })).status, 404);
  assert.equal((await c('PUT', '/api/me/notes/n_abc123', { text: 'я'.repeat(20001) })).json.error, 'note_too_long');

  // старая версия с другого устройства не затирает новую
  const stale = (await c('PUT', '/api/me/notes/t_memory', { text: 'старое', updated: 1500 })).json;
  assert.equal(stale.kept, false);
  let list = (await c('GET', '/api/me/notes')).json.notes;
  assert.deepEqual(list.map((n) => [n.id, n.topic, n.text]), [['t_memory', 'memory', 'Миллер: 7±2'], ['n_abc123', '', 'про сон']]);
  assert.equal(list[1].title, 'Мысли');

  // чужие заметки не видны
  assert.deepEqual((await other('GET', '/api/me/notes')).json.notes, []);

  await c('DELETE', '/api/me/notes/n_abc123', {});
  list = (await c('GET', '/api/me/notes')).json.notes;
  assert.deepEqual(list.map((n) => n.id), ['t_memory']);
});

test('смена пароля выкидывает другие сессии; удаление аккаунта', async () => {
  const a = client(), b = client();
  await a('POST', '/api/auth/register', { name: 'Гена', email: 'gena@example.com', password: 'password-1' });
  await b('POST', '/api/auth/login', { email: 'gena@example.com', password: 'password-1' });
  assert.equal((await b('GET', '/api/me')).status, 200);

  assert.equal((await a('POST', '/api/me/password', { current: 'nope-nope', next: 'password-2' })).json.error, 'wrong_password');
  assert.equal((await a('POST', '/api/me/password', { current: 'password-1', next: 'short' })).json.error, 'weak_password');
  assert.equal((await a('POST', '/api/me/password', { current: 'password-1', next: 'password-2' })).status, 200);
  assert.equal((await a('GET', '/api/me')).status, 200, 'текущая сессия остаётся');
  assert.equal((await b('GET', '/api/me')).status, 401, 'другое устройство вышло');

  await a('PUT', '/api/me/read/memory', {});
  assert.equal((await a('DELETE', '/api/me', { password: 'password-1' })).status, 403);
  assert.equal((await a('DELETE', '/api/me', { password: 'password-2' })).status, 200);
  assert.equal((await a('GET', '/api/me')).status, 401);
  const login = await client()('POST', '/api/auth/login', { email: 'gena@example.com', password: 'password-2' });
  assert.equal(login.status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reads r LEFT JOIN users u ON u.id = r.user_id WHERE u.id IS NULL').get().n, 0, 'данные удалены каскадом');
});

test('защита: CSRF, тип запроса, размер, частота попыток', async () => {
  const c = client();
  await c('POST', '/api/auth/register', { name: 'Дина', email: 'dina@example.com', password: 'password-1' });
  const evil = await c('PATCH', '/api/me', { name: 'Взлом' }, { Origin: 'https://evil.example' });
  assert.equal(evil.status, 403);
  const form = await c('POST', '/api/me/tests', 'section=general&score=6', { 'Content-Type': 'application/x-www-form-urlencoded' });
  assert.equal(form.status, 415);
  const big = await c('POST', '/api/me/sync', { read: ['x'.repeat(70 * 1024)] });
  assert.equal(big.status, 413);
  assert.equal((await c('GET', '/api/me')).json.user.name, 'Дина');

  const d = client();
  let last;
  for (let i = 0; i < 9; i++) last = await d('POST', '/api/auth/login', { email: 'dina@example.com', password: 'wrong-' + i });
  assert.equal(last.status, 429);
  assert.equal(last.json.error, 'rate_limited');
});

test('неизвестные маршруты и методы', async () => {
  const c = client();
  assert.equal((await c('GET', '/api/nothing')).status, 404);
  assert.equal((await c('GET', '/api/auth/login')).status, 405);
  assert.equal((await c('POST', '/api/me/sync', '{bad json')).status, 401, 'сначала проверяется вход');
});

test('cookie для сайта на другом домене: SameSite=None; Secure', async () => {
  const { spawnSync } = require('node:child_process');
  const script = `
    const { server, db } = require(${JSON.stringify(path.join(__dirname, 'server.js'))});
    server.listen(0, '127.0.0.1', async () => {
      const base = 'http://127.0.0.1:' + server.address().port;
      const r = await fetch(base + '/api/auth/register', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: 'https://site.example' },
        body: JSON.stringify({ name: 'Кросс', email: 'cross@example.com', password: 'password-123' }) });
      console.log(JSON.stringify({ status: r.status, cookie: r.headers.get('set-cookie'), acao: r.headers.get('access-control-allow-origin') }));
      server.close(); db.close();
    });`;
  const env = Object.assign({}, process.env, { DB_PATH: path.join(dir, 'cross.db'), COOKIE_SECURE: '1', ALLOWED_ORIGINS: 'https://site.example' });
  const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', script], { env, encoding: 'utf8' });
  const res = JSON.parse(out.stdout.trim().split('\n').pop());
  assert.equal(res.status, 201);
  assert.match(res.cookie, /SameSite=None/);
  assert.match(res.cookie, /Secure/);
  assert.equal(res.acao, 'https://site.example');
});

test('кот-ассистент: без ИИ выключен, с ИИ — проверка входа, сообщений и отказов', async () => {
  const c = client();
  setCatClient(null);
  assert.equal((await c('GET', '/api/session')).json.cat, undefined);
  // регистраций с одного IP уже много (лимит), входим под пользователем из теста выше
  assert.equal((await c('POST', '/api/auth/login', { email: 'boris@example.com', password: 'password-1' })).status, 200);
  assert.equal((await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'привет' }] })).json.error, 'cat_off');

  const calls = [];
  let next = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: 'Мур. Смотри [[t:working-memory]].' }] };
  setCatClient({ beta: { messages: { create: async (req) => { calls.push(req); return next; } } } });
  try {
    assert.equal((await c('GET', '/api/session')).json.cat, true);
    assert.equal((await client()('POST', '/api/cat', { messages: [{ role: 'user', content: 'x' }] })).status, 401);

    const ok = await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'Что такое рабочая память?' }], lang: 'uk', page: 'working-memory' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.reply, 'Мур. Смотри [[t:working-memory]].');
    const req = calls[0];
    assert.equal(req.model, 'claude-opus-5-5');
    assert.deepEqual(req.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(req.fallbacks, 'default');
    assert.deepEqual(req.system[0].cache_control, { type: 'ephemeral' });
    assert.match(req.system[0].text, /working-memory: /);
    assert.match(req.system[0].text, /Answer in Ukrainian/);
    assert.match(req.system[0].text, /You are Pavlov/);
    assert.match(req.system[1].text, /working-memory/);

    // второй ассистент — Тони; неизвестный персонаж не принимается
    await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'ciao' }], persona: 'don', lang: 'en' });
    assert.match(calls[1].system[0].text, /You are Tony, an original character/);
    assert.match(calls[1].system[0].text, /do not imitate/);
    assert.match(calls[1].system[0].text, /Answer in English/);
    assert.equal((await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'a' }], persona: 'tony' })).json.error, 'invalid_persona');
    calls.splice(1, 1);

    // неизвестная страница просто не добавляет контекст
    await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'a' }], page: '../etc' });
    assert.equal(calls[1].system.length, 1);

    for (const bad of [
      [],
      [{ role: 'assistant', content: 'a' }],
      [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }],
      [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }],
      [{ role: 'user', content: 'x'.repeat(1501) }],
      [{ role: 'user', content: '   ' }],
      Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'a' })),
      'привет'
    ]) {
      assert.equal((await c('POST', '/api/cat', { messages: bad })).json.error, 'invalid_messages', JSON.stringify(bad).slice(0, 40));
    }

    next = { stop_reason: 'refusal', content: [] };
    assert.deepEqual((await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'a' }] })).json, { refusal: true });

    setCatClient({ beta: { messages: { create: async () => { throw new Error('boom'); } } } });
    const down = await c('POST', '/api/cat', { messages: [{ role: 'user', content: 'a' }] });
    assert.equal(down.status, 503);
    assert.equal(down.json.error, 'cat_unavailable');
  } finally {
    setCatClient(null);
  }
});
