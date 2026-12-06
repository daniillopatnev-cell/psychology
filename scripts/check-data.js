#!/usr/bin/env node
'use strict';
/*
 * Проверка базы знаний: npm run check
 *  - связи в data/core.js (разделы, темы, авторы, термины, книги, тесты);
 *  - полнота переводов data/i18n/<язык>/ по образцу русской версии.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const ctx = {};
ctx.window = ctx;
const run = (file) => vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: path.relative(ROOT, file) });

run(path.join(ROOT, 'data/core.js'));
const PSY = ctx.PSY, C = PSY.core;
const errors = [], warnings = [];
const err = (m) => errors.push(m);

/* ---------- структура ---------- */
const ids = (arr, kind) => {
  const s = new Set();
  arr.forEach((x) => { if (s.has(x.id)) err(`${kind}: повтор id ${x.id}`); s.add(x.id); });
  return s;
};
const S = ids(C.sections, 'sections'), T = ids(C.topics, 'topics'), A = ids(C.authors, 'authors');
const G = ids(C.glossary, 'glossary'), B = ids(C.books, 'books');
const schools = new Set(C.schools);

C.sections.forEach((s) => {
  if (!C.branches.includes(s.branch)) err(`раздел ${s.id}: нет ветки ${s.branch}`);
  const n = C.topics.filter((t) => t.section === s.id).length;
  if (s.status === 'open' && !n) err(`раздел ${s.id} открыт, но без тем`);
  if (s.status === 'open' && !C.tests[s.id]) warnings.push(`раздел ${s.id} без теста`);
});
C.topics.forEach((t) => {
  if (!S.has(t.section)) err(`тема ${t.id}: нет раздела ${t.section}`);
  t.authors.forEach((a) => { if (!A.has(a)) err(`тема ${t.id}: нет автора ${a}`); });
});
C.authors.forEach((a) => {
  if (!schools.has(a.school)) err(`автор ${a.id}: нет направления ${a.school}`);
  if (typeof a.born !== 'number') err(`автор ${a.id}: нет года рождения`);
  if (a.died != null && a.died <= a.born) err(`автор ${a.id}: годы жизни ${a.born}–${a.died}`);
  if (!C.topics.some((t) => t.authors.includes(a.id))) warnings.push(`автор ${a.id} не упомянут ни в одной теме`);
});
C.glossary.forEach((g) => { if (!T.has(g.topic)) err(`термин ${g.id}: нет темы ${g.topic}`); });
C.books.forEach((b) => {
  if (!S.has(b.section)) err(`книга ${b.id}: нет раздела ${b.section}`);
  if (b.author && !A.has(b.author)) err(`книга ${b.id}: нет автора ${b.author}`);
  if (b.free && (!['archive', 'gutenberg'].includes(b.free) || !b.freeQuery || !PSY.languages.includes(b.freeLang))) err(`книга ${b.id}: free — нужен источник archive/gutenberg, freeQuery и freeLang`);
});
Object.keys(C.tests).forEach((sid) => { if (!S.has(sid)) err(`тест: нет раздела ${sid}`); });

/* ---------- переводы ---------- */
const sections = [...new Set(C.topics.map((t) => t.section))];
function loadLang(l) {
  const dir = path.join(ROOT, 'data/i18n', l);
  if (!fs.existsSync(dir)) { err(`${l}: нет папки ${path.relative(ROOT, dir)}`); return null; }
  ['ui', 'sections', 'authors', 'glossary', 'tests', 'books'].map((f) => path.join(dir, f + '.js'))
    .concat(sections.map((s) => path.join(dir, 'topics', s + '.js')))
    .forEach((f) => { if (fs.existsSync(f)) run(f); else err(`${l}: нет файла ${path.relative(ROOT, f)}`); });
  return PSY.i18n[l] || {};
}
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const vars = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');

