/* Кот Павлов — ассистент, который выглядывает из угла экрана.
   Без сервера отвечает по базе сайта прямо в браузере (темы, словарь, авторы, книги, тесты).
   Если сервер включил ИИ (/api/session → cat: true) и человек вошёл в аккаунт, вопросы уходят в /api/cat. */
(function () {
  'use strict';
  var app = PSY.app;
  if (!app) return;

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var esc = app.esc, norm = app.norm;
  var P = function (k, v) { return app.P('cat.' + k, v); };
  var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var KEY = 'psy.cat';
  var ss = {
    get: function () { try { var v = JSON.parse(sessionStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
    set: function (v) { try { sessionStorage.setItem(KEY, JSON.stringify(v.slice(-40))); } catch (e) { /* приватный режим */ } }
  };
  var flag = function (k, set) {
    try { if (set) sessionStorage.setItem('psy.cat.' + k, '1'); return sessionStorage.getItem('psy.cat.' + k) === '1'; } catch (e) { return true; }
  };

  var history = ss.get();
  var page = { path: '/', topic: null };
  var busy = false;

  /* ================= рисунок ================= */
  var face =
    '<path class="head" d="M14 112 C12 84 16 64 26 54 L22 18 L48 40 C55 37 65 37 72 40 L98 18 L94 54 C104 64 108 84 106 112 Z"/>' +
    '<path class="line" d="M29 26 L32 46 M91 26 L88 46"/>' +
    '<g class="eyes"><circle class="eye" cx="46" cy="70" r="8"/><circle class="eye" cx="74" cy="70" r="8"/>' +
    '<g class="pupils"><circle class="pupil" cx="46" cy="70" r="3.6"/><circle class="pupil" cx="74" cy="70" r="3.6"/></g></g>' +
    '<g class="glasses"><circle class="lens" cx="46" cy="70" r="12.5"/><circle class="lens" cx="74" cy="70" r="12.5"/>' +
    '<path class="line" d="M58.5 69 Q60 66.5 61.5 69 M33.5 68 L23 64 M86.5 68 L97 64"/>' +
    '<path class="glint" d="M39 65 l4 -3 M67 65 l4 -3"/></g>' +
    '<path class="nose" d="M56.5 84 h7 l-3.5 4 z"/>' +
    '<path class="line" d="M60 88 v3 M60 91 q-4 4 -8 1 M60 91 q4 4 8 1"/>' +
    '<path class="line thin" d="M36 86 L14 82 M36 90 L13 92 M84 86 L106 82 M84 90 L107 92"/>';
  var catSvg = function (cls) {
    return '<svg class="' + cls + '" viewBox="0 0 120 120" aria-hidden="true" focusable="false">' + face +
      '<path class="paw" d="M28 120 v-8 a10 8 0 0 1 20 0 v8 M72 120 v-8 a10 8 0 0 1 20 0 v8"/>' +
      '<path class="line thin" d="M35 110 v4 M41 110 v4 M79 110 v4 M85 110 v4"/></svg>';
  };

  /* ================= разметка ================= */
  var root = document.createElement('div');
  root.className = 'cat';
  root.innerHTML =
    '<div class="cat-hint" id="cat-hint" aria-hidden="true"></div>' +
    '<button type="button" class="cat-btn" id="cat-btn" aria-expanded="false" aria-controls="cat-panel">' + catSvg('cat-art') + '</button>' +
    '<section class="cat-panel" id="cat-panel" role="dialog" aria-labelledby="cat-title" hidden>' +
    '<header class="cat-head"><span class="cat-ava">' + catSvg('') + '</span>' +
    '<div><h2 id="cat-title"></h2><p><span id="cat-role"></span> · <span id="cat-mode"></span></p></div>' +
    '<button type="button" class="cat-icon" id="cat-clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg></button>' +
    '<button type="button" class="cat-icon" id="cat-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>' +
    '<div class="cat-log" id="cat-log" aria-live="polite"></div>' +
    '<div class="cat-chips" id="cat-chips"></div>' +
    '<form class="cat-form" id="cat-form" autocomplete="off"><label class="sr-only" for="cat-in" id="cat-in-label"></label>' +
    '<input id="cat-in" maxlength="600" />' +
    '<button type="submit" class="cat-send" id="cat-send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>' +
    '<p class="cat-note" id="cat-note"></p></section>';
  document.body.appendChild(root);

  var btn = $('#cat-btn'), panel = $('#cat-panel'), log = $('#cat-log'), input = $('#cat-in'), chipsEl = $('#cat-chips');

  /* ================= ссылки и форматирование ================= */
  // Ответы хранятся текстом с маркерами [[t:id]] и т. п. — ссылки собираются при показе на текущем языке.
  var quote = function (t) { return app.lang() === 'en' ? '“' + t + '”' : '«' + t + '»'; };
  // «Дискомфорт от…» после тире — со строчной (аббревиатуры не трогаем)
  var lower = function (s) { return /^[A-ZА-ЯІЇЄҐ][a-zа-яіїєґ’']/.test(s) ? s[0].toLocaleLowerCase(app.lang()) + s.slice(1) : s; };
  function linkFor(kind, id, msg) {
    var M = app.model(), x;
    if (kind === 't') { x = M.topics.filter(function (t) { return t.id === id; })[0]; return x && ['#/t/' + id, quote(x.title)]; }
    if (kind === 'a') { x = M.authors.filter(function (a) { return a.id === id; })[0]; return x && ['#/a/' + id, x.name]; }
    if (kind === 's') { x = M.sections.filter(function (s) { return s.id === id; })[0]; return x && ['#/s/' + id, quote(x.title)]; }
    if (kind === 'b') { x = M.books.filter(function (b) { return b.id === id; })[0]; return x && ['#/books?s=' + x.section, quote(x.title)]; }
    if (kind === 'search') return ['#/search?q=' + encodeURIComponent((msg && msg.q) || ''), P('searchLink')];
    if (kind === 'login') return ['#/account', P('loginLink')];
    return null;
  }
  var MARK = /\[\[(t|a|s|b|search|login)(?::([\w-]+))?\]\]/g;
  function plain(text) {
    return String(text).replace(MARK, function (m, k, id) { var l = linkFor(k, id); return l ? l[1] : ''; }).replace(/\*\*([^*]+)\*\*/g, '$1');
  }
  function rich(text, msg) {
    var html = esc(text)
      .replace(MARK, function (m, k, id) {
        var l = linkFor(k, id, msg);
        return l ? '<a href="' + l[0] + '">' + esc(l[1]) + '</a>' : '';
      })
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    return html.split(/\n{2,}/).map(function (p) { return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join('');
  }

  /* ================= показ ================= */
  function msgHtml(m, i) {
    if (m.r === 'u') return '<div class="cat-msg me">' + rich(m.t) + '</div>';
    if (m.k === 'quiz') {
      var M = app.model(), q = M.tests[m.s] && M.tests[m.s][m.i], sec = M.sections.filter(function (s) { return s.id === m.s; })[0];
      if (!q || !sec) return '';
      return '<div class="cat-msg quiz"><p class="cat-small">' + esc(P('quizIntro', { s: sec.title })) + '</p><p><b>' + esc(q.q) + '</b></p>' +
        '<div class="cat-opts">' + q.o.map(function (o, j) {
          var cls = m.p < 0 ? '' : j === q.a ? ' right' : j === m.p ? ' wrong' : '';
          return '<button type="button" class="cat-opt' + cls + '" data-q="' + i + '" data-o="' + j + '"' + (m.p < 0 ? '' : ' disabled') + '>' + esc(o) + '</button>';
        }).join('') + '</div></div>';
    }
    return '<div class="cat-msg' + (m.k === 'err' ? ' soft' : '') + '">' + rich(m.t, m) + '</div>';
  }
  function draw() {
    log.innerHTML = history.map(msgHtml).join('') + (busy ? '<div class="cat-msg typing" aria-label="' + esc(P('thinking')) + '"><i></i><i></i><i></i></div>' : '');
    log.scrollTop = log.scrollHeight;
  }
  function push(m) { history.push(m); ss.set(history); draw(); }

  function aiOn() { var a = app.auth(); return a.cat && !!a.user; }
  function shell() {
    btn.setAttribute('aria-label', P('open'));
    btn.title = P('name');
    $('#cat-title').textContent = P('name');
    $('#cat-role').textContent = P('role');
    $('#cat-mode').textContent = P(aiOn() ? 'aiBadge' : 'localBadge');
    $('#cat-clear').setAttribute('aria-label', P('clear')); $('#cat-clear').title = P('clear');
    $('#cat-close').setAttribute('aria-label', P('close')); $('#cat-close').title = P('close');
    $('#cat-send').setAttribute('aria-label', P('send'));
    $('#cat-in-label').textContent = P('placeholder');
    input.placeholder = P('placeholder');
    $('#cat-note').textContent = P('disclaimer');
    $('#cat-hint').textContent = P('open');
    chips();
    if (!panel.hidden) draw();
  }
  function currentTopic() {
    if (!page.topic) return null;
    return app.model().topics.filter(function (t) { return t.id === page.topic; })[0] || null;
  }
  function chips() {
    var list = ['what', 'start', 'fact', 'quiz'];
    if (currentTopic()) list.splice(1, 0, 'simpler');
    chipsEl.innerHTML = list.map(function (k) { return '<button type="button" class="cat-chip" data-chip="' + k + '">' + esc(P('chips.' + k)) + '</button>'; }).join('');
  }

  /* ================= открыть / закрыть ================= */
  function open() {
    if (!panel.hidden) return;
    panel.hidden = false;
    root.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    hideHint();
    if (!history.length) {
      history.push({ r: 'c', t: P('hello') });
      var t = currentTopic();
      if (t) history.push({ r: 'c', t: P('helloTopic', { t: t.title }) });
      ss.set(history);
    }
    shell(); draw();
    setTimeout(function () { input.focus(); }, 30);
  }
  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    root.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
    btn.focus();
  }
  btn.addEventListener('click', function () { if (panel.hidden) open(); else close(); });
  btn.addEventListener('mouseenter', hideHint);
  $('#cat-close').addEventListener('click', close);
  $('#cat-clear').addEventListener('click', function () {
    history = []; ss.set(history); panel.hidden = true; open();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); close(); }
  });
  log.addEventListener('click', function (e) {
    var o = e.target.closest('.cat-opt');
    if (o) return answerQuiz(+o.getAttribute('data-q'), +o.getAttribute('data-o'));
    // на телефоне панель закрывает страницу — после перехода по ссылке убираем её
    if (e.target.closest('a') && window.innerWidth < 640) setTimeout(close, 0);
  });
  chipsEl.addEventListener('click', function (e) {
    var c = e.target.closest('[data-chip]');
    if (!c || busy) return;
    var k = c.getAttribute('data-chip');
    if (k === 'what') { input.value = P('whatPrefix'); input.focus(); return; }
    var t = currentTopic();
    if (k === 'simpler' && t) return ask(P('simplerAsk', { t: t.title }), 'simpler');
    push({ r: 'u', t: P('chips.' + k) });
    if (k === 'start') push({ r: 'c', t: startAnswer() });
    else if (k === 'fact') push({ r: 'c', t: factAnswer() });
    else if (k === 'quiz') quiz();
  });
  $('#cat-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value.trim();
    if (!v || busy) return;
    input.value = '';
    ask(v);
  });

  /* ================= мозг: намерения ================= */
  var RE = {
    crisis: /(суицид|самоубийств|самогубств|покончить с собой|покінчити з собою|убить себя|убью себя|вбити себе|не хочу жить|не хочу жити|хочу умереть|хочу померти|порезать себя|режу себя|suicid|kill myself|end my life|want to die|self[- ]harm|hurt myself)/,
    greet: /^(привет[а-я]*|здравствуй[а-я]*|здрасьте|хай|хелло|салют|добр[а-яі]+ (утро|день|вечер|ранку|вечора|дня)|привіт[а-яі]*|вітаю|hi|hello|hey|good (morning|afternoon|evening))(?=\s|$)/,
    who: /(кто ты|ты кто|хто ти|ти хто|как тебя зовут|як тебе звати|who are you|what('| i)s your name|your name)/,
    thanks: /(спасибо|спс|благодарю|дякую|thanks|thank you|thx)/,
    help: /^(помощь|помоги|help|допомога|допоможи|что ты умеешь|що ти вмієш|what can you do)/,
    meow: /^(мяу|мур+|няв|meow|purr|кис[- ]?кис|мур-?мур)/,
    start: /(с чего начать|з чого почати|where (do|should) i start|where to start|how do i start)/,
    fact: /(случайный факт|интересный факт|випадковий факт|цікавий факт|random fact|fun fact)/,
    quiz: /^(проверь меня|перевір мене|quiz me|задай вопрос|постав питання|ask me a question)/,
    simpler: /(объясни проще|поясни простіше|explain (it )?(more )?simpl)/
  };
  function intent(text) {
    var v = norm(text).replace(/[!?.,…]+/g, ' ').trim();
    for (var k in RE) if (RE[k].test(v)) {
      if (k === 'greet' || k === 'thanks' || k === 'meow' || k === 'help') { if (v.split(/\s+/).length > 4) continue; }
      return k;
    }
    return null;
  }

  /* ================= мозг: поиск по базе ================= */
  var STOP = ('что такое такой такая такие это кто как про расскажи объясни мне меня почему зачем где когда какой какая какие ли или есть был была было '
    + 'що таке такий така такі хто про розкажи поясни чому навіщо коли який яка які чи або є був була '
    + 'what is are was were the who about tell explain me why how when which does do mean means of a an and or in on to it that this').split(' ');
  var tokenize = function (s) {
    return norm(s).replace(/[^a-zа-яіїєґ0-9'\s-]/g, ' ').split(/[\s-]+/).filter(function (w) { return w.length > 2 && STOP.indexOf(w) === -1; });
  };
  var stem = function (w) { return w.length > 6 ? w.slice(0, w.length - 2) : w.length > 4 ? w.slice(0, w.length - 1) : w; };
  var idx = null, idxLang = null;
  function buildIndex() {
    var M = app.model();
    var bag = function (s) { return tokenize(s); };
    var items = [];
    M.glossary.forEach(function (g) { items.push({ k: 'g', x: g, f: [[bag(g.term), 6], [bag(g.def), 1]] }); });
    M.topics.forEach(function (t) {
      items.push({ k: 't', x: t, f: [[bag(t.title), 5], [bag(t.lead), 2], [bag(t.points.join(' ')), 1.2], [bag(t.body.join(' ') + ' ' + (t.life || '')), .6]] });
    });
    M.authors.forEach(function (a) { items.push({ k: 'a', x: a, f: [[bag(a.name), 7], [bag(a.lead), 1]] }); });
    M.books.forEach(function (b) { items.push({ k: 'b', x: b, f: [[bag(b.title), 5], [bag(b.by), 3]] }); });
    idx = items; idxLang = app.lang();
  }
  function find(text) {
    if (!idx || idxLang !== app.lang()) buildIndex();
    var stems = tokenize(text).map(stem).filter(function (s, i, a) { return a.indexOf(s) === i; }).slice(0, 8);
    if (!stems.length) return [];
    var hit = function (words, s) { for (var i = 0; i < words.length; i++) if (words[i].indexOf(s) === 0) return true; return false; };
    return idx.map(function (it) {
      var total = 0, matched = 0, top = 0;
      stems.forEach(function (s) {
        var w = 0;
        it.f.forEach(function (f) { if (f[1] > w && hit(f[0], s)) w = f[1]; });
        if (w) { matched++; total += w; if (w > top) top = w; }
      });
      var cover = matched / stems.length;
      return { it: it, score: total * cover * cover, top: top };
    }).filter(function (r) { return r.score > 0 && (r.top >= 5 || r.score >= 3); })
      .sort(function (a, b) { return b.score - a.score; });
  }
  var mark = function (k, id) { return '[[' + k + ':' + id + ']]'; };
  function describe(it) {
    var x = it.x;
    if (it.k === 'g') return P('term', { term: x.term, def: lower(x.def) }) + ' ' + P('seeTopic', { link: mark('t', x.topic) });
    if (it.k === 't') return P('topicIs', { link: mark('t', x.id), lead: x.lead });
    if (it.k === 'a') return P('authorIs', { link: mark('a', x.id), years: app.years(x), lead: lower(x.lead) });
    return P('bookIs', { link: mark('b', x.id), by: x.by, note: x.note });
  }
  function localAnswer(text) {
    var res = find(text);
    if (!res.length) return { t: pick(app.ui().cat.notFound).replace('{link}', '[[search]]'), q: text };
    var first = res[0].it, seen = [first.k + first.x.id], also = [];
    if (first.k === 'g') seen.push('t' + first.x.topic);
    res.slice(1).forEach(function (r) {
      var key = r.it.k + r.it.x.id, link = r.it.k === 'g' ? mark('t', r.it.x.topic) : mark(r.it.k, r.it.x.id);
      if (r.it.k === 'g') key = 't' + r.it.x.topic;
      if (also.length < 2 && seen.indexOf(key) === -1 && r.score >= res[0].score * .45) { seen.push(key); also.push(link); }
    });
    return { t: describe(first) + (also.length ? '\n\n' + P('also', { links: also.join(', ') }) : '') };
  }

  /* ================= мозг: команды ================= */
  function startAnswer() {
    var M = app.model(), n = app.readCount();
    if (!n) return P('start', { link: mark('s', 'general'), social: mark('s', 'social') });
    var next = M.topics.filter(function (t) { return !app.isRead(t.id); })[0];
    return next ? P('startNext', { n: app.count(n, 'topic'), link: mark('t', next.id) }) : P('start', { link: mark('s', 'general'), social: mark('s', 'social') });
  }
  function factAnswer() {
    var M = app.model(), t = pick(M.topics);
    return P('fact', { link: mark('t', t.id), fact: pick(t.points) });
  }
  function simplerAnswer() {
    var t = currentTopic();
    return t ? P('simpler', { lead: t.lead, life: t.life || pick(t.points) }) : P('simplerNoTopic');
  }
  function quiz() {
    var M = app.model(), sid = null, t = currentTopic();
    if (t && M.tests[t.section]) sid = t.section;
    var m = page.path.match(/^\/(s|test)\/([\w-]+)/);
    if (!sid && m && M.tests[m[2]]) sid = m[2];
    if (!sid) sid = pick(Object.keys(M.tests));
    var qs = M.tests[sid];
    push({ r: 'c', k: 'quiz', s: sid, i: Math.floor(Math.random() * qs.length), p: -1 });
  }
  function answerQuiz(i, o) {
    var m = history[i];
    if (!m || m.k !== 'quiz' || m.p >= 0) return;
    var q = app.model().tests[m.s][m.i];
    m.p = o;
    push({ r: 'c', t: o === q.a ? P('right', { e: q.e }) : P('wrong', { a: q.o[q.a], e: q.e }) });
  }

  /* ================= ответ ================= */
  function ask(text, forced) {
    push({ r: 'u', t: text });
    var k = forced || intent(text);
    if (k === 'crisis') return push({ r: 'c', t: P('crisis') });
    if (k === 'quiz') return quiz();
    var quick = {
      greet: function () { return pick(app.ui().cat.greet); },
      who: function () { return P('who', { n: app.model().topics.length }); },
      thanks: function () { return pick(app.ui().cat.thanks); },
      help: function () { return P('help'); },
      meow: function () { return pick(app.ui().cat.meow); },
      start: startAnswer,
      fact: factAnswer
    };
    if (quick[k]) return push({ r: 'c', t: quick[k]() });

    if (aiOn()) return askAi(k === 'simpler' ? simplerAnswer : function () { return localAnswer(text); });
    var a = k === 'simpler' ? { t: simplerAnswer() } : localAnswer(text);
    var au = app.auth();
    if (au.cat && !au.user && !flag('loginHint')) { flag('loginHint', true); a.t += '\n\n' + P('loginForAi', { link: '[[login]]' }); }
    push({ r: 'c', t: a.t, q: a.q });
  }

  function conversation() {
    var out = [];
    history.forEach(function (m) {
      if (m.k === 'quiz' || m.k === 'err') return;
      var role = m.r === 'u' ? 'user' : 'assistant', text = plain(m.t).slice(0, 1500);
      var last = out[out.length - 1];
      if (last && last.role === role) last.content = (last.content + '\n' + text).slice(-1500);
      else out.push({ role: role, content: text });
    });
    out = out.slice(-12);
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }
  function askAi(fallback) {
    busy = true; draw();
    app.api('POST', '/api/cat', { messages: conversation(), lang: app.lang(), page: page.topic }).then(function (res) {
      busy = false;
      push({ r: 'c', k: 'ai', t: res && res.reply ? res.reply : P('refusal') });
    }, function (e) {
      busy = false;
      if (e.status === 401 || e.status === 404) shell();
      var key = e.message === 'rate_limited' || e.message === 'cat_tired' || e.message === 'cat_busy' ? e.message : 'other';
      push({ r: 'c', k: 'err', t: P('errors.' + key) });
      var a = fallback();
      push(typeof a === 'string' ? { r: 'c', t: a } : { r: 'c', t: a.t, q: a.q });
    });
  }

  /* ================= жизнь кота: моргает, следит за курсором ================= */
  var hintTimer;
  function hideHint() { clearTimeout(hintTimer); root.classList.remove('hinting'); }
  function hint() {
    if (flag('hinted') || !panel.hidden) return;
    flag('hinted', true);
    root.classList.add('hinting');
    hintTimer = setTimeout(hideHint, 5000);
  }
  if (!reduced) {
    var pupils = $('.cat-art .pupils'), raf = 0, mx = 0, my = 0;
    document.addEventListener('mousemove', function (e) {
      mx = e.clientX; my = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        var r = btn.getBoundingClientRect();
        if (!r.width) return;
        var cx = r.left + r.width / 2, cy = r.top + r.height * .58;
        var dx = mx - cx, dy = my - cy, d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(1, d / 160) * 2.8;
        pupils.setAttribute('transform', 'translate(' + (dx / d * k).toFixed(2) + ' ' + (dy / d * k).toFixed(2) + ')');
      });
    }, { passive: true });
  }

  /* ================= связь с сайтом ================= */
  document.addEventListener('psy:render', function (e) {
    page = e.detail || page;
    if (app.model()) chips();
  });
  document.addEventListener('psy:lang', function () { idx = null; shell(); });
  document.addEventListener('psy:ready', function () {
    root.classList.add('ready');
    shell();
    setTimeout(hint, 6000);
  });
  if (app.model()) { root.classList.add('ready'); shell(); }
})();
