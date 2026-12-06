/* Ассистенты Mindly — кот Павлов и Дон Винченцо (оригинальный персонаж), выглядывают из угла экрана.
   Без ИИ отвечают по базе сайта прямо в браузере (темы, словарь, авторы, книги, тесты).
   ИИ: если сервер включил его (/api/session → cat: true) и человек вошёл — вопросы уходят в /api/cat;
   если сайт открыт внутри Claude — через возможность sample (с разрешения читателя). */
(function () {
  'use strict';
  var app = PSY.app;
  if (!app) return;

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = app.esc, norm = app.norm;
  var get = function (o, path) { return path.split('.').reduce(function (x, k) { return x == null ? x : x[k]; }, o); };
  var pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var WHO = ['cat', 'don'];

  /* ================= кто отвечает ================= */
  var persona = (function () { try { var v = JSON.parse(localStorage.getItem('psy.assistant')); return WHO.indexOf(v) !== -1 ? v : 'cat'; } catch (e) { return 'cat'; } })();
  // строка персонажа: сначала из ui.don, иначе общая из ui.cat
  function L(k, who) {
    var ui = app.ui(), v = get(ui[who || persona], k);
    return v == null ? get(ui.cat, k) : v;
  }
  function P(k, vars, who) {
    var s = L(k, who);
    if (s == null) return k;
    return vars ? String(s).replace(/\{(\w+)\}/g, function (m, x) { return vars[x] != null ? vars[x] : m; }) : s;
  }

  var ss = {
    get: function (w) { try { var v = JSON.parse(sessionStorage.getItem('psy.' + w)); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
    set: function (w, v) { try { sessionStorage.setItem('psy.' + w, JSON.stringify(v.slice(-40))); } catch (e) { /* приватный режим */ } }
  };
  var flag = function (k, set) {
    try { if (set) sessionStorage.setItem('psy.cat.' + k, '1'); return sessionStorage.getItem('psy.cat.' + k) === '1'; } catch (e) { return true; }
  };
  var save = function () { ss.set(persona, history); };

  var history = ss.get(persona);
  var page = { path: '/', topic: null };
  var busy = false;

  /* ================= рисунки (viewBox 140×140, выглядывают снизу) ================= */
  var ART = {
    cat:
      '<g class="tilt">' +
      '<path class="tail-o" d="M108 134 C128 130 138 112 128 94"/><path class="tail-i" d="M108 134 C128 130 138 112 128 94"/>' +
      '<g class="ear l"><path class="fur" d="M38 84 L30 36 Q31 28 38 32 L68 60"/><path class="inner" d="M36 45 L40 67 L57 60 Z"/></g>' +
      '<g class="ear r"><path class="fur" d="M102 84 L110 36 Q109 28 102 32 L72 60"/><path class="inner" d="M104 45 L100 67 L83 60 Z"/></g>' +
      '<path class="fur" d="M18 140 C14 112 22 86 38 74 C50 64 60 61 70 61 C80 61 90 64 102 74 C118 86 126 112 122 140 Z"/>' +
      '<path class="line thin" d="M70 65 v8 M62 67 l1.5 6.5 M78 67 l-1.5 6.5"/>' +
      '<ellipse class="blush" cx="41" cy="112" rx="6.5" ry="3.4"/><ellipse class="blush" cx="99" cy="112" rx="6.5" ry="3.4"/>' +
      '<g class="eyes"><circle class="eye" cx="54" cy="92" r="11"/><circle class="eye" cx="86" cy="92" r="11"/>' +
      '<g class="pupils"><ellipse class="pupil" cx="54" cy="92" rx="4.3" ry="6.6"/><ellipse class="pupil" cx="86" cy="92" rx="4.3" ry="6.6"/>' +
      '<circle class="shine" cx="56.2" cy="88.6" r="1.8"/><circle class="shine" cx="88.2" cy="88.6" r="1.8"/></g></g>' +
      '<g class="glasses"><circle class="lens" cx="54" cy="92" r="15.5"/><circle class="lens" cx="86" cy="92" r="15.5"/>' +
      '<path class="line" d="M69.5 91 Q70 88 70.5 91 M38.5 90 L27 86 M101.5 90 L113 86"/></g>' +
      '<path class="nose" d="M65.5 108 h9 q1.2 0 .4 1 l-3.9 4 q-1 1 -2 0 l-3.9 -4 q-.8 -1 .4 -1 z"/>' +
      '<path class="line" d="M70 113.5 v3 M70 116.5 q-4.5 4.5 -9 1 M70 116.5 q4.5 4.5 9 1"/>' +
      '<path class="line thin" d="M50 110 L24 105 M50 115 L23 118 M90 110 L116 105 M90 115 L117 118"/>' +
      '<path class="fur" d="M34 140 v-8 a11 9 0 0 1 22 0 v8 M84 140 v-8 a11 9 0 0 1 22 0 v8"/>' +
      '<path class="line thin" d="M41.5 127 v4 M48.5 127 v4 M91.5 127 v4 M98.5 127 v4"/>' +
      '</g>',
    don:
      '<g class="tilt">' +
      '<path class="skin" d="M45 96 L45 114 L70 128 L95 114 L95 96 Z"/>' +
      '<path class="shirt" d="M6 140 C8 120 28 110 48 108 L70 128 L92 108 C112 110 132 120 134 140 Z"/>' +
      '<path class="collar" d="M48 108 L56 129 L70 128 L58 112 Z M92 108 L84 129 L70 128 L82 112 Z"/>' +
      '<path class="line thin" d="M70 128 V140"/><circle class="button" cx="70" cy="134" r="1.6"/>' +
      '<path class="chain" d="M58 115 Q70 126 82 115"/><circle class="gold" cx="70" cy="121.5" r="2.2"/>' +
      '<path class="skin" d="M33 68 C22 63 20 87 33 90 M107 68 C118 63 120 87 107 90"/>' +
      '<path class="line thin" d="M30 74 Q27 79 31 84 M110 74 Q113 79 109 84"/>' +
      '<path class="skin" d="M30 63 C28 35 48 20 70 20 C92 20 112 35 110 63 C113 88 104 110 88 117 C79 121 61 121 52 117 C36 110 27 88 30 63 Z"/>' +
      '<path class="hair" d="M31.5 75 C29 63 31 52 36 46 C36 56 37 65 39 73 Z M108.5 75 C111 63 109 52 104 46 C104 56 103 65 101 73 Z"/>' +
      '<path class="gleam" d="M50 31 Q59 25.5 69 25.5"/>' +
      '<path class="line thin" d="M56 44 Q70 40 84 44 M60 50 Q70 47.5 80 50"/>' +
      '<path class="stubble" d="M36 88 C42 108 56 116 70 117 C84 116 98 108 104 88"/>' +
      '<path class="line thin" d="M41 85 Q42 98 49 104 M99 85 Q98 98 91 104 M55 121.5 Q70 127.5 85 121.5"/>' +
      '<g class="eyes"><ellipse class="eye" cx="56" cy="72" rx="6.6" ry="5.4"/><ellipse class="eye" cx="84" cy="72" rx="6.6" ry="5.4"/>' +
      '<g class="pupils"><circle class="pupil" cx="56" cy="72" r="3"/><circle class="pupil" cx="84" cy="72" r="3"/>' +
      '<circle class="shine" cx="57.3" cy="70.8" r="1"/><circle class="shine" cx="85.3" cy="70.8" r="1"/></g>' +
      '<path class="lid" d="M48.8 71 Q56 63.5 63.2 71 Q56 68.2 48.8 71 Z M76.8 71 Q84 63.5 91.2 71 Q84 68.2 76.8 71 Z"/>' +
      '<path class="line thin" d="M50 78.5 Q56 81 62 78.5 M78 78.5 Q84 81 90 78.5"/></g>' +
      '<g class="brows"><path class="brow" d="M47 63.5 Q56 57 65 62.5"/><path class="brow" d="M75 62.5 Q84 57 93 63.5"/></g>' +
      '<path class="line" d="M70 70 C68.5 80 62 86 64 91 C66 94.5 74 94.5 76 91 C77.5 88.5 76.5 86 74 85.5"/>' +
      '<path class="stache" d="M53 99.5 C58 93 65 93 70 96 C75 93 82 93 87 99.5 C80.5 101.5 75 101.5 70 99.2 C65 101.5 59.5 101.5 53 99.5 Z"/>' +
      '<path class="line" d="M62 105 Q70 107.5 78 105"/>' +
      '<path class="pick" d="M75.5 105 L92 99.5"/>' +
      '<path class="skin" d="M3 140 v-8 a13 11 0 0 1 26 0 v8 M111 140 v-8 a13 11 0 0 1 26 0 v8"/>' +
      '<path class="line thin" d="M10 127.5 v6 M16 126 v7.5 M22 127.5 v6 M118 127.5 v6 M124 126 v7.5 M130 127.5 v6"/>' +
      '<path class="ring" d="M128.2 130.5 h3.6"/>' +
      '</g>'
  };
  // глаза: середина между ними по y и насколько далеко ходят зрачки; для аватарок — рамка только с лицом
  var EYES = { cat: [92, 3.4], don: [72, 2.3] };
  var FACE = { cat: [24, 46, 92], don: [24, 20, 92] };
  function art(who, cls) {
    var mini = /\bmini\b/.test(cls || ''), f = FACE[who];
    var vb = mini ? [f[0], f[1], f[2], f[2]] : [0, 0, 140, 140];
    return '<svg class="art art-' + who + ' track ' + (cls || '') + '" data-who="' + who + '" data-vb="' + vb.join(' ') + '" viewBox="' + vb.join(' ') +
      '" aria-hidden="true" focusable="false">' + ART[who] + '</svg>';
  }

  /* ================= разметка ================= */
  var root = document.createElement('div');
  root.className = 'cat';
  root.innerHTML =
    '<div class="cat-hint" id="cat-hint" aria-hidden="true"></div>' +
    '<button type="button" class="cat-btn" id="cat-btn" aria-expanded="false" aria-controls="cat-panel"></button>' +
    '<section class="cat-panel" id="cat-panel" role="dialog" aria-labelledby="cat-title" hidden>' +
    '<header class="cat-head"><span class="cat-ava" id="cat-ava"></span>' +
    '<div><h2 id="cat-title"></h2><p><span id="cat-role"></span> · <span id="cat-mode"></span></p></div>' +
    '<button type="button" class="cat-icon" id="cat-clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg></button>' +
    '<button type="button" class="cat-icon" id="cat-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>' +
    '<div class="cat-pick" id="cat-pick" role="radiogroup" aria-labelledby="cat-pick-label"><span id="cat-pick-label"></span>' +
    WHO.map(function (w) { return '<button type="button" role="radio" data-who="' + w + '">' + art(w, 'mini') + '<span></span></button>'; }).join('') + '</div>' +
    '<div class="cat-log" id="cat-log" aria-live="polite"></div>' +
    '<div class="cat-chips" id="cat-chips"></div>' +
    '<form class="cat-form" id="cat-form" autocomplete="off"><label class="sr-only" for="cat-in" id="cat-in-label"></label>' +
    '<input id="cat-in" maxlength="600" />' +
    '<button type="submit" class="cat-send" id="cat-send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>' +
    '<p class="cat-note" id="cat-note"></p></section>';
  document.body.appendChild(root);

  var btn = $('#cat-btn'), panel = $('#cat-panel'), log = $('#cat-log'), input = $('#cat-in'), chipsEl = $('#cat-chips');
  function drawArt() {
    root.setAttribute('data-who', persona);
    btn.innerHTML = art(persona, 'cat-art');
    $('#cat-ava').innerHTML = art(persona, 'mini');
  }
  drawArt();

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
  function push(m) { history.push(m); save(); draw(); }

  /* ИИ: сервер сайта или Claude (когда страница открыта внутри Claude) */
  var sample = null, sampleOff = false;
  if (window.claude && typeof claude.use === 'function') {
    claude.use('sample').then(function (fn) { sample = typeof fn === 'function' ? fn : null; if (sample) shell(); }, function () { sample = null; });
  }
  function aiMode() {
    var a = app.auth();
    if (a.cat && a.user) return 'server';
    if (sample && !sampleOff) return 'claude';
    return null;
  }
  function shell() {
    var mode = aiMode();
    btn.setAttribute('aria-label', P('open'));
    btn.title = P('name');
    $('#cat-title').textContent = P('name');
    $('#cat-role').textContent = P('role');
    $('#cat-mode').textContent = P(mode === 'server' ? 'aiBadge' : mode === 'claude' ? 'claudeBadge' : 'localBadge');
    $('#cat-pick-label').textContent = P('pick');
    $$('#cat-pick button[data-who]').forEach(function (b) {
      var w = b.getAttribute('data-who');
      b.setAttribute('aria-checked', String(w === persona));
      b.tabIndex = w === persona ? 0 : -1;
      $('span', b).textContent = P('name', null, w);
    });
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
    greet();
    shell(); draw();
    setTimeout(function () { input.focus(); }, 30);
  }
  function greet() {
    if (history.length) return;
    history.push({ r: 'c', t: P('hello') });
    var t = currentTopic();
    if (t) history.push({ r: 'c', t: P('helloTopic', { t: t.title }) });
    save();
  }
  function setPersona(w) {
    if (w === persona || WHO.indexOf(w) === -1 || busy) return;
    persona = w;
    try { localStorage.setItem('psy.assistant', JSON.stringify(w)); } catch (e) { /* приватный режим */ }
    history = ss.get(w);
    drawArt();
    if (!panel.hidden) greet();
    shell(); draw();
    track();
  }
  $('#cat-pick').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-who]');
    if (b) setPersona(b.getAttribute('data-who'));
  });
  $('#cat-pick').addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) === -1) return;
    e.preventDefault();
    var next = WHO[(WHO.indexOf(persona) + 1) % WHO.length];
    setPersona(next);
    $('#cat-pick button[data-who="' + next + '"]').focus();
  });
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
    if (busy) return;
    history = []; save(); panel.hidden = true; open();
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
    if (!res.length) return { t: pick(L('notFound')).replace('{link}', '[[search]]'), q: text };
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
      greet: function () { return pick(L('greet')); },
      who: function () { return P('who', { n: app.model().topics.length }); },
      thanks: function () { return pick(L('thanks')); },
      help: function () { return P('help'); },
      meow: function () { return pick(L('meow')); },
      start: startAnswer,
      fact: factAnswer
    };
    if (quick[k]) return push({ r: 'c', t: quick[k]() });

    var mode = aiMode();
    if (mode) return (mode === 'server' ? askServer : askClaude)(k === 'simpler' ? simplerAnswer : function () { return localAnswer(text); });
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
  function fallbackTo(fallback) {
    var a = fallback();
    push(typeof a === 'string' ? { r: 'c', t: a } : { r: 'c', t: a.t, q: a.q });
  }
  function askServer(fallback) {
    busy = true; draw();
    app.api('POST', '/api/cat', { messages: conversation(), lang: app.lang(), page: page.topic, persona: persona }).then(function (res) {
      busy = false;
      push({ r: 'c', k: 'ai', t: res && res.reply ? res.reply : P('refusal') });
    }, function (e) {
      busy = false;
      if (e.status === 401 || e.status === 404) shell();
      var key = e.message === 'rate_limited' || e.message === 'cat_tired' || e.message === 'cat_busy' ? e.message : 'other';
      push({ r: 'c', k: 'err', t: P('errors.' + key) });
      fallbackTo(fallback);
    });
  }

  // для Claude инструкции собираются здесь же: тот же текст, что у сервера (data/assistants.js)
  function siteInfo() {
    var M = app.model();
    return {
      sections: M.sections.filter(function (s) { return s.status === 'open'; }).map(function (s) {
        return { title: s.title, topics: M.topics.filter(function (t) { return t.section === s.id; }).map(function (t) { return [t.id, t.title]; }) };
      }),
      authors: M.authors.map(function (a) { return [a.id, a.name]; })
    };
  }
  function pageContext() {
    var t = currentTopic();
    if (!t) return '';
    return '\n\nThe user is now reading the topic "' + t.title + '" (' + t.id + ').\n' + t.lead + '\n' + t.body.join('\n') + '\nKey points: ' + t.points.join(' ');
  }
  var OFF = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'session_expired'];
  function askClaude(fallback) {
    var who = persona;
    var rules = PSY.assistants.prompt(who, app.lang(), siteInfo()) + pageContext() +
      '\n\nThe conversation with the site visitor follows. Reply as the assistant to their last message only.';
    var turns = [{ role: 'user', content: rules }].concat(conversation());
    var msg = { r: 'c', k: 'ai', t: '' }, shown = false;
    var show = function (text) {
      if (who !== persona) return;
      if (!shown) { shown = true; busy = false; history.push(msg); }
      msg.t = text; draw();
    };
    busy = true; draw();
    sample(turns, { modelTier: 'quick', cache: false, onText: function (u) { show(u.text); } }).then(function (r) {
      busy = false;
      show(r.text);
      save(); draw();
    }, function (e) {
      busy = false;
      if (who !== persona) return;
      var code = e && e.code;
      if (shown) {
        if (e && e.text) msg.t = e.text;
        else history.splice(history.indexOf(msg), 1);
      }
      if (code === 'cancelled') { save(); draw(); return; }
      if (code === 'refused') { push({ r: 'c', t: P('refusal') }); return; }
      if (OFF.indexOf(code) !== -1) { sampleOff = true; shell(); }
      push({ r: 'c', k: 'err', t: P(OFF.indexOf(code) !== -1 ? 'errors.claudeOff' : code === 'rate_limited' ? 'errors.rate_limited' : 'errors.other') });
      fallbackTo(fallback);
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
  // зрачки следят за курсором, голова чуть наклоняется в его сторону
  var raf = 0, mx = -1, my = -1;
  function track() {
    if (reduced || mx < 0) return;
    $$('svg.track').forEach(function (svg) {
      var r = svg.getBoundingClientRect();
      if (!r.width) return;
      var e = EYES[svg.getAttribute('data-who')] || EYES.cat, vb = svg.getAttribute('data-vb').split(' ').map(Number);
      var dx = mx - (r.left + r.width * (70 - vb[0]) / vb[2]), dy = my - (r.top + r.height * (e[0] - vb[1]) / vb[3]);
      var d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(1, d / Math.max(60, r.width * 1.4)) * e[1];
      var p = $('.pupils', svg);
      if (p) p.setAttribute('transform', 'translate(' + (dx / d * k).toFixed(2) + ' ' + (dy / d * k * .8).toFixed(2) + ')');
      if (svg.classList.contains('cat-art')) {
        var a = Math.max(-7, Math.min(7, dx / 45));
        $('.tilt', svg).setAttribute('transform', 'rotate(' + a.toFixed(2) + ' 70 140)');
      }
    });
  }
  if (!reduced) {
    document.addEventListener('mousemove', function (e) {
      mx = e.clientX; my = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; track(); });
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