function compareUi(ref, cur, at, l) {
  if (Array.isArray(ref)) {
    if (!Array.isArray(cur) || cur.length !== ref.length) return err(`${l}: ui.${at} — должен быть массив из ${ref.length}`);
    return ref.forEach((r, i) => compareUi(r, cur[i], at + '.' + i, l));
  }
  if (ref && typeof ref === 'object') {
    if (!cur || typeof cur !== 'object') return err(`${l}: ui.${at} — нет`);
    Object.keys(ref).forEach((k) => {
      if (at === 'plural' || /^plural\./.test(at)) { if (!(k in cur) && k !== 'few' && k !== 'many') err(`${l}: ui.${at}.${k} — нет`); }
      else compareUi(ref[k], cur[k], at ? at + '.' + k : k, l);
    });
    Object.keys(cur).forEach((k) => { if (!(k in ref)) warnings.push(`${l}: лишний ключ ui.${at ? at + '.' : ''}${k}`); });
    return;
  }
  if (!nonEmpty(cur)) return err(`${l}: ui.${at} — пусто`);
  if (vars(ref) !== vars(cur)) err(`${l}: ui.${at} — подстановки ${vars(cur) || '—'} вместо ${vars(ref)}`);
}

const langs = PSY.languages;
const L = {};
langs.forEach((l) => { L[l] = loadLang(l); });
const ru = L.ru;

langs.forEach((l) => {
  const X = L[l];
  if (!X) return;
  if (X.ui) compareUi(ru.ui, X.ui, '', l); else err(`${l}: нет ui`);
  C.branches.forEach((id) => { const b = X.branches && X.branches[id]; if (!b || !nonEmpty(b.title) || !nonEmpty(b.sub) || !nonEmpty(b.desc)) err(`${l}: ветка ${id}`); });
  C.sections.forEach((s) => {
    const x = X.sections && X.sections[s.id];
    if (!x || !nonEmpty(x.title) || !nonEmpty(x.desc)) return err(`${l}: раздел ${s.id}`);
    if (s.status === 'soon' && (!Array.isArray(x.planned) || !x.planned.length)) err(`${l}: раздел ${s.id} — нет плана`);
  });
  C.schools.forEach((id) => { if (!X.schools || !nonEmpty(X.schools[id])) err(`${l}: направление ${id}`); });
  C.topics.forEach((t) => {
    const x = X.topics && X.topics[t.id];
    if (!x || !nonEmpty(x.title) || !nonEmpty(x.lead) || !Array.isArray(x.body) || !x.body.length || !Array.isArray(x.points) || !x.points.length) return err(`${l}: тема ${t.id}`);
    if (x.body.some((p) => !nonEmpty(p)) || x.points.some((p) => !nonEmpty(p))) err(`${l}: тема ${t.id} — пустой абзац`);
    if (!nonEmpty(x.life)) err(`${l}: тема ${t.id} — нет блока «В жизни» (life)`);
    const r = ru.topics[t.id];
    if (l !== 'ru' && r && (r.body.length !== x.body.length || r.points.length !== x.points.length)) warnings.push(`${l}: тема ${t.id} — ${x.body.length}/${x.points.length} абзацев/пунктов, в ru ${r.body.length}/${r.points.length}`);
  });
  C.authors.forEach((a) => {
    const x = X.authors && X.authors[a.id];
    if (!x || !nonEmpty(x.name) || !nonEmpty(x.country) || !nonEmpty(x.lead) || !Array.isArray(x.bio) || !x.bio.length || !Array.isArray(x.ideas) || !Array.isArray(x.works)) err(`${l}: автор ${a.id}`);
  });
  const alphabet = X.ui && X.ui.glossary ? X.ui.glossary.alphabet : '';
  C.glossary.forEach((g) => {
    const x = X.glossary && X.glossary[g.id];
    if (!Array.isArray(x) || !nonEmpty(x[0]) || !nonEmpty(x[1])) return err(`${l}: термин ${g.id}`);
    const first = x[0][0].toLocaleUpperCase(l);
    if (alphabet && !alphabet.includes(first) && !/[A-Z0-9]/.test(first)) warnings.push(`${l}: термин «${x[0]}» не попадает в алфавит`);
  });
  C.books.forEach((b) => {
    const x = X.books && X.books[b.id];
    if (!x || !nonEmpty(x.title) || !nonEmpty(x.by) || !nonEmpty(x.note)) err(`${l}: книга ${b.id}`);
  });
  Object.keys(C.tests).forEach((sid) => {
    const qs = X.tests && X.tests[sid], ans = C.tests[sid];
    if (!Array.isArray(qs) || qs.length !== ans.length) return err(`${l}: тест ${sid} — ${qs ? qs.length : 0} вопросов из ${ans.length}`);
    qs.forEach((q, i) => {
      if (!nonEmpty(q.q) || !nonEmpty(q.e) || !Array.isArray(q.o) || q.o.length < 2 || q.o.some((o) => !nonEmpty(o))) err(`${l}: тест ${sid} #${i + 1} — неполный`);
      else if (ans[i] >= q.o.length) err(`${l}: тест ${sid} #${i + 1} — ответ ${ans[i]} вне вариантов`);
      else if (l !== 'ru' && ru.tests[sid][i].o.length !== q.o.length) err(`${l}: тест ${sid} #${i + 1} — число вариантов не как в ru`);
    });
  });
  Object.keys(X.topics || {}).forEach((id) => { if (!T.has(id)) warnings.push(`${l}: лишняя тема ${id}`); });
  Object.keys(X.authors || {}).forEach((id) => { if (!A.has(id)) warnings.push(`${l}: лишний автор ${id}`); });
  Object.keys(X.glossary || {}).forEach((id) => { if (!G.has(id)) warnings.push(`${l}: лишний термин ${id}`); });
  Object.keys(X.books || {}).forEach((id) => { if (!B.has(id)) warnings.push(`${l}: лишняя книга ${id}`); });
});

/* ---------- фото авторов ---------- */
run(path.join(ROOT, 'data/photos.js'));
const PH = PSY.photos || {};
Object.keys(PH).forEach((id) => {
  const p = PH[id];
  if (!A.has(id)) err(`фото: нет автора ${id}`);
  if (!fs.existsSync(path.join(ROOT, 'assets/img/authors', id + '.webp'))) err(`фото ${id}: нет файла assets/img/authors/${id}.webp`);
  if (!p.by || !p.license || !/^https:\/\/commons\.wikimedia\.org\//.test(p.source || '')) err(`фото ${id}: нужны автор снимка, лицензия и ссылка на Commons`);
  if (p.licenseUrl && !/^https:\/\//.test(p.licenseUrl)) err(`фото ${id}: ссылка на лицензию должна быть https`);
});
fs.readdirSync(path.join(ROOT, 'assets/img/authors')).forEach((f) => { if (!PH[f.replace(/\.webp$/, '')]) warnings.push(`фото ${f} без подписи в data/photos.js`); });

console.log(`Фото авторов: ${Object.keys(PH).length} из ${C.authors.length}.`);
console.log(`Разделов ${C.sections.length}, тем ${C.topics.length}, авторов ${C.authors.length}, терминов ${C.glossary.length}, книг ${C.books.length}, тестов ${Object.keys(C.tests).length} (${Object.values(C.tests).reduce((a, t) => a + t.length, 0)} вопросов). Языки: ${langs.join(', ')}.`);
warnings.forEach((w) => console.log('  предупреждение: ' + w));
if (errors.length) {
  errors.slice(0, process.env.ALL ? 1e6 : 80).forEach((e) => console.error('  ошибка: ' + e));
  if (!process.env.ALL && errors.length > 80) console.error(`  … и ещё ${errors.length - 80}`);
  console.error(`Ошибок: ${errors.length}`);
  process.exit(1);
}
console.log('Всё в порядке.');
