(function () {
  'use strict';

  /* ================= helpers ================= */
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var norm = function (s) { return String(s).toLowerCase().replace(/ё/g, 'е').replace(/[’ʼ`]/g, "'"); };
  var index = function (arr) { var m = {}; arr.forEach(function (x) { m[x.id] = x; }); return m; };
  var uniq = function (arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); };
  var get = function (obj, path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj); };

  var CORE = PSY.core;
  var CFG = window.PSY_CONFIG || {};
  var VERSION = CFG.version || '1';

  /* ================= storage ================= */
  var store = {
    get: function (k, d) {
      try { var v = JSON.parse(localStorage.getItem('psy.' + k)); return v == null ? d : v; } catch (e) { return d; }
    },
    set: function (k, v) { try { localStorage.setItem('psy.' + k, JSON.stringify(v)); } catch (e) { /* приватный режим */ } }
  };
  var bm = store.get('bm', { t: [], a: [], g: [] });
  var readList = store.get('read', []);
  var scores = store.get('tests', {});
  ['t', 'a', 'g'].forEach(function (k) { if (!Array.isArray(bm[k])) bm[k] = []; });

  /* ================= i18n ================= */
  var lang = (function () {
    var saved = store.get('lang', null);
    if (PSY.languages.indexOf(saved) !== -1) return saved;
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'ru';
    nav = nav.toLowerCase();
    if (nav.indexOf('uk') === 0) return 'uk';
    if (nav.indexOf('en') === 0) return 'en';
    return 'ru';
  })();
  var X;            // тексты текущего языка
  var PR;           // правила множественного числа
  var M;            // собранная модель: структура + тексты
  var S, T, A, G, BK;

  /* T: строка интерфейса как HTML (шаблон экранируется, подстановки — уже безопасный HTML).
     P: та же строка как обычный текст (для textContent, title, toast). */
  function tpl(key) { var v = get(X.ui, key); return v == null ? key : v; }
  function fill(str, vars, escTpl) {
    var s = escTpl ? esc(str) : str;
    return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : s;
  }
  function tt(key, vars) { return fill(tpl(key), vars, true); }
  function P(key, vars) { return fill(tpl(key), vars, false); }
  function unit(n, word) { var f = X.ui.plural[word]; return f[PR.select(n)] || f.other; }
  function count(n, word) { return n + ' ' + unit(n, word); }

  var loadedLangs = {};
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src + '?v=' + VERSION;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadLang(l) {
    if (!loadedLangs[l]) {
      var base = 'data/i18n/' + l + '/';
      var files = ['ui', 'sections', 'authors', 'glossary', 'tests', 'books'].map(function (f) { return base + f + '.js'; })
        .concat(uniq(CORE.topics.map(function (t) { return t.section; })).map(function (s) { return base + 'topics/' + s + '.js'; }));
      loadedLangs[l] = Promise.all(files.map(loadScript)).catch(function (e) { delete loadedLangs[l]; throw e; });
    }
    return loadedLangs[l];
  }

  function build() {
    X = PSY.i18n[lang];
    PR = new Intl.PluralRules(lang);
    var miss = function (kind, id) { if (window.console) console.warn('[i18n] нет перевода', lang, kind, id); return {}; };
    var pick = function (kind, id) { return (X[kind] && X[kind][id]) || miss(kind, id); };
    M = {
      branches: CORE.branches.map(function (id) {
        return Object.assign({ id: id, img: id === 'fund' ? 'assets/img/head.webp' : 'assets/img/neuron.webp' }, pick('branches', id));
      }),
      sections: CORE.sections.map(function (s) { return Object.assign({}, s, pick('sections', s.id)); }),
      topics: CORE.topics.map(function (t) { return Object.assign({}, t, pick('topics', t.id)); }),
      authors: CORE.authors.map(function (a) { return Object.assign({}, a, pick('authors', a.id), { schoolName: X.schools[a.school] || a.school }); }),
      glossary: CORE.glossary.map(function (g) { var p = X.glossary[g.id] || [g.id, '']; return { id: g.id, topic: g.topic, term: p[0], def: p[1] }; }),
      books: CORE.books.map(function (b) { return Object.assign({}, b, pick('books', b.id)); }),
      tests: {}
    };
    Object.keys(CORE.tests).forEach(function (sid) {
      var texts = (X.tests && X.tests[sid]) || [];
      M.tests[sid] = CORE.tests[sid].map(function (a, i) { return Object.assign({ a: a }, texts[i] || { q: '?', o: [], e: '' }); });
    });
    S = index(M.sections); T = index(M.topics); A = index(M.authors); G = index(M.glossary); BK = index(M.books);
    M.branchById = index(M.branches);
  }

  /* ================= model helpers ================= */
  var topicsOf = function (sid) { return M.topics.filter(function (t) { return t.section === sid; }); };
  var termsOf = function (tid) { return M.glossary.filter(function (g) { return g.topic === tid; }); };
  var topicsByAuthor = function (aid) { return M.topics.filter(function (t) { return t.authors.indexOf(aid) !== -1; }); };
  var authorsOfSection = function (sid) {
    return uniq([].concat.apply([], topicsOf(sid).map(function (t) { return t.authors; }))).map(function (id) { return A[id]; }).filter(Boolean);
  };
  var testSections = function () { return M.sections.filter(function (s) { return M.tests[s.id]; }); };
  var minutes = function (t) {
    var words = (t.lead + ' ' + t.body.join(' ') + ' ' + t.points.join(' ') + ' ' + (t.life || '')).split(/\s+/).length;
    return Math.max(2, Math.round(words / 160));
  };
  var surname = function (a) { var p = a.name.split(' '); return p[p.length - 1]; };
  var years = function (a) {
    if (a.born < 0) return -a.born + '–' + -a.died + ' ' + P('author.bc');
    if (a.died == null) return P('author.born', { y: a.born });
    return a.born + '–' + a.died;
  };
  // портрет со свободной лицензией (data/photos.js) или инициал
  var PH = PSY.photos || {};
  var ava = function (a, cls) {
    if (PH[a.id]) return '<span class="ava pic photo ' + (cls || '') + '" aria-hidden="true"><img src="assets/img/authors/' + a.id + '.webp?v=' + VERSION + '" alt="" loading="lazy" decoding="async" width="160" height="160" /></span>';
    return '<span class="ava ' + (cls || '') + '" aria-hidden="true">' + esc(surname(a)[0]) + '<i>.</i></span>';
  };
  var https = function (u) { return /^https:\/\//.test(u || '') ? u : ''; };
  // подпись к фото: автор снимка и лицензия — так требуют Creative Commons
  var photoCredit = function (a) {
    var p = PH[a.id];
    if (!p) return '';
    var link = function (href, text) { return https(href) ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(text) + '</a>' : esc(text); };
    return '<figcaption class="photo-credit">' + tt('author.photo') + ': ' + link(p.source, p.by) + ' · ' +
      link(p.licenseUrl, p.license) + ' · Wikimedia Commons</figcaption>';
  };
  var collator = function () { return new Intl.Collator(lang); };
  var isRead = function (id) { return readList.indexOf(id) !== -1; };
  var isBm = function (type, id) { return bm[type].indexOf(id) !== -1; };
  var readIn = function (sid) { return topicsOf(sid).filter(function (t) { return isRead(t.id); }).length; };

  /* ================= account / server ================= */
  var API = String(CFG.api || '').replace(/\/$/, '');
  // mode: 'server' — свой сервер с аккаунтами; 'claude' — сайт открыт внутри Claude (вход через аккаунт Claude);
  // 'claude-wait' — ждём ответа Claude; 'claude-out' — внутри Claude, но читатель не вошёл; null — входа нет
  var auth = { available: false, user: null, cat: false, mode: null };
  var userName = function () { return (auth.user && auth.user.name) || P('account.claudeNoName'); };

  function api(method, path, body) {
    var opts = { method: method, credentials: 'include', headers: { 'Accept': 'application/json' } };
    if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
    return fetch(API + path, opts).then(function (r) {
      return r.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!r.ok) {
          var err = new Error((data && data.error) || 'server');
          err.status = r.status; err.json = !!data;
          throw err;
        }
        return data;
      });
    }, function () { var e = new Error('network'); e.status = 0; throw e; });
  }

  function localState() { return { read: readList, bookmarks: bm, tests: scores, last: store.get('last', null) }; }
  function applyState(st) {
    if (!st) return;
    readList = st.read || [];
    bm = st.bookmarks || { t: [], a: [], g: [] };
    ['t', 'a', 'g'].forEach(function (k) { if (!Array.isArray(bm[k])) bm[k] = []; });
    scores = st.tests || {};
    store.set('read', readList); store.set('bm', bm); store.set('tests', scores);
    if (st.last) store.set('last', st.last);
  }
  function clearLocal() {
    readList = []; bm = { t: [], a: [], g: [] }; scores = {};
    store.set('read', readList); store.set('bm', bm); store.set('tests', scores); store.set('last', null);
  }
  function remote(method, path, body) {
    if (!auth.user) return;
    if (auth.mode === 'claude') {
      if (path === '/api/me/tests') addRecent(body);
      if (path === '/api/me' && !(body && 'last' in body)) return;   // тема и язык остаются в браузере
      return cloudSave();
    }
    api(method, path, body).catch(function (e) {
      if (e.status === 401) { auth.user = null; renderShell(); }
      toast(P('account.errors.' + (e.message === 'network' ? 'network' : e.status === 401 ? 'unauthorized' : 'server')));
    });
  }

  /* Конспекты на сервере сайта. Ошибки 4xx (кроме входа и частоты) не повторяем: такую заметку сервер не примет. */
  function serverNotes() {
    var soft = function (e) {
      if (e.status === 401) { auth.user = null; PSY.notes.disconnect(); renderShell(); }
      if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) return;
      throw e;
    };
    return {
      list: function () { return api('GET', '/api/me/notes').then(function (r) { return r.notes; }); },
      put: function (n) { return api('PUT', '/api/me/notes/' + n.id, { title: n.title, text: n.text, updated: n.updated }).catch(soft); },
      del: function (id) { return api('DELETE', '/api/me/notes/' + id).catch(soft); }
    };
  }
  function detectServer() {
    if (location.protocol === 'file:' || CFG.api === false) return Promise.resolve();   // сервера нет — только браузер
    return api('GET', '/api/session').then(function (res) {
      if (!res || !('user' in res)) return;   // ответил не наш сервер
      auth.available = true; auth.mode = 'server';
      auth.cat = !!res.cat;
      if (!res.user) return;
      auth.user = res.user;
      applyState(res.state);
      PSY.notes.connect(serverNotes());
      if (res.user.theme && res.user.theme !== currentTheme()) setTheme(res.user.theme, true);
      if (res.user.lang && PSY.languages.indexOf(res.user.lang) !== -1) { lang = res.user.lang; store.set('lang', lang); }
    }, function () { /* статический хостинг: аккаунтов нет */ });
  }

  /* ================= вход через Claude =================
     Когда сайт открыт как артефакт в Claude, читатель уже вошёл в свой аккаунт Claude.
     Прогресс хранится в его личной папке data/users/<id>/ — её не видит никто, кроме него самого. */
  var cloud = { ref: null, saving: false, again: false, timer: 0, sync: '' };
  var isStr = function (x) { return typeof x === 'string' && x.length < 200; };
  var strs = function (a) { return Array.isArray(a) ? uniq(a.filter(isStr)).slice(0, 2000) : []; };
  function normState(st) {
    st = st && typeof st === 'object' ? st : {};
    var b = st.bookmarks && typeof st.bookmarks === 'object' ? st.bookmarks : {};
    var tests = {};
    if (st.tests && typeof st.tests === 'object') Object.keys(st.tests).forEach(function (k) {
      var v = st.tests[k];
      if (CORE.tests[k] && typeof v === 'number' && v >= 0 && v <= CORE.tests[k].length) tests[k] = Math.round(v);
    });
    var recent = Array.isArray(st.recent) ? st.recent.filter(function (r) {
      return r && CORE.tests[r.s] && typeof r.score === 'number' && typeof r.total === 'number' && typeof r.at === 'number';
    }).slice(0, 10) : [];
    return { read: strs(st.read), bookmarks: { t: strs(b.t), a: strs(b.a), g: strs(b.g) }, tests: tests, last: isStr(st.last) ? st.last : null, recent: recent };
  }
  function cloudState() { return normState(Object.assign({}, localState(), { recent: store.get('recent', []) })); }
  function mergeState(a, b) {
    if (!b) return a;
    var tests = Object.assign({}, b.tests);
    Object.keys(a.tests).forEach(function (k) { if (tests[k] == null || a.tests[k] > tests[k]) tests[k] = a.tests[k]; });
    var seen = {}, recent = a.recent.concat(b.recent).filter(function (r) {
      var k = r.s + ':' + r.at; if (seen[k]) return false; seen[k] = 1; return true;
    }).sort(function (x, y) { return y.at - x.at; }).slice(0, 10);
    return {
      read: uniq(b.read.concat(a.read)),
      bookmarks: { t: uniq(a.bookmarks.t.concat(b.bookmarks.t)), a: uniq(a.bookmarks.a.concat(b.bookmarks.a)), g: uniq(a.bookmarks.g.concat(b.bookmarks.g)) },
      tests: tests, last: a.last || b.last, recent: recent
    };
  }
  function addRecent(b) {
    var list = store.get('recent', []);
    list.unshift({ s: b.section, score: b.score, total: b.total, at: Date.now() });
    store.set('recent', list.slice(0, 10));
  }
  function setSync(st) {
    cloud.sync = st;
    var el = $('#sync-status');
    if (el) { el.textContent = P('account.sync.' + st); el.className = 'sync ' + st; }
  }
  // запись — не чаще одной за раз и только после паузы в изменениях
  function cloudSave(now) {
    var meta = store.get('cloud', {}); meta.dirty = true; store.set('cloud', meta);
    clearTimeout(cloud.timer);
    cloud.timer = setTimeout(cloudWrite, now ? 0 : 1200);
    setSync('saving');
  }
  function cloudWrite(retry) {
    if (!cloud.ref) return;
    if (cloud.saving) { cloud.again = true; return; }
    cloud.saving = true; cloud.again = false;
    cloud.ref.set(cloudState()).then(function () {
      cloud.saving = false;
      if (cloud.again) return cloudWrite();
      var meta = store.get('cloud', {}); meta.dirty = false; store.set('cloud', meta);
      setSync('ok');
    }, function (e) {
      cloud.saving = false;
      if (e && e.code === 'unavailable' && !retry) return setTimeout(function () { cloudWrite(true); }, 1000 + Math.random() * 2000);
      setSync('error');
    });
  }
  function refreshAccount(full) {
    if (!M) return;
    renderShell();
    if (full || lastPath === '/account' || lastPath === '/bookmarks') render(true);
  }
  function claudeConnect() {
    if (!(window.claude && typeof claude.use === 'function') || auth.mode === 'server') return;
    auth.mode = 'claude-wait';
    Promise.all([claude.use('user'), claude.use('db')]).then(function (r) {
      var u = r[0], db = r[1];
      if (!u) { auth.mode = null; return refreshAccount(); }
      return u.me().then(function (me) {
        if (!me || !me.id || !db) { auth.mode = 'claude-out'; return refreshAccount(); }
        cloud.ref = db.collection('data/users/' + me.id).doc('progress');
        // конспекты — по документу на заметку: data/users/<id>/progress/notes/<заметка>
        // если с заметками что-то не так, прогресс всё равно синхронизируется
        try {
          var notesCol = cloud.ref.collection('notes');
          var stop = function (e) { if (e && (e.code === 'quota_exceeded' || e.code === 'invalid_argument')) e.retry = false; throw e; };
          PSY.notes.connect({
            list: function () { return notesCol.get().then(function (snap) { return snap.docs.map(function (d) { return Object.assign({}, d.data(), { id: d.id }); }); }); },
            put: function (n) { return notesCol.doc(n.id).set({ title: n.title, text: n.text, updated: n.updated }).catch(stop); },
            del: function (id) { return notesCol.doc(id).delete().catch(stop); }
          });
        } catch (e) { /* конспекты останутся в браузере */ }
        auth.mode = 'claude'; auth.available = true;
        auth.user = { name: me.name || '', avatar: me.avatarUrl || '' };
        setSync('loading');
        refreshAccount();
        var timer;
        return Promise.race([cloud.ref.get(), new Promise(function (res, rej) { timer = setTimeout(function () { rej({ code: 'timeout' }); }, 10000); })]).then(function (snap) {
          clearTimeout(timer);
          var remoteSt = snap.exists ? normState(snap.data()) : null;
          var meta = store.get('cloud', {});
          // этот браузер уже синхронизирован и ничего не менял — верим хранилищу (так удаления с других устройств не возвращаются)
          var merged = remoteSt && meta.id === me.id && !meta.dirty ? remoteSt : mergeState(cloudState(), remoteSt);
          applyState(merged);
          store.set('recent', merged.recent);
          store.set('cloud', { id: me.id, dirty: false });
          if (!remoteSt || JSON.stringify(remoteSt) !== JSON.stringify(cloudState())) cloudSave(true); else setSync('ok');
          refreshAccount(true);
        }, function () { clearTimeout(timer); setSync('error'); });
      });
    }).catch(function () { if (auth.mode === 'claude-wait') auth.mode = null; refreshAccount(); });
  }

  /* ================= toggles ================= */
  function toggleBm(type, id) {
    var i = bm[type].indexOf(id);
    if (i === -1) bm[type].unshift(id); else bm[type].splice(i, 1);
    store.set('bm', bm);
    remote(i === -1 ? 'PUT' : 'DELETE', '/api/me/bookmarks/' + type + '/' + encodeURIComponent(id));
    return i === -1;
  }
  function toggleRead(id) {
    var i = readList.indexOf(id);
    if (i === -1) readList.push(id); else readList.splice(i, 1);
    store.set('read', readList);
    remote(i === -1 ? 'PUT' : 'DELETE', '/api/me/read/' + encodeURIComponent(id));
    return i === -1;
  }
  var lastTimer;
  function setLast(id) {
    if (store.get('last', null) === id) return;
    store.set('last', id);
    clearTimeout(lastTimer);
    lastTimer = setTimeout(function () { remote('PATCH', '/api/me', { last: id }); }, 1500);
  }

  /* ================= theme ================= */
  function currentTheme() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function setTheme(th, silent) {
    document.documentElement.setAttribute('data-theme', th);
    store.set('theme', th);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', th === 'dark' ? '#121211' : '#fbfbf9');
    if (X) updateThemeBtn();
    if (!silent) remote('PATCH', '/api/me', { theme: th });
    setTimeout(drawWires, 50);
  }
  function sideClosed() { return document.documentElement.getAttribute('data-side') === 'closed'; }
  function updateSideBtn() {
    var b = $('#side-btn'), label = P(sideClosed() ? 'sideShow' : 'sideHide');
    b.setAttribute('aria-label', label); b.title = label;
    b.setAttribute('aria-expanded', String(!sideClosed()));
  }
  function toggleSide() {
    var close = !sideClosed();
    if (close) document.documentElement.setAttribute('data-side', 'closed'); else document.documentElement.removeAttribute('data-side');
    store.set('side', close ? 'closed' : 'open');
    updateSideBtn();
    setTimeout(drawWires, 280);   // линии карты зависят от ширины страницы
  }
  function updateThemeBtn() {
    var b = $('#theme-btn'), dark = currentTheme() === 'dark';
    var label = P(dark ? 'themeLight' : 'themeDark');
    b.setAttribute('aria-label', label); b.title = label;
  }

  /* ================= icons ================= */
  var ic = {
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v16l-5-4-5 4z"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/></svg>',
    retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>',
    out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 8l4 4-4 4M19 12H9"/></svg>',
    login: '<svg viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l4 4-4 4M14 12H4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h2"/></svg>',
    print: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
    note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M15 3.5V7h3.5M9 11h6M9 14.5h6M9 18h3.5"/></svg>'
  };

  /* ================= building blocks ================= */
  var crumbs = function (items) {
    return '<nav class="crumbs" aria-label="' + tt('breadcrumbs') + '">' + items.map(function (it, i) {
      var sep = i ? '<span aria-hidden="true">/</span>' : '';
      return sep + (it[1] ? '<a href="' + it[1] + '">' + esc(it[0]) + '</a>' : '<span aria-current="page">' + esc(it[0]) + '</span>');
    }).join('') + '</nav>';
  };
  var home = function () { return [P('nav.map'), '#/']; };
  var bmBtn = function (type, id) {
    var on = isBm(type, id);
    return '<button class="btn ghost' + (on ? ' on' : '') + '" data-bm="' + type + ':' + esc(id) + '" aria-pressed="' + on + '">' +
      ic.mark + '<span>' + tt(on ? 'topic.bookmarked' : 'topic.bookmark') + '</span></button>';
  };
  var person = function (a) {
    return '<a class="person" href="#/a/' + a.id + '">' + ava(a) + '<span><b>' + esc(a.name) + '</b><span>' + esc(years(a)) + '</span></span></a>';
  };
  var empty = function (title, text, href, cta) {
    return '<div class="empty-state"><h3>' + title + '</h3><p>' + text + '</p>' +
      (href ? '<a class="btn" href="' + href + '">' + cta + ' ' + ic.arrow + '</a>' : '') + '</div>';
  };
  var head = function (title, intro, right) {
    return '<div class="page-head"><div><h1>' + title + '</h1>' + (intro ? '<p>' + intro + '</p>' : '') + '</div>' + (right || '') + '</div>';
  };
  var pct = function (a, b) { return b ? Math.round(a / b * 100) : 0; };

  /* ================= views ================= */

  /* --- Карта --- */
  function viewMap() {
    var leaf = function (s, i) {
      var n = topicsOf(s.id).length, soon = s.status === 'soon';
      var cnt = soon ? tt('map.soon') : (i === 0 ? esc(count(n, 'topic')) : n);
      var title = s.popular ? '<span><span class="accent-dot" title="' + tt('map.popular') + '"></span>' + esc(s.title) + '</span>' : esc(s.title);
      return '<a class="leaf' + (soon ? ' soon' : '') + '" href="#/s/' + s.id + '" style="animation-delay:' + (0.05 * (i + 1)).toFixed(2) + 's">' +
        title + ' <em>' + cnt + '</em></a>';
    };
    var branch = function (bid, side) {
      var b = M.branchById[bid];
      return '<div class="branch ' + side + '">' +
        '<a class="hub" href="#/sections?b=' + bid + '" id="hub-' + bid + '">' +
        '<img src="' + b.img + '" alt="" />' +
        '<div><b class="serif">' + esc(b.title) + '</b><span>' + esc(b.sub) + '</span></div></a>' +
        M.sections.filter(function (s) { return s.branch === bid; }).map(leaf).join('') +
        '</div>';
    };
    var last = store.get('last', null);
    var cont = last && T[last] ? '<div class="continue"><a href="#/t/' + last + '">' + tt('map.continue') + ' <b>' + esc(T[last].title) + '</b> ' +
      '<span>· ' + tt('map.readOf', { n: readList.length, total: M.topics.length }) + '</span></a></div>' : '';

    return {
      nav: 'map', sub: P('map.subtitle'),
      html: '<section class="map" id="map" aria-label="' + tt('map.label') + '">' +
        '<svg id="wires" aria-hidden="true"></svg>' +
        '<a class="root" href="#/sections" id="root"><img src="assets/img/brain.webp" alt="" />' +
        '<h1 class="serif">' + tt('map.root') + '</h1><small>' + tt('map.rootSub') + '</small></a>' +
        '<div class="tree">' + branch('fund', 'left') + branch('applied', 'right') + '</div>' +
        '<div class="legend"><span><i></i>' + tt('map.legendOpen') + '</span><span><i class="d"></i>' + tt('map.legendSoon') + '</span>' +
        '<span><span class="accent-dot"></span>' + tt('map.legendPopular') + '</span></div>' + cont +
        '</section>',
      after: function () {
        drawWires();
        watchWires();
      }
    };
  }

  /* Линии рисуются по положению узлов. Положение меняется не только при изменении окна:
     догружается шрифт или картинка, окно Claude меняет ширину, анимация появления доигрывает в фоне.
     Поэтому следим за размерами всех узлов и перерисовываем линии после любого изменения. */
  var wiresObs = null, wiresRaf = 0;
  function redrawWiresSoon() {
    if (wiresRaf) return;
    wiresRaf = requestAnimationFrame(function () { wiresRaf = 0; drawWires(); });
  }
  function watchWires() {
    if (wiresObs) wiresObs.disconnect();
    var map = $('#map');
    if (!map) return;
    if (window.ResizeObserver) {
      wiresObs = new ResizeObserver(redrawWiresSoon);
      [map, $('#root')].concat($$('.hub, .leaf', map)).forEach(function (el) { if (el) wiresObs.observe(el); });
    }
    map.addEventListener('animationend', redrawWiresSoon);
    var img = $('#root img');
    if (img && !img.complete) img.addEventListener('load', redrawWiresSoon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redrawWiresSoon);
    setTimeout(redrawWiresSoon, 650);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) redrawWiresSoon(); });

  function drawWires() {
    var map = $('#map'), wires = $('#wires');
    if (!map || !wires || getComputedStyle(wires).display === 'none') return;
    var m = map.getBoundingClientRect();
    var anchor = function (el, side) {
      var r = el.getBoundingClientRect(), x = r.left - m.left, y = r.top - m.top;
      if (side === 'bottom') return [x + r.width / 2, y + r.height];
      if (side === 'top') return [x + r.width / 2, y];
      if (side === 'left') return [x, y + r.height / 2];
      return [x + r.width, y + r.height / 2];
    };
    var curve = function (a, b) {
      var my = (a[1] + b[1]) / 2;
      return 'M' + a[0] + ',' + a[1] + ' C' + a[0] + ',' + my + ' ' + b[0] + ',' + my + ' ' + b[0] + ',' + b[1];
    };
    var side = function (a, b) {
      var mx = a[0] + (b[0] - a[0]) * 0.6;
      return 'M' + a[0] + ',' + a[1] + ' C' + a[0] + ',' + b[1] + ' ' + mx + ',' + b[1] + ' ' + b[0] + ',' + b[1];
    };
    var root = $('#root'), d = '';
    ['fund', 'applied'].forEach(function (bid, i) {
      var hub = $('#hub-' + bid);
      if (!hub) return;
      d += curve(anchor(root, 'bottom'), anchor(hub, 'top'));
      var start = anchor(hub, 'bottom');
      $$('.leaf', hub.parentElement).forEach(function (leaf) {
        d += side(start, anchor(leaf, i === 0 ? 'right' : 'left'));
      });
    });
    wires.innerHTML = '<path d="' + d + '"/>';
  }

  /* --- Разделы --- */
  function sectionCard(s) {
    var n = topicsOf(s.id).length, r = readIn(s.id), soon = s.status === 'soon';
    return '<a class="card' + (soon ? ' soon' : '') + '" href="#/s/' + s.id + '">' +
      '<div class="meta"><span class="tag">' + esc(M.branchById[s.branch].title) + '</span>' +
      (s.popular ? '<span><span class="accent-dot"></span>' + tt('map.popular') + '</span>' : '') +
      (soon ? '<span>' + tt('sections.inWork') + '</span>' : '') + '</div>' +
      '<h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p>' +
      (soon ? '<div class="meta"><span>' + tt('sections.planned', { n: esc(count(s.planned.length, 'topic')) }) + '</span><span>' + tt('map.soon') + '</span></div>'
        : '<div class="progress" aria-hidden="true"><i style="width:' + pct(r, n) + '%"></i></div>' +
          '<div class="meta"><span>' + esc(count(n, 'topic')) + '</span><span>' + tt('sections.readCount', { r: r, n: n }) + '</span></div>') +
      '</a>';
  }

  function viewSections(m, q) {
    var only = q.get('b');
    var tabs = '<div class="pills" role="group" aria-label="' + tt('sections.branchLabel') + '">' +
      [['', P('sections.all')]].concat(M.branches.map(function (b) { return [b.id, b.title]; })).map(function (p) {
        return '<a class="pill" href="#/sections' + (p[0] ? '?b=' + p[0] : '') + '" aria-current="' + ((only || '') === p[0]) + '">' + esc(p[1]) + '</a>';
      }).join('') + '</div>';
    var blocks = M.branches.filter(function (b) { return !only || only === b.id; }).map(function (b) {
      return '<section class="branch-block"><div class="branch-title"><img src="' + b.img + '" alt="" />' +
        '<div><h2>' + esc(b.title) + '</h2><span>' + esc(b.desc) + '</span></div></div>' +
        '<div class="grid">' + M.sections.filter(function (s) { return s.branch === b.id; }).map(sectionCard).join('') + '</div></section>';
    }).join('');
    var openN = M.sections.filter(function (s) { return s.status === 'open'; }).length;
    return {
      nav: 'sections', sub: P('sections.subtitle'), title: P('sections.title'),
      html: '<div class="page">' + crumbs([home(), [P('sections.title')]]) +
        head(tt('sections.title'), tt('sections.intro', { open: openN, topics: M.topics.length }), tabs) + blocks + '</div>'
    };
  }

  /* --- Раздел --- */
  function viewSection(m) {
    var s = S[m[1]];
    if (!s) return notFound();
    var b = M.branchById[s.branch], list = topicsOf(s.id), soon = s.status === 'soon';
    var r = readIn(s.id), mins = list.reduce(function (acc, t) { return acc + minutes(t); }, 0);
    var firstUnread = list.filter(function (t) { return !isRead(t.id); })[0] || list[0];
    var secAuthors = authorsOfSection(s.id);
    var secBooks = M.books.filter(function (bk) { return bk.section === s.id; });

    var hero = '<div class="sec-hero"><div>' +
      '<div class="kicker">' + esc(b.title) + ' · ' + esc(b.sub) + (s.popular ? ' · <span><span class="accent-dot"></span>' + tt('map.popular') + '</span>' : '') + '</div>' +
      '<div class="page-head flush"><div><h1>' + esc(s.title) + '</h1><p>' + esc(s.desc) + '</p></div></div>' +
      (soon ? '' :
        '<div class="stats"><span><b>' + list.length + '</b>' + esc(unit(list.length, 'topic')) + '</span>' +
        '<span><b>~' + mins + '</b>' + tt('section.minutesRead', { unit: esc(unit(mins, 'minute')) }) + '</span>' +
        '<span><b>' + r + '</b>' + tt('section.read') + '</span>' +
        '<span><b>' + secAuthors.length + '</b>' + esc(unit(secAuthors.length, 'author')) + '</span></div>' +
        '<div class="progress hero-progress"><i style="width:' + pct(r, list.length) + '%"></i></div>' +
        '<div class="btn-row"><a class="btn solid" href="#/t/' + firstUnread.id + '">' + tt(r ? 'section.continue' : 'section.start') + ' ' + ic.arrow + '</a>' +
        (M.tests[s.id] ? '<a class="btn" href="#/test/' + s.id + '">' + ic.quiz + ' ' + tt('section.takeTest') + '</a>' : '') + '</div>') +
      '</div><div class="art"><img src="' + b.img + '" alt="" /></div></div>';

    var body;
    if (soon) {
      body = '<div class="cols"><div><p class="kicker">' + tt('section.planned') + '</p><ol class="tlist planned">' +
        (s.planned || []).map(function (p, i) {
          return '<li><a href="#" tabindex="-1"><span class="n">' + (i + 1) + '</span><div><h3>' + esc(p) + '</h3><p>' + tt('map.soon') + '</p></div><span></span></a></li>';
        }).join('') + '</ol></div><aside class="aside"><section>' +
        empty(tt('section.soonTitle'), tt('section.soonText'), '#/sections', tt('section.allSections')) +
        '</section></aside></div>';
    } else {
      body = '<div class="cols"><div><ol class="tlist">' + list.map(function (t, i) {
        var rd = isRead(t.id);
        return '<li><a href="#/t/' + t.id + '" class="' + (rd ? 'read' : '') + '">' +
          '<span class="n">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<div><h3>' + esc(t.title) + '</h3><p>' + esc(t.lead) + '</p></div>' +
          '<span class="st" title="' + tt(rd ? 'section.isRead' : 'section.notRead') + '">' + (rd ? ic.check : '') + '</span></a></li>';
      }).join('') + '</ol></div>' +
        '<aside class="aside">' + (secAuthors.length ? '<section><h4>' + tt('section.keyAuthors') + '</h4><div class="people">' +
        secAuthors.slice(0, 8).map(person).join('') + '</div>' +
        (secAuthors.length > 8 ? '<p class="more-link"><a href="#/authors">' + tt('section.moreAuthors', { n: secAuthors.length - 8 }) + '</a></p>' : '') +
        '</section>' : '') +
        (secBooks.length ? '<section><h4>' + tt('section.books') + '</h4><ul class="mini-list">' +
        secBooks.map(function (bk) {
          return '<li><a href="#/books?s=' + s.id + '"><i>' + bk.year + '</i>' + esc(bk.title) + '</a></li>';
        }).join('') + '</ul></section>' : '') + '</aside></div>';
    }

    return {
      nav: 'sections', sub: b.title + ' / ' + s.title, title: s.title,
      html: '<div class="page">' + crumbs([home(), [P('sections.title'), '#/sections'], [s.title]]) + hero + body + '</div>'
    };
  }

  /* --- Тема --- */
  function viewTopic(m) {
    var t = T[m[1]];
    if (!t) return notFound();
    var s = S[t.section], list = topicsOf(s.id), i = list.indexOf(t);
    var prev = list[i - 1], next = list[i + 1];
    var terms = termsOf(t.id);
    var authors = t.authors.map(function (id) { return A[id]; }).filter(Boolean);
    setLast(t.id);

    var related = M.topics.filter(function (x) {
      return x !== t && x.authors.some(function (a) { return t.authors.indexOf(a) !== -1; });
    }).slice(0, 6);

    var read = isRead(t.id);
    var article = '<article class="article">' +
      '<div class="kicker"><a href="#/s/' + s.id + '" class="plain">' + esc(s.title) + '</a> · ' + tt('topic.position', { i: i + 1, n: list.length }) + '</div>' +
      '<h1>' + esc(t.title) + '</h1><p class="lead">' + esc(t.lead) + '</p>' +
      '<div class="meta-row"><span>' + tt('topic.minRead', { n: minutes(t) }) + '</span>' +
      (authors.length ? '<span>' + authors.map(function (a) { return '<a href="#/a/' + a.id + '">' + esc(a.name) + '</a>'; }).join(', ') + '</span>' : '') +
      '</div>' +
      '<div class="prose">' + t.body.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
      (t.life ? '<aside class="life"><h2>' + tt('topic.life') + '</h2><p>' + esc(t.life) + '</p></aside>' : '') +
      '<div class="key"><h2>' + tt('topic.key') + '</h2><ol>' + t.points.map(function (p) { return '<li><span>' + esc(p) + '</span></li>'; }).join('') + '</ol></div>' +
      noteBox(t) +
      '<div class="btn-row"><button class="btn' + (read ? ' on' : ' solid') + '" data-read="' + t.id + '" aria-pressed="' + read + '">' + ic.check +
      '<span>' + tt(read ? 'topic.isRead' : 'topic.markRead') + '</span></button>' + bmBtn('t', t.id) + '</div>' +
      '<nav class="pager" aria-label="' + tt('topic.neighbours') + '">' +
      (prev ? '<a href="#/t/' + prev.id + '"><small>' + tt('topic.prev') + '</small><b>' + esc(prev.title) + '</b></a>' : '') +
      (next ? '<a class="next" href="#/t/' + next.id + '"><small>' + tt('topic.next') + '</small><b>' + esc(next.title) + '</b></a>'
        : (M.tests[s.id] ? '<a class="next" href="#/test/' + s.id + '"><small>' + tt('topic.sectionDone') + '</small><b>' + tt('topic.checkYourself') + '</b></a>' : '')) +
      '</nav></article>';

    var aside = '<aside class="aside"><div class="sticky">' +
      (authors.length ? '<section><h4>' + tt('topic.authors') + '</h4><div class="people">' + authors.map(person).join('') + '</div></section>' : '') +
      (terms.length ? '<section><h4>' + tt('topic.terms') + '</h4><div class="terms">' + terms.map(function (g) {
        return '<div class="term-mini"><b>' + esc(g.term) + '</b>' + esc(g.def) + '</div>';
      }).join('') + '</div></section>' : '') +
      '<section><h4>' + tt('topic.inSection', { s: esc(s.title) }) + '</h4><ul class="mini-list">' + list.map(function (x, j) {
        return '<li><a href="#/t/' + x.id + '"' + (x === t ? ' aria-current="page"' : '') + '><i>' + (isRead(x.id) ? '✓' : j + 1) + '</i>' + esc(x.title) + '</a></li>';
      }).join('') + '</ul></section></div></aside>';

    var rel = related.length ? '<section class="related"><h2>' + tt('topic.related') + '</h2><div class="rgrid">' + related.map(function (x) {
      return '<a class="rcard" href="#/t/' + x.id + '">' + esc(x.title) + ' <em>' + esc(S[x.section].title) + '</em></a>';
    }).join('') + '</div></section>' : '';

    return {
      nav: 'sections', sub: s.title + ' / ' + t.title, title: t.title,
      html: '<div class="page">' + crumbs([home(), [s.title, '#/s/' + s.id], [t.title]]) +
        '<div class="cols">' + article + aside + '</div>' + rel + '</div>',
      after: function () { bindNoteEditor('t_' + t.id, $('#note-text'), null, $('#note-state'), $('#note-chars')); }
    };
  }

  /* --- Авторы --- */
  function viewAuthors(m, q) {
    var school = q.get('school') || '', sort = q.get('sort') || 'time';
    var schools = CORE.schools.filter(function (k) { return M.authors.some(function (a) { return a.school === k; }); });
    var list = M.authors.filter(function (a) { return !school || a.school === school; }).slice();
    var col = collator();
    list.sort(sort === 'abc' ? function (a, b) { return col.compare(surname(a), surname(b)); } : function (a, b) { return a.born - b.born; });
    var link = function (sc, so) {
      var p = []; if (sc) p.push('school=' + encodeURIComponent(sc)); if (so && so !== 'time') p.push('sort=' + so);
      return '#/authors' + (p.length ? '?' + p.join('&') : '');
    };
    var sorter = '<div class="pills"><a class="pill" href="' + link(school, 'time') + '" aria-current="' + (sort !== 'abc') + '">' + tt('authors.byTime') + '</a>' +
      '<a class="pill" href="' + link(school, 'abc') + '" aria-current="' + (sort === 'abc') + '">' + tt('authors.byAbc') + '</a></div>';

    return {
      nav: 'authors', sub: P('authors.subtitle'), title: P('authors.title'),
      html: '<div class="page">' + crumbs([home(), [P('authors.title')]]) +
        head(tt('authors.title'), tt('authors.intro', { n: esc(count(M.authors.length, 'author')) }), sorter) +
        '<div class="toolbar"><label class="field">' + ic.search + '<span class="sr-only">' + tt('authors.filterLabel') + '</span>' +
        '<input id="author-filter" type="search" placeholder="' + tt('authors.filter') + '" /></label></div>' +
        '<div class="pills school-pills"><a class="pill" href="' + link('', sort) + '" aria-current="' + (!school) + '">' + tt('authors.allSchools') + '</a>' +
        schools.map(function (sc) { return '<a class="pill" href="' + link(sc, sort) + '" aria-current="' + (school === sc) + '">' + esc(X.schools[sc]) + '</a>'; }).join('') + '</div>' +
        '<div class="agrid" id="agrid">' + list.map(function (a) {
          var hay = norm(a.name + ' ' + a.schoolName + ' ' + a.lead + ' ' + a.ideas.join(' '));
          return '<a class="acard" href="#/a/' + a.id + '" data-hay="' + esc(hay) + '"><div class="top-line">' + ava(a) +
            '<div><h3>' + esc(a.name) + '</h3><div class="yrs">' + esc(years(a)) + ' · ' + esc(a.country) + '</div></div></div>' +
            '<p>' + esc(a.lead) + '</p><div><span class="tag">' + esc(a.schoolName) + '</span></div></a>';
        }).join('') + '</div><div id="a-empty" hidden>' + empty(tt('authors.emptyTitle'), tt('authors.emptyText')) + '</div></div>',
      after: function () {
        var inp = $('#author-filter');
        inp.addEventListener('input', function () {
          var v = norm(inp.value.trim()), shown = 0;
          $$('#agrid .acard').forEach(function (c) {
            var ok = !v || c.getAttribute('data-hay').indexOf(v) !== -1;
            c.hidden = !ok; if (ok) shown++;
          });
          $('#a-empty').hidden = shown > 0;
        });
      }
    };
  }

  /* --- Автор --- */
  function viewAuthor(m) {
    var a = A[m[1]];
    if (!a) return notFound();
    var topics = topicsByAuthor(a.id);
    var books = M.books.filter(function (b) { return b.author === a.id; });
    var same = M.authors.filter(function (x) { return x !== a && x.school === a.school; });

    return {
      nav: 'authors', sub: P('authors.title') + ' / ' + a.name, title: a.name,
      html: '<div class="page">' + crumbs([home(), [P('authors.title'), '#/authors'], [a.name]]) +
        '<div class="author-hero"><figure class="hero-photo">' + ava(a) + photoCredit(a) + '</figure><div><div class="kicker">' + esc(a.schoolName) + '</div>' +
        '<div class="page-head flush"><div><h1>' + esc(a.name) + '</h1><p>' + esc(a.lead) + '</p></div></div>' +
        '<div class="facts"><span class="pill">' + esc(years(a)) + '</span><span class="pill">' + esc(a.country) + '</span>' +
        '<a class="pill" href="#/authors?school=' + encodeURIComponent(a.school) + '">' + esc(a.schoolName) + '</a></div>' +
        '<div class="btn-row spaced">' + bmBtn('a', a.id) + '</div></div></div>' +
        '<div class="cols"><div class="article"><div class="prose">' + a.bio.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
        '<h2 class="h2">' + tt('author.ideas') + '</h2><ul class="list-ideas">' + a.ideas.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        '<h2 class="h2">' + tt('author.works') + '</h2><ul class="works">' + a.works.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        (books.length ? '<h2 class="h2">' + tt('author.books') + '</h2><ul class="works">' + books.map(function (b) {
          return '<li><a href="#/books?s=' + b.section + '">' + esc(b.title) + '</a> — ' + esc(b.note) + '</li>';
        }).join('') + '</ul>' : '') +
        '</div><aside class="aside"><div class="sticky">' +
        (topics.length ? '<section><h4>' + tt('author.topics') + '</h4><ul class="mini-list">' + topics.map(function (t) {
          return '<li><a href="#/t/' + t.id + '"><i>' + (isRead(t.id) ? '✓' : '·') + '</i>' + esc(t.title) + '</a></li>';
        }).join('') + '</ul></section>' : '') +
        (same.length ? '<section><h4>' + tt('author.same') + '</h4><div class="people">' + same.slice(0, 5).map(person).join('') + '</div></section>' : '') +
        '</div></aside></div></div>'
    };
  }

  /* --- Словарь --- */
  function viewGlossary() {
    var col = collator();
    var sorted = M.glossary.slice().sort(function (a, b) { return col.compare(a.term, b.term); });
    var groups = {}, order = [];
    sorted.forEach(function (g) {
      var l = g.term[0].toLocaleUpperCase(lang);
      if (!groups[l]) { groups[l] = []; order.push(l); }
      groups[l].push(g);
    });
    var alphabet = P('glossary.alphabet').split('');
    var item = function (g) {
      var on = isBm('g', g.id);
      return '<div class="gl-item" data-hay="' + esc(norm(g.term + ' ' + g.def)) + '"><div><h3>' + esc(g.term) + '</h3><p>' + esc(g.def) + '</p>' +
        (T[g.topic] ? '<a class="more" href="#/t/' + g.topic + '">' + tt('glossary.more', { t: esc(T[g.topic].title) }) + '</a>' : '') + '</div>' +
        '<button class="icon-btn' + (on ? ' on' : '') + '" data-bm="g:' + esc(g.id) + '" aria-pressed="' + on + '" aria-label="' + tt('glossary.bookmark', { t: esc(g.term) }) + '">' + ic.mark + '</button></div>';
    };
    return {
      nav: 'glossary', sub: P('glossary.subtitle'), title: P('glossary.title'),
      html: '<div class="page">' + crumbs([home(), [P('glossary.title')]]) +
        head(tt('glossary.title'), tt('glossary.intro', { n: esc(count(M.glossary.length, 'term')) }),
          '<label class="field">' + ic.search + '<span class="sr-only">' + tt('glossary.findLabel') + '</span><input id="gl-filter" type="search" placeholder="' + tt('glossary.find') + '" /></label>') +
        '<div class="letters" aria-label="' + tt('glossary.alphabetLabel') + '">' + alphabet.map(function (l) {
          return '<button data-letter="' + esc(l) + '"' + (groups[l] ? '' : ' disabled') + '>' + esc(l) + '</button>';
        }).join('') + '</div>' +
        '<div id="gl">' + order.map(function (l, i) {
          return '<section class="gl-group" id="gl-' + i + '" data-letter="' + esc(l) + '"><h2>' + esc(l) + '</h2><div>' + groups[l].map(item).join('') + '</div></section>';
        }).join('') + '</div><div id="gl-empty" hidden>' + empty(tt('glossary.emptyTitle'), tt('glossary.emptyText')) + '</div></div>',
      after: function () {
        var inp = $('#gl-filter');
        inp.addEventListener('input', function () {
          var v = norm(inp.value.trim()), total = 0;
          $$('#gl .gl-group').forEach(function (grp) {
            var shown = 0;
            $$('.gl-item', grp).forEach(function (it) {
              var ok = !v || it.getAttribute('data-hay').indexOf(v) !== -1;
              it.hidden = !ok; if (ok) shown++;
            });
            grp.hidden = !shown; total += shown;
          });
          $('#gl-empty').hidden = total > 0;
        });
        $$('.letters button').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var l = btn.getAttribute('data-letter');
            var el = $$('#gl .gl-group').filter(function (g) { return g.getAttribute('data-letter') === l; })[0];
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
      }
    };
  }

  /* --- Тесты --- */
  function viewTests() {
    var secs = testSections();
    var done = secs.filter(function (s) { return scores[s.id] != null; }).length;
    return {
      nav: 'tests', sub: P('tests.subtitle'), title: P('tests.title'),
      html: '<div class="page">' + crumbs([home(), [P('tests.title')]]) +
        head(tt('tests.title'), tt('tests.intro', { link: '<a href="#/t/retrieval-practice">' + tt('tests.introLink') + '</a>', done: done, n: secs.length })) +
        '<div class="grid">' + secs.map(function (s) {
          var n = M.tests[s.id].length, best = scores[s.id];
          return '<a class="card" href="#/test/' + s.id + '"><div class="meta"><span class="tag">' + esc(M.branchById[s.branch].title) + '</span>' +
            '<span>' + (best != null ? tt('tests.best', { s: best, n: n }) : tt('tests.notTaken')) + '</span></div>' +
            '<h3>' + esc(s.title) + '</h3><p>' + tt('tests.count', { unit: esc(count(n, 'question')) }) + '</p>' +
            '<div class="progress" aria-hidden="true"><i style="width:' + (best != null ? pct(best, n) : 0) + '%"></i></div>' +
            '<div class="meta"><span>' + tt(best != null ? 'tests.again' : 'tests.start') + '</span><span aria-hidden="true">→</span></div></a>';
        }).join('') + '</div></div>'
    };
  }

  function viewTest(m) {
    var s = S[m[1]], qs = M.tests[m[1]];
    if (!s || !qs) return notFound();
    return {
      nav: 'tests', sub: P('tests.test') + ' / ' + s.title, title: P('tests.test') + ': ' + s.title,
      html: '<div class="page">' + crumbs([home(), [P('tests.title'), '#/tests'], [s.title]]) + '<div class="quiz" id="quiz"></div></div>',
      after: function () { runQuiz($('#quiz'), s, qs); }
    };
  }

  function shuffle(a) {
    for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), x = a[k]; a[k] = a[j]; a[j] = x; }
    return a;
  }
  function runQuiz(root, s, source) {
    var i = 0, right = 0, qs;
    var letters = lang === 'en' ? 'ABCDE' : lang === 'uk' ? 'АБВГҐ' : 'АБВГД';
    function prepare() {
      qs = source.map(function (q) {
        var order = shuffle(q.o.map(function (_, k) { return k; }));
        return { q: q.q, e: q.e, o: order.map(function (k) { return q.o[k]; }), a: order.indexOf(q.a) };
      });
    }
    function render() {
      if (i >= qs.length) return finish();
      var q = qs[i];
      root.innerHTML = '<div class="quiz-top"><span>' + esc(s.title) + '</span><span>' + tt('tests.question', { i: i + 1, n: qs.length }) + '</span></div>' +
        '<div class="progress"><i style="width:' + pct(i, qs.length) + '%"></i></div>' +
        '<h2 tabindex="-1">' + esc(q.q) + '</h2><div class="options">' + q.o.map(function (o, j) {
          return '<button class="opt" data-j="' + j + '"><span>' + letters[j] + '</span>' + esc(o) + '</button>';
        }).join('') + '</div><div id="after"></div>';
      $$('.opt', root).forEach(function (btn) {
        btn.addEventListener('click', function () { answer(+btn.getAttribute('data-j')); });
      });
      $('h2', root).focus({ preventScroll: true });
    }
    function answer(j) {
      var q = qs[i], ok = j === q.a;
      if (ok) right++;
      $$('.opt', root).forEach(function (btn, k) {
        btn.disabled = true;
        if (k === q.a) btn.classList.add('right');
        else if (k === j) btn.classList.add('wrong');
        else btn.classList.add('dim');
      });
      $('#after', root).innerHTML = '<div class="explain" role="status"><b>' + tt(ok ? 'tests.right' : 'tests.wrong') + '</b>' + esc(q.e) + '</div>' +
        '<div class="quiz-actions"><button class="btn solid" id="next">' + tt(i + 1 < qs.length ? 'tests.next' : 'tests.result') + ' ' + ic.arrow + '</button></div>';
      var nb = $('#next', root);
      nb.focus();
      nb.addEventListener('click', function () { i++; render(); });
    }
    function finish() {
      var best = scores[s.id];
      if (best == null || right > best) { scores[s.id] = right; store.set('tests', scores); }
      remote('POST', '/api/me/tests', { section: s.id, score: right, total: qs.length });
      var ratio = right / qs.length;
      var verdicts = tpl('tests.verdict');
      var v = verdicts[ratio === 1 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0];
      root.innerHTML = '<div class="result"><div class="kicker center">' + esc(s.title) + '</div>' +
        '<div class="score">' + right + '<span>/' + qs.length + '</span></div>' +
        '<p>' + esc(v) + '</p><div class="btn-row">' +
        '<button class="btn" id="retry">' + ic.retry + ' ' + tt('tests.retry') + '</button>' +
        '<a class="btn solid" href="#/s/' + s.id + '">' + tt('tests.toSection') + ' ' + ic.arrow + '</a>' +
        '<a class="btn ghost" href="#/tests">' + tt('tests.all') + '</a></div></div>';
      $('#retry', root).addEventListener('click', function () { i = 0; right = 0; prepare(); render(); });
    }
    prepare();
    render();
  }

  /* --- Книги --- */
  /* Ссылки «где читать»: открытые каталоги и, для общественного достояния, полный текст */
  var bookQuery = function (b) {
    var first = b.by.split(/,| и | і | and /)[0].replace(/\s+(et al\.?|и соавторы|та співавтори|та ін\.?)$/i, '').trim().split(' ');
    return b.title + ' ' + first[first.length - 1];
  };
  var FREE = {
    archive: 'https://archive.org/search?query=',
    gutenberg: 'https://www.gutenberg.org/ebooks/search/?query='
  };
  function bookLinks(b) {
    var q = encodeURIComponent(bookQuery(b));
    var a = function (href, label, title, cls) {
      return '<a class="blink' + (cls ? ' ' + cls : '') + '" href="' + href + '" target="_blank" rel="noopener noreferrer" title="' + title + '">' + label + ' <span aria-hidden="true">↗</span></a>';
    };
    return '<div class="blinks" role="group" aria-label="' + tt('books.whereLabel', { t: esc(b.title) }) + '">' +
      (b.free ? a(FREE[b.free] + encodeURIComponent(b.freeQuery), tt('books.free') + (b.freeLang && b.freeLang !== lang ? ' · ' + tt('books.origLang.' + b.freeLang) : ''), tt('books.freeTitle'), 'free') : '') +
      a('https://openlibrary.org/search?q=' + q, tt('books.library'), tt('books.libraryTitle')) +
      a('https://www.google.com/search?tbm=bks&q=' + q, tt('books.preview'), tt('books.previewTitle')) +
      '</div>';
  }

  function viewBooks(m, q) {
    var lvl = q.get('level') || '', sec = q.get('s') || '';
    var link = function (l, s) {
      var p = []; if (l) p.push('level=' + l); if (s) p.push('s=' + s);
      return '#/books' + (p.length ? '?' + p.join('&') : '');
    };
    var list = M.books.filter(function (b) { return (!lvl || b.level === lvl) && (!sec || b.section === sec); })
      .sort(function (a, b) { return a.year - b.year; });
    var secs = M.sections.filter(function (s) { return M.books.some(function (b) { return b.section === s.id; }); });
    var levels = ['start', 'deep', 'textbook'];
    return {
      nav: 'books', sub: P('books.subtitle'), title: P('books.title'),
      html: '<div class="page">' + crumbs([home(), [P('books.title')]]) +
        head(tt('books.title'), tt('books.intro')) +
        '<div class="filters"><div class="filter-group"><span>' + tt('books.level') + '</span><div class="pills">' +
        [['', P('books.all')]].concat(levels.map(function (k) { return [k, P('books.levels.' + k)]; })).map(function (p) {
          return '<a class="pill" href="' + link(p[0], sec) + '" aria-current="' + (lvl === p[0]) + '">' + esc(p[1]) + '</a>';
        }).join('') + '</div></div>' +
        '<div class="filter-group"><span>' + tt('books.section') + '</span><div class="pills"><a class="pill" href="' + link(lvl, '') + '" aria-current="' + (!sec) + '">' + tt('books.all') + '</a>' +
        secs.map(function (s) { return '<a class="pill" href="' + link(lvl, s.id) + '" aria-current="' + (sec === s.id) + '">' + esc(s.title) + '</a>'; }).join('') +
        '</div></div></div>' +
        '<p class="books-note">' + tt('books.readNote') + '</p>' +
        (list.length ? '<ul class="blist">' + list.map(function (b) {
          var by = b.author && A[b.author] ? '<a href="#/a/' + b.author + '">' + esc(b.by) + '</a>' : esc(b.by);
          return '<li id="b-' + b.id + '"><span class="yr">' + b.year + '</span><div><h3>' + esc(b.title) + '</h3><div class="by">' + by +
            ' · <a href="#/s/' + b.section + '">' + esc(S[b.section].title) + '</a></div><p>' + esc(b.note) + '</p>' + bookLinks(b) + '</div>' +
            '<span class="tag">' + tt('books.levels.' + b.level) + '</span></li>';
        }).join('') + '</ul>' : empty(tt('books.emptyTitle'), tt('books.emptyText'), '#/books', tt('books.allBooks'))) + '</div>'
    };
  }

  /* --- Закладки --- */
  function viewBookmarks() {
    var ts = bm.t.map(function (id) { return T[id]; }).filter(Boolean);
    var as = bm.a.map(function (id) { return A[id]; }).filter(Boolean);
    var gs = bm.g.map(function (id) { return G[id]; }).filter(Boolean);
    var reads = readList.filter(function (id) { return T[id]; });
    var total = ts.length + as.length + gs.length;
    var note = auth.user ? tt('bookmarks.synced', { name: '<b>' + esc(userName()) + '</b>' })
      : auth.available ? tt('bookmarks.local', { link: '<a href="#/account">' + tt('bookmarks.localLink') + '</a>' })
        : tt('bookmarks.localOnly');

    var body = !total && !reads.length
      ? empty(tt('bookmarks.emptyTitle'), tt('bookmarks.emptyText'), '#/', tt('bookmarks.openMap'))
      : (ts.length ? '<section class="res-group"><h2>' + tt('bookmarks.topics') + ' · ' + ts.length + '</h2>' + ts.map(function (t) {
        return '<a class="res" href="#/t/' + t.id + '"><b>' + esc(t.title) + '</b><p>' + esc(S[t.section].title) + ' · ' + esc(t.lead) + '</p></a>';
      }).join('') + '</section>' : '') +
      (as.length ? '<section class="res-group"><h2>' + tt('bookmarks.authors') + ' · ' + as.length + '</h2><div class="people narrow">' + as.map(person).join('') + '</div></section>' : '') +
      (gs.length ? '<section class="res-group"><h2>' + tt('bookmarks.terms') + ' · ' + gs.length + '</h2>' + gs.map(function (g) {
        return '<a class="res" href="#/t/' + g.topic + '"><b>' + esc(g.term) + '</b><p>' + esc(g.def) + '</p></a>';
      }).join('') + '</section>' : '') +
      '<section class="res-group"><h2>' + tt('bookmarks.progress', { r: reads.length, n: M.topics.length }) + '</h2>' +
      '<div class="progress big-progress"><i style="width:' + pct(reads.length, M.topics.length) + '%"></i></div>' +
      '<div class="grid">' + M.sections.filter(function (s) { return s.status === 'open'; }).map(function (s) {
        var n = topicsOf(s.id).length, r = readIn(s.id);
        return '<a class="res" href="#/s/' + s.id + '"><b>' + esc(s.title) + '</b><p>' + r + ' / ' + n +
          (scores[s.id] != null && M.tests[s.id] ? ' · ' + tt('bookmarks.testScore', { s: scores[s.id], n: M.tests[s.id].length }) : '') + '</p></a>';
      }).join('') + '</div></section>' +
      (auth.user ? '' : '<div class="btn-row"><button class="btn ghost" id="reset">' + tt('bookmarks.reset') + '</button></div>');

    return {
      nav: 'bookmarks', sub: P('bookmarks.subtitle'), title: P('bookmarks.title'),
      html: '<div class="page">' + crumbs([home(), [P('bookmarks.title')]]) + head(tt('bookmarks.title'), note) + body + '</div>',
      after: function () {
        var r = $('#reset');
        if (r) r.addEventListener('click', function () {
          if (!r.classList.contains('armed')) { r.classList.add('armed'); r.textContent = P('bookmarks.resetConfirm'); return; }
          clearLocal(); render();
        });
      }
    };
  }

  /* --- Конспекты ---
     Хранилище и синхронизация — в notes.js; здесь только страницы и поле под статьёй. */
  var N = PSY.notes;
  function noteLabel(n) {
    if (n.topic) return T[n.topic] ? T[n.topic].title : n.topic;
    return n.title.trim() || P('notes.untitled');
  }
  function noteDate(n) {
    return n.updated ? new Date(n.updated).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
  function noteState() {
    var st = N.status();
    return P('notes.state.' + (auth.user && st ? st : 'local'));
  }
  function noteBox(t) {
    var n = N.topicNote(t.id), text = n ? n.text : '';
    return '<section class="mynote" id="mynote" aria-labelledby="mynote-h">' +
      '<div class="mynote-head"><h2 id="mynote-h">' + ic.note + tt('notes.mine') + '</h2><a href="#/notes" class="plain">' + tt('notes.all') + ' ' + ic.arrow + '</a></div>' +
      '<p class="mynote-hint">' + tt('notes.mineHint') + '</p>' +
      '<textarea id="note-text" class="note-area" rows="' + (text ? 8 : 4) + '" maxlength="' + N.LIMIT.text + '" placeholder="' + tt('notes.placeholder') + '" aria-labelledby="mynote-h">' + esc(text) + '</textarea>' +
      '<div class="mynote-foot"><span class="note-state" id="note-state" aria-live="polite">' + (n ? esc(noteState()) : '') + '</span><span id="note-chars">' + esc(text ? P('notes.chars', { n: text.length, max: N.LIMIT.text }) : '') + '</span></div>' +
      '</section>';
  }
  // перед уходом со страницы или закрытием вкладки — сохранить без задержки
  var flushNote = function () {};
  window.addEventListener('hashchange', function () { flushNote(); flushNote = function () {}; }, true);
  window.addEventListener('pagehide', function () { flushNote(); });
  /* Поле ввода с автосохранением. id может быть null (новая заметка) — тогда заметка создаётся с первым символом. */
  function bindNoteEditor(id, area, titleInput, stateEl, charsEl, onCreate) {
    if (!area) return;
    var timer = 0;
    function grow() { area.style.height = 'auto'; area.style.height = Math.min(Math.max(area.scrollHeight + 2, 120), 900) + 'px'; }
    function commit() {
      clearTimeout(timer);
      var fields = { text: area.value };
      if (titleInput) fields.title = titleInput.value;
      var n = id ? N.save(id, fields) : N.create(fields);
      if (!id && n) { id = n.id; if (onCreate) onCreate(id); }
      if (!n && (area.value.trim() || (titleInput && titleInput.value.trim())) && N.list().length >= N.LIMIT.count) {
        toast(P('notes.full', { n: N.LIMIT.count }));
      }
      if (stateEl) stateEl.textContent = n ? noteState() : '';
    }
    function input() {
      if (charsEl) charsEl.textContent = area.value ? P('notes.chars', { n: area.value.length, max: N.LIMIT.text }) : '';
      if (stateEl) stateEl.textContent = P('notes.state.saving');
      clearTimeout(timer); timer = setTimeout(commit, 500);
      grow();
    }
    area.addEventListener('input', input);
    area.addEventListener('blur', function () { if (timer) commit(); });
    if (titleInput) { titleInput.addEventListener('input', input); titleInput.addEventListener('blur', function () { if (timer) commit(); }); }
    flushNote = function () { if (timer) commit(); };
    area.setAttribute('data-note', id || '');
    grow();
  }
  // заметки, которые пришли с другого устройства, — показать, если поле сейчас не редактируют
  N.on(function (what) {
    $$('.note-state').forEach(function (el) { if (el.textContent) el.textContent = noteState(); });
    if (what !== 'change' || !M) return;
    var area = $('#note-text');
    if (area && document.activeElement !== area && area.getAttribute('data-note')) {
      var n = N.get(area.getAttribute('data-note'));
      if (n && n.text !== area.value) area.value = n.text;
    }
    if (lastPath === '/notes' && !(document.activeElement && document.activeElement.id === 'notes-q')) renderNotesList();
  });

  function noteGroups(items) {
    var topics = items.filter(function (n) { return n.topic && T[n.topic]; });
    var free = items.filter(function (n) { return !n.topic || !T[n.topic]; });
    var groups = M.sections.map(function (s) {
      var list = topics.filter(function (n) { return T[n.topic].section === s.id; });
      list.sort(function (a, b) { return topicsOf(s.id).indexOf(T[a.topic]) - topicsOf(s.id).indexOf(T[b.topic]); });
      return { s: s, list: list };
    }).filter(function (g) { return g.list.length; });
    return { groups: groups, free: free };
  }
  function noteCard(n) {
    return '<a class="res note-card" href="#/notes/' + esc(n.id) + '"><b>' + esc(noteLabel(n)) + '</b>' +
      '<p class="note-text">' + esc(n.text) + '</p><small>' + esc(P('notes.updated', { date: noteDate(n) })) + '</small></a>';
  }
  function renderNotesList() {
    var box = $('#notes-list');
    if (!box) return;
    var f = norm(($('#notes-q') || {}).value || '').trim();
    var all = N.list();
    var items = all.filter(function (n) { return !f || norm(noteLabel(n) + ' ' + n.title + ' ' + n.text).indexOf(f) !== -1; });
    var g = noteGroups(items);
    $('#notes-count').textContent = all.length ? P('notes.count', { n: count(all.length, 'note') }) : '';
    if (!all.length) {
      box.innerHTML = empty(tt('notes.emptyTitle'), tt('notes.emptyText'), '#/', tt('notes.openMap'));
      return;
    }
    box.innerHTML = !items.length ? '<p class="muted">' + tt('notes.nothing') + '</p>' :
      (g.groups.length ? '<h2 class="notes-h">' + tt('notes.topics') + '</h2>' + g.groups.map(function (gr) {
        return '<section class="res-group"><h2><a class="plain" href="#/s/' + gr.s.id + '">' + esc(gr.s.title) + '</a> · ' + gr.list.length + '</h2>' + gr.list.map(noteCard).join('') + '</section>';
      }).join('') : '') +
      (g.free.length ? '<section class="res-group"><h2>' + tt('notes.free') + ' · ' + g.free.length + '</h2>' + g.free.map(noteCard).join('') + '</section>' : '');
  }
  function notesMarkdown() {
    var g = noteGroups(N.list());
    var out = '# ' + P('notes.exportTitle') + '\n\n';
    g.groups.forEach(function (gr) {
      out += '# ' + gr.s.title + '\n\n' + N.markdown(gr.list, noteLabel) + '\n';
    });
    if (g.free.length) out += '# ' + P('notes.free') + '\n\n' + N.markdown(g.free, noteLabel);
    return out.replace(/\n{3,}/g, '\n\n');
  }
  function viewNotes(m, q) {
    var note = auth.user ? tt('notes.synced', { name: '<b>' + esc(userName()) + '</b>' })
      : auth.available ? tt('notes.local', { link: '<a href="#/account">' + tt('notes.localLink') + '</a>' })
        : tt('notes.localOnly');
    var tools = '<div class="notes-tools">' +
      '<label class="field notes-search">' + ic.search + '<input id="notes-q" type="search" autocomplete="off" placeholder="' + tt('notes.filter') + '" aria-label="' + tt('notes.filter') + '" value="' + esc(q.get('q') || '') + '" /></label>' +
      '<a class="btn solid" href="#/notes/new">' + ic.plus + '<span>' + tt('notes.new') + '</span></a>' +
      '<button class="btn ghost" id="notes-md" type="button">' + ic.down + '<span>' + tt('notes.export') + '</span></button>' +
      '<button class="btn ghost" id="notes-copy" type="button">' + ic.copy + '<span>' + tt('notes.copy') + '</span></button>' +
      '<button class="btn ghost" id="notes-print" type="button">' + ic.print + '<span>' + tt('notes.print') + '</span></button>' +
      '</div>';
    return {
      nav: 'notes', sub: P('notes.subtitle'), title: P('notes.title'),
      html: '<div class="page notes-page">' + crumbs([home(), [P('notes.title')]]) +
        head(tt('notes.title'), note + ' <span id="notes-count"></span>') + tools + '<div id="notes-list"></div></div>',
      after: function () {
        renderNotesList();
        var has = N.list().length;
        ['#notes-md', '#notes-copy', '#notes-print'].forEach(function (s) { $(s).disabled = !has; });
        $('#notes-q').addEventListener('input', function () {
          var v = this.value.trim();
          history.replaceState(null, '', '#/notes' + (v ? '?q=' + encodeURIComponent(v) : ''));
          renderNotesList();
        });
        $('#notes-md').addEventListener('click', function () {
          var blob = new Blob([notesMarkdown()], { type: 'text/markdown;charset=utf-8' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'mindly-notes.md';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        });
        $('#notes-copy').addEventListener('click', function () {
          var md = notesMarkdown();
          var done = function () { toast(P('notes.copied')); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md).then(done, function () { fallbackCopy(md) && done(); });
          else if (fallbackCopy(md)) done();
        });
        $('#notes-print').addEventListener('click', function () {
          try { window.print(); } catch (e) { /* печать недоступна */ }
        });
      }
    };
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove(); return ok;
  }
  function viewNote(m) {
    var id = m[1], isNew = id === 'new';
    var n = isNew ? null : N.get(id);
    var topic = /^t_/.test(id) ? T[id.slice(2)] : null;
    var base = { nav: 'notes', sub: P('notes.subtitle'), title: P('notes.title') };
    if (!isNew && !n && !topic) {
      base.html = '<div class="page">' + crumbs([home(), [P('notes.title'), '#/notes']]) +
        empty(tt('notes.title'), tt('notes.notFound'), '#/notes', tt('notes.back')) + '</div>';
      return base;
    }
    if (isNew && N.list().length >= N.LIMIT.count) {
      base.html = '<div class="page">' + crumbs([home(), [P('notes.title'), '#/notes']]) +
        empty(tt('notes.title'), tt('notes.full', { n: N.LIMIT.count }), '#/notes', tt('notes.back')) + '</div>';
      return base;
    }
    var text = n ? n.text : '', title = n ? n.title : '';
    var label = topic ? topic.title : (title.trim() || P(isNew ? 'notes.new' : 'notes.untitled'));
    base.title = label;
    base.html = '<div class="page note-page">' + crumbs([home(), [P('notes.title'), '#/notes'], [label]]) +
      (topic
        ? '<div class="kicker">' + tt('notes.fromTopic') + ' · <a class="plain" href="#/s/' + topic.section + '">' + esc(S[topic.section].title) + '</a></div>' +
          '<h1 class="note-h1"><a class="plain" href="#/t/' + topic.id + '">' + esc(topic.title) + '</a></h1>'
        : '<input id="note-title" class="note-title" maxlength="' + N.LIMIT.title + '" placeholder="' + tt('notes.titlePlaceholder') + '" aria-label="' + tt('notes.titlePlaceholder') + '" value="' + esc(title) + '" />') +
      '<textarea id="note-text" class="note-area big" maxlength="' + N.LIMIT.text + '" placeholder="' + tt(topic ? 'notes.placeholder' : 'notes.textPlaceholder') + '" aria-label="' + esc(label) + '">' + esc(text) + '</textarea>' +
      '<div class="mynote-foot"><span class="note-state" id="note-state" aria-live="polite">' + (n ? esc(noteState()) : '') + '</span><span id="note-chars">' + esc(text ? P('notes.chars', { n: text.length, max: N.LIMIT.text }) : '') + '</span></div>' +
      '<div class="btn-row"><a class="btn ghost" href="#/notes">' + tt('notes.back') + '</a>' +
      (topic ? '<a class="btn ghost" href="#/t/' + topic.id + '">' + tt('notes.openTopic') + ' ' + ic.arrow + '</a>' : '') +
      '<button class="btn ghost danger" id="note-del" type="button"' + (n ? '' : ' hidden') + '>' + ic.trash + '<span>' + tt('notes.delete') + '</span></button></div>' +
      '</div>';
    base.after = function () {
      var del = $('#note-del'), cur = isNew ? null : id;
      bindNoteEditor(cur, $('#note-text'), $('#note-title'), $('#note-state'), $('#note-chars'), function (newId) {
        cur = newId; del.hidden = false;
        history.replaceState(null, '', '#/notes/' + newId);
        lastPath = '/notes/' + newId;
      });
      if (isNew && $('#note-title')) $('#note-title').focus();
      del.addEventListener('click', function () {
        if (!del.classList.contains('armed')) { del.classList.add('armed'); del.querySelector('span').textContent = P('notes.deleteConfirm'); return; }
        var area = $('#note-text'); area.value = ''; if ($('#note-title')) $('#note-title').value = '';
        if (cur) N.remove(cur);
        toast(P('notes.deleted'));
        location.hash = '#/notes';
      });
    };
    return base;
  }

  /* Выделил текст статьи — рядом появляется кнопка «В конспект». */
  var quoteBtn = document.createElement('button');
  quoteBtn.type = 'button'; quoteBtn.className = 'quote-btn'; quoteBtn.id = 'quote-btn'; quoteBtn.hidden = true;
  document.body.appendChild(quoteBtn);
  var quoteText = '', quoteTimer = 0;
  function hideQuote() { quoteBtn.hidden = true; quoteText = ''; }
  function checkSelection() {
    var sel = window.getSelection && window.getSelection();
    if (!lastPath || lastPath.indexOf('/t/') !== 0 || !sel || !sel.rangeCount || sel.isCollapsed) return hideQuote();
    var range = sel.getRangeAt(0), node = range.commonAncestorContainer;
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest('.article') || el.closest('.mynote, textarea, input, button, .pager, .btn-row')) return hideQuote();
    var text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > 3000) return hideQuote();
    var r = range.getBoundingClientRect();
    if ((!r.width && !r.height) || r.bottom < 0 || r.top > window.innerHeight) return hideQuote();   // выделение ушло за край экрана
    quoteText = text;
    if (quoteBtn.hidden) { quoteBtn.innerHTML = ic.note + '<span>' + tt('notes.quote') + '</span>'; quoteBtn.hidden = false; }
    var w = quoteBtn.offsetWidth, h = quoteBtn.offsetHeight;
    var touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    var top = touch || r.top < h + 16 ? r.bottom + 10 : r.top - h - 10;
    var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    quoteBtn.style.top = Math.round(Math.max(8, Math.min(top, window.innerHeight - h - 8))) + 'px';
    quoteBtn.style.left = Math.round(left) + 'px';
  }
  document.addEventListener('selectionchange', function () { clearTimeout(quoteTimer); quoteTimer = setTimeout(checkSelection, 180); });
  window.addEventListener('scroll', function () { if (!quoteBtn.hidden) checkSelection(); }, { passive: true });
  quoteBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });   // не снимать выделение
  quoteBtn.addEventListener('click', function () {
    var topic = lastPath && lastPath.indexOf('/t/') === 0 ? lastPath.slice(3) : null;
    if (!topic || !quoteText) return hideQuote();
    var n = N.quote(topic, quoteText);
    var sel = window.getSelection(); if (sel) sel.removeAllRanges();
    hideQuote();
    if (!n) return toast(P('notes.quoteFail'));
    var area = $('#note-text');
    if (area) {
      area.value = n.text; area.dispatchEvent(new Event('input'));
      var st = $('#note-state'); if (st) st.textContent = noteState();
    }
    toast(P('notes.quoted'));
  });

  /* --- Поиск --- */
  var scoreOf = new WeakMap();
  function search(q) {
    var v = norm(q.trim());
    if (!v) return { topics: [], authors: [], terms: [], books: [] };
    var score = function (title, rest) {
      var t = norm(title);
      if (t.indexOf(v) === 0) return 3;
      if (t.indexOf(v) !== -1) return 2;
      return norm(rest).indexOf(v) !== -1 ? 1 : 0;
    };
    var rank = function (arr, f) {
      return arr.map(function (x) { return [f(x), x]; }).filter(function (p) { return p[0] > 0; })
        .sort(function (a, b) { return b[0] - a[0]; }).map(function (p) { scoreOf.set(p[1], p[0]); return p[1]; });
    };
    return {
      topics: rank(M.topics, function (t) { return score(t.title, t.lead + ' ' + t.body.join(' ') + ' ' + t.points.join(' ')); }),
      authors: rank(M.authors, function (a) { return score(a.name, a.lead + ' ' + a.schoolName + ' ' + a.ideas.join(' ')); }),
      terms: rank(M.glossary, function (g) { return score(g.term, g.def); }),
      books: rank(M.books, function (b) { return score(b.title, b.by + ' ' + b.note); })
    };
  }
  var hl = function (text, q) {
    var tx = esc(text), v = q.trim();
    if (!v) return tx;
    var re = new RegExp('(' + esc(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    return tx.replace(re, '<mark>$1</mark>');
  };
  var snippet = function (text, q) {
    var n = norm(text), i = n.indexOf(norm(q.trim()));
    if (i < 0) return text.slice(0, 160) + (text.length > 160 ? '…' : '');
    var s = Math.max(0, i - 60);
    return (s ? '…' : '') + text.slice(s, s + 180) + (s + 180 < text.length ? '…' : '');
  };

  function viewSearch(m, q) {
    var query = q.get('q') || '';
    var r = search(query);
    var n = r.topics.length + r.authors.length + r.terms.length + r.books.length;
    var group = function (key, items, fn) {
      return items.length ? '<section class="res-group"><h2>' + tt('search.' + key) + ' · ' + items.length + '</h2>' + items.map(fn).join('') + '</section>' : '';
    };
    $('#q').value = query;
    return {
      nav: '', sub: P('search.title'), title: P('search.title') + ': ' + query,
      html: '<div class="page">' + crumbs([home(), [P('search.title')]]) +
        head(tt('search.query', { q: esc(query) }), query ? esc(count(n, 'result')) : tt('search.typeQuery')) +
        (query && !n ? empty(tt('search.emptyTitle'), tt('search.emptyText'), '#/sections', tt('section.allSections')) : '') +
        group('topics', r.topics, function (t) {
          return '<a class="res" href="#/t/' + t.id + '"><b>' + hl(t.title, query) + '</b><p>' + esc(S[t.section].title) + ' · ' +
            hl(snippet(t.lead + ' ' + t.body.join(' '), query), query) + '</p></a>';
        }) +
        group('authors', r.authors, function (a) {
          return '<a class="res" href="#/a/' + a.id + '"><b>' + hl(a.name, query) + '</b><p>' + esc(years(a)) + ' · ' + hl(a.lead, query) + '</p></a>';
        }) +
        group('terms', r.terms, function (g) {
          return '<a class="res" href="#/t/' + g.topic + '"><b>' + hl(g.term, query) + '</b><p>' + hl(g.def, query) + '</p></a>';
        }) +
        group('books', r.books, function (b) {
          return '<a class="res" href="#/books?s=' + b.section + '"><b>' + hl(b.title, query) + '</b><p>' + esc(b.by) + ', ' + b.year + '</p></a>';
        }) + '</div>'
    };
  }

  /* --- Аккаунт --- */
  function field(id, type, labelKey, attrs, hintKey) {
    return '<label class="form-field" for="' + id + '"><span>' + tt(labelKey) + '</span>' +
      '<input id="' + id + '" name="' + id.replace(/^f-/, '') + '" type="' + type + '" ' + (attrs || '') + ' />' +
      (hintKey ? '<small>' + tt(hintKey) + '</small>' : '') + '</label>';
  }
  function errText(e) {
    var key = 'account.errors.' + e.message;
    return get(X.ui, key) ? P(key) : P('account.errors.server');
  }
  function bindForm(form, handler) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = $('button[type=submit]', form), out = $('.form-error', form), ok = $('.form-ok', form);
      var label = btn.innerHTML;
      out.textContent = ''; if (ok) ok.textContent = '';
      btn.disabled = true; btn.textContent = P('account.working');
      var data = {};
      $$('input', form).forEach(function (inp) { data[inp.name] = inp.type === 'checkbox' ? inp.checked : inp.value; });
      Promise.resolve(handler(data, form)).then(function (msg) {
        btn.disabled = false; btn.innerHTML = label;
        if (msg && ok) ok.textContent = msg;
      }, function (e) {
        btn.disabled = false; btn.innerHTML = label;
        out.textContent = errText(e);
      });
    });
  }
  function signedIn(res, msgKey) {
    auth.user = res.user;
    PSY.notes.connect(serverNotes());
    return api('POST', '/api/me/sync', localState()).then(function (st) {
      applyState(st);
      if (auth.user.lang && auth.user.lang !== lang && PSY.languages.indexOf(auth.user.lang) !== -1) setLang(auth.user.lang, true);
      else remote('PATCH', '/api/me', { lang: lang, theme: currentTheme() });
      renderShell();
      toast(P(msgKey, { name: auth.user.name }));
      render();
    });
  }

  function statGrid() {
    var bmCount = bm.t.length + bm.a.length + bm.g.length;
    var tKeys = Object.keys(scores).filter(function (k) { return M.tests[k]; });
    var avg = tKeys.length ? Math.round(tKeys.reduce(function (acc, k) { return acc + scores[k] / M.tests[k].length; }, 0) / tKeys.length * 100) : 0;
    return '<div class="stat-grid">' +
      '<div><b>' + readList.length + '</b><span>' + tt('account.stats.read') + '</span></div>' +
      '<div><b>' + bmCount + '</b><span>' + tt('account.stats.bookmarks') + '</span></div>' +
      '<div><b>' + PSY.notes.list().length + '</b><span>' + tt('account.stats.notes') + '</span></div>' +
      '<div><b>' + tKeys.length + '</b><span>' + tt('account.stats.tests') + '</span></div>' +
      '<div><b>' + avg + '%</b><span>' + tt('account.stats.avg') + '</span></div></div>';
  }
  function recentHtml(rows) {
    rows = rows.filter(function (r) { return S[r.section]; });
    return rows.length ? '<ul class="works">' + rows.map(function (r) {
      var d = new Date(r.taken_at).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
      return '<li class="recent-row"><a href="#/test/' + r.section + '">' + esc(S[r.section].title) + '</a><span>' + r.score + ' / ' + r.total + '</span><small>' + esc(d) + '</small></li>';
    }).join('') + '</ul>' : '<p class="muted">' + tt('account.noTests') + '</p>';
  }
  function userAva(cls) {
    if (auth.user && auth.user.avatar) return '<span class="' + cls + ' pic" aria-hidden="true"><img src="' + esc(auth.user.avatar) + '" alt="" /></span>';
    return '<span class="' + cls + '" aria-hidden="true">' + esc(userName()[0].toLocaleUpperCase(lang)) + '<i>.</i></span>';
  }
  function claudeAccount(base) {
    var recent = store.get('recent', []).map(function (r) { return { section: r.s, score: r.score, total: r.total, taken_at: r.at }; });
    base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) +
      '<div class="author-hero">' + userAva('ava big-ava') + '<div>' +
      '<div class="kicker">' + tt('account.claudeKicker') + '</div>' +
      head(tt('account.welcome', { name: esc(userName()) }), tt('account.claudeText')) +
      '<p class="sync-line"><span id="sync-status" class="sync ' + cloud.sync + '">' + (cloud.sync ? tt('account.sync.' + cloud.sync) : '') + '</span></p></div></div>' +
      statGrid() +
      '<div class="cols"><div>' +
      '<h2 class="h2">' + tt('account.recentTests') + '</h2><div class="recent">' + recentHtml(recent) + '</div>' +
      '</div><aside class="aside">' +
      '<section class="panel"><h4>' + tt('account.claudeHowTitle') + '</h4><p class="muted small">' + tt('account.claudeHow') + '</p></section>' +
      '<section class="panel danger"><h4>' + tt('account.claudeResetTitle') + '</h4><p class="muted small">' + tt('account.claudeResetText') + '</p>' +
      '<div class="btn-row"><button class="btn danger-btn" id="cloud-reset">' + tt('account.claudeReset') + '</button></div></section>' +
      '</aside></div></div>';
    base.after = function () {
      $('#cloud-reset').addEventListener('click', function () {
        if (!window.confirm(P('account.claudeResetConfirm'))) return;
        clearLocal(); store.set('recent', []);
        cloudSave(true);
        toast(P('account.claudeResetDone'));
        render(true);
      });
    };
    return base;
  }

  function viewAccount(m, q) {
    var base = { nav: 'account', sub: P('account.subtitle'), title: P('account.title') };
    if (auth.mode === 'claude-wait') {
      base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) + head(tt('account.title')) +
        '<p class="muted">' + tt('account.claudeLoading') + '</p></div>';
      return base;
    }
    if (auth.mode === 'claude-out') {
      base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) + head(tt('account.title')) +
        empty(tt('account.claudeOutTitle'), tt('account.claudeOutText'), '#/bookmarks', tt('nav.bookmarks')) + '</div>';
      return base;
    }
    if (auth.mode === 'claude') return claudeAccount(base);
    if (!auth.available) {
      base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) + head(tt('account.title')) +
        empty(tt('account.offlineTitle'), tt('account.offlineText'), '#/bookmarks', tt('nav.bookmarks')) + '</div>';
      return base;
    }
    if (!auth.user) {
      var tab = q.get('tab') === 'register' ? 'register' : 'login';
      var reg = tab === 'register';
      base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) +
        '<div class="auth"><div class="auth-art" aria-hidden="true"><img src="assets/img/head.webp" alt="" /></div><div class="auth-box">' +
        '<div class="pills tabs" role="tablist">' +
        '<a class="pill" role="tab" href="#/account" aria-current="' + !reg + '" aria-selected="' + !reg + '">' + tt('account.loginTab') + '</a>' +
        '<a class="pill" role="tab" href="#/account?tab=register" aria-current="' + reg + '" aria-selected="' + reg + '">' + tt('account.registerTab') + '</a></div>' +
        '<h1 class="auth-title">' + tt(reg ? 'account.registerTitle' : 'account.loginTitle') + '</h1><p class="muted">' + tt('account.pitch') + '</p>' +
        '<form id="auth-form" class="form" novalidate>' +
        (reg ? field('f-name', 'text', 'account.name', 'autocomplete="name" maxlength="60" required') : '') +
        field('f-email', 'email', 'account.email', 'autocomplete="email" inputmode="email" maxlength="254" required') +
        field('f-password', 'password', 'account.password', 'autocomplete="' + (reg ? 'new-password' : 'current-password') + '" minlength="8" maxlength="200" required', reg ? 'account.passwordHint' : null) +
        '<label class="check"><input type="checkbox" id="f-show" name="show" /> ' + tt('account.showPassword') + '</label>' +
        '<p class="form-error" role="alert"></p>' +
        '<button class="btn solid wide" type="submit">' + tt(reg ? 'account.register' : 'account.login') + ' ' + ic.arrow + '</button>' +
        '</form></div></div></div>';
      base.after = function () {
        var form = $('#auth-form');
        $('#f-show').addEventListener('change', function (e) { $('#f-password').type = e.target.checked ? 'text' : 'password'; });
        bindForm(form, function (d) {
          var path = reg ? '/api/auth/register' : '/api/auth/login';
          var body = reg ? { name: d.name.trim(), email: d.email.trim(), password: d.password } : { email: d.email.trim(), password: d.password };
          return api('POST', path, body).then(function (res) { return signedIn(res, 'account.welcome'); });
        });
        var first = $('input', form); if (first) first.focus({ preventScroll: true });
      };
      return base;
    }

    var u = auth.user;
    var since = new Date(u.created_at).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
    base.html = '<div class="page">' + crumbs([home(), [P('account.title')]]) +
      '<div class="author-hero"><span class="ava big-ava" aria-hidden="true">' + esc((u.name || '?')[0].toLocaleUpperCase(lang)) + '<i>.</i></span><div>' +
      '<div class="kicker">' + tt('account.since', { date: esc(since) }) + '</div>' +
      head(tt('account.welcome', { name: esc(u.name) }), esc(u.email)) +
      '<div class="btn-row"><button class="btn ghost" id="logout">' + ic.out + ' ' + tt('account.logout') + '</button></div></div></div>' +
      statGrid() +
      '<div class="cols"><div>' +
      '<h2 class="h2">' + tt('account.recentTests') + '</h2><div id="recent" class="recent"><p class="muted">' + tt('loading') + '</p></div>' +
      '</div><aside class="aside">' +
      '<section class="panel"><h4>' + tt('account.profile') + '</h4><form id="name-form" class="form">' +
      field('f-name', 'text', 'account.name', 'value="' + esc(u.name) + '" maxlength="60" required autocomplete="name"') +
      '<p class="form-error" role="alert"></p><p class="form-ok" role="status"></p>' +
      '<button class="btn" type="submit">' + tt('account.save') + '</button></form></section>' +
      '<section class="panel"><h4>' + tt('account.security') + '</h4><form id="pass-form" class="form">' +
      field('f-current', 'password', 'account.current', 'autocomplete="current-password" required') +
      field('f-next', 'password', 'account.newPassword', 'autocomplete="new-password" minlength="8" required', 'account.passwordHint') +
      '<p class="form-error" role="alert"></p><p class="form-ok" role="status"></p>' +
      '<button class="btn" type="submit">' + tt('account.changePassword') + '</button></form></section>' +
      '<section class="panel danger"><h4>' + tt('account.danger') + '</h4><p class="muted small">' + tt('account.dangerText') + '</p><form id="del-form" class="form">' +
      field('f-delpass', 'password', 'account.password', 'autocomplete="current-password" required') +
      '<p class="form-error" role="alert"></p>' +
      '<button class="btn danger-btn" type="submit">' + tt('account.delete') + '</button></form></section>' +
      '</aside></div></div>';
    base.after = function () {
      $('#logout').addEventListener('click', function () {
        api('POST', '/api/auth/logout').catch(function () {}).then(function () {
          auth.user = null; clearLocal(); PSY.notes.disconnect(true); renderShell(); toast(P('account.loggedOut')); render();
        });
      });
      bindForm($('#name-form'), function (d) {
        return api('PATCH', '/api/me', { name: d.name.trim() }).then(function (res) {
          auth.user = res.user; renderShell(); $('#view h1').textContent = P('account.welcome', { name: res.user.name });
          return P('account.saved');
        });
      });
      bindForm($('#pass-form'), function (d, form) {
        return api('POST', '/api/me/password', { current: d.current, next: d.next }).then(function () { form.reset(); return P('account.passwordChanged'); });
      });
      bindForm($('#del-form'), function (d) {
        return api('DELETE', '/api/me', { password: d.delpass }).then(function () {
          auth.user = null; clearLocal(); PSY.notes.disconnect(true); renderShell(); toast(P('account.deleted')); location.hash = '#/';
        });
      });
      var box = $('#recent');
      api('GET', '/api/me/tests').then(function (res) {
        if (!box.isConnected) return;
        box.innerHTML = recentHtml(res.results || []);
      }, function () { if (box.isConnected) box.innerHTML = '<p class="muted">' + tt('account.errors.network') + '</p>'; });
    };
    return base;
  }

  function notFound() {
    return {
      nav: '', sub: P('notFound.title'), title: P('notFound.title'),
      html: '<div class="page">' + empty(tt('notFound.title'), tt('notFound.text'), '#/', tt('notFound.toMap')) + '</div>'
    };
  }

  /* ================= router ================= */
  var routes = [
    [/^\/?$/, viewMap],
    [/^\/sections\/?$/, viewSections],
    [/^\/s\/([\w-]+)$/, viewSection],
    [/^\/t\/([\w-]+)$/, viewTopic],
    [/^\/authors\/?$/, viewAuthors],
    [/^\/a\/([\w-]+)$/, viewAuthor],
    [/^\/glossary\/?$/, viewGlossary],
    [/^\/tests\/?$/, viewTests],
    [/^\/test\/([\w-]+)$/, viewTest],
    [/^\/books\/?$/, viewBooks],
    [/^\/bookmarks\/?$/, viewBookmarks],
    [/^\/notes\/?$/, viewNotes],
    [/^\/notes\/(new|t_[\w-]+|n_[a-z0-9]+)$/, viewNote],
    [/^\/search\/?$/, viewSearch],
    [/^\/account\/?$/, viewAccount]
  ];
  var view = $('#view');
  var lastPath = null;

  function render(keepScroll) {
    if (!M) return;
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('?'), path = parts[0], qs = new URLSearchParams(parts[1] || '');
    var out = null;
    for (var i = 0; i < routes.length; i++) {
      var mm = path.match(routes[i][0]);
      if (mm) { out = routes[i][1](mm, qs); break; }
    }
    if (!out) out = notFound();
    var y = window.scrollY;
    view.innerHTML = out.html;
    $$('#nav a').forEach(function (a) {
      if (a.getAttribute('data-nav') === out.nav) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#subtitle').textContent = out.sub;
    document.title = out.title ? out.title + ' — ' + P('brand') : P('brandTitle');
    if (path !== '/search') $('#q').value = '';
    closeSuggest();
    if (keepScroll === true) window.scrollTo(0, y);
    else { window.scrollTo(0, 0); view.focus({ preventScroll: true }); }
    lastPath = path;
    if (out.after) out.after();
    document.dispatchEvent(new CustomEvent('psy:render', { detail: { path: path, topic: path.indexOf('/t/') === 0 ? path.slice(3) : null } }));
  }

  /* ================= shell (тексты вне страницы) ================= */
  function renderShell() {
    document.documentElement.lang = lang;
    $$('[data-t]').forEach(function (el) { el.textContent = P(el.getAttribute('data-t')); });
    $$('[data-t-ph]').forEach(function (el) { el.setAttribute('placeholder', P(el.getAttribute('data-t-ph'))); });
    $$('[data-t-aria]').forEach(function (el) { el.setAttribute('aria-label', P(el.getAttribute('data-t-aria'))); });
    $('#suggest').setAttribute('aria-label', P('searchLabel'));
    var md = $('meta[name="description"]'); if (md) md.setAttribute('content', P('metaDescription'));
    $$('#langs button').forEach(function (b) {
      var on = b.getAttribute('data-lang') === lang;
      b.setAttribute('aria-pressed', on);
      b.title = PSY.i18n[b.getAttribute('data-lang')] ? PSY.i18n[b.getAttribute('data-lang')].ui.langName : b.textContent;
    });
    // вход виден всегда: без сервера и без Claude страница аккаунта объясняет, как его включить
    var label = auth.user ? (auth.user.name ? auth.user.name.split(' ')[0] : P('nav.account')) : P('nav.login');
    var avaHtml = !auth.user ? ic.login
      : auth.user.avatar ? '<img src="' + esc(auth.user.avatar) + '" alt="" />'
        : '<b>' + esc(userName()[0].toLocaleUpperCase(lang)) + '</b>';
    $('#nav-account').hidden = false;
    $('#nav-account-label').textContent = label;
    $('#nav-ava').innerHTML = avaHtml;
    var top = $('#top-account');
    top.classList.toggle('in', !!auth.user);
    top.setAttribute('aria-label', auth.user ? P('nav.account') + ': ' + userName() : P('nav.login'));
    $('#top-account-label').textContent = label;
    $('#top-ava').innerHTML = avaHtml;
    updateThemeBtn();
    updateSideBtn();
  }

  function setLang(l, fromServer) {
    if (PSY.languages.indexOf(l) === -1) return;
    var btn = $('#langs [data-lang="' + l + '"]');
    if (btn) btn.classList.add('busy');
    loadLang(l).then(function () {
      lang = l; store.set('lang', l);
      build(); renderShell(); render(true); drawWires();
      document.dispatchEvent(new CustomEvent('psy:lang'));
      if (!fromServer) remote('PATCH', '/api/me', { lang: l });
    }, function () { toast(P('account.errors.network')); }).then(function () { if (btn) btn.classList.remove('busy'); });
  }

  /* ================= global events ================= */
  var toastEl = $('#toast'), toastTimer;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }

  window.addEventListener('hashchange', function () { render(); });
  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(drawWires, 80); });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-bm]');
    if (b) {
      var p = b.getAttribute('data-bm').split(':'), type = p[0], id = p.slice(1).join(':');
      var on = toggleBm(type, id);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      var label = $('span', b);
      if (label) label.textContent = P(on ? 'topic.bookmarked' : 'topic.bookmark');
      toast(P(on ? 'bookmarks.added' : 'bookmarks.removed'));
      return;
    }
    var r = e.target.closest('[data-read]');
    if (r) {
      var id2 = r.getAttribute('data-read'), nowRead = toggleRead(id2);
      if (nowRead) {
        var t = T[id2], list = topicsOf(t.section), nx = list[list.indexOf(t) + 1];
        toast(nx ? P('bookmarks.readNext', { t: nx.title }) : P('bookmarks.sectionDone'));
      }
      render(true);
      return;
    }
    var lb = e.target.closest('#langs [data-lang]');
    if (lb) { setLang(lb.getAttribute('data-lang')); return; }
    if (e.target.closest('#theme-btn')) setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    if (e.target.closest('#side-btn')) toggleSide();
  });

  /* ================= search box ================= */
  var qInput = $('#q'), sug = $('#suggest'), active = -1;
  function closeSuggest() { sug.classList.remove('open'); qInput.setAttribute('aria-expanded', 'false'); active = -1; }
  function openSuggest() {
    if (!M) return;
    var v = qInput.value;
    if (!v.trim()) return closeSuggest();
    var r = search(v);
    var items = [].concat(
      r.topics.slice(0, 5).map(function (t) { return ['#/t/' + t.id, t.title, 'topic', scoreOf.get(t)]; }),
      r.authors.slice(0, 4).map(function (a) { return ['#/a/' + a.id, a.name, 'author', scoreOf.get(a)]; }),
      r.terms.slice(0, 4).map(function (g) { return ['#/t/' + g.topic, g.term, 'term', scoreOf.get(g)]; })
    ).map(function (it, i) { it.push(i); return it; })
      .sort(function (a, b) { return (b[3] - a[3]) || (a[4] - b[4]); }).slice(0, 8);
    sug.innerHTML = (items.length ? items.map(function (it) {
      return '<a href="' + it[0] + '" role="option">' + hl(it[1], v) + '<em>' + tt('kind.' + it[2]) + '</em></a>';
    }).join('') : '<div class="empty">' + tt('searchNothing') + '</div>') +
      '<a class="all" href="#/search?q=' + encodeURIComponent(v) + '">' + tt('searchAll') + '</a>';
    sug.classList.add('open'); qInput.setAttribute('aria-expanded', 'true'); active = -1;
  }
  qInput.addEventListener('input', openSuggest);
  qInput.addEventListener('focus', openSuggest);
  qInput.addEventListener('keydown', function (e) {
    var links = $$('a', sug);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!links.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links.forEach(function (l, i) { l.classList.toggle('active', i === active); });
    } else if (e.key === 'Escape') { closeSuggest(); qInput.blur(); }
  });
  $('#search-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var links = $$('a', sug);
    if (active >= 0 && links[active]) { location.hash = links[active].getAttribute('href'); }
    else if (qInput.value.trim()) { location.hash = '#/search?q=' + encodeURIComponent(qInput.value.trim()); }
    closeSuggest(); qInput.blur();
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.search-wrap')) closeSuggest(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); qInput.focus(); }
  });

  /* ================= мост для кота-ассистента (assets/js/cat.js) ================= */
  PSY.app = {
    model: function () { return M; },
    lang: function () { return lang; },
    ui: function () { return X.ui; },
    tt: tt, P: P, esc: esc, norm: norm, count: count, years: years,
    isRead: isRead,
    readCount: function () { return readList.length; },
    auth: function () { return { available: auth.available, user: auth.user, cat: auth.cat, mode: auth.mode }; },
    api: api,
    search: search
  };

  /* ================= boot ================= */
  detectServer().then(function () {
    return loadLang(lang).catch(function (e) {
      if (lang === 'ru') throw e;
      lang = 'ru';               // язык не загрузился — показываем русскую версию
      return loadLang(lang);
    });
  }).then(function () {
    claudeConnect();   // внутри Claude: вход через аккаунт Claude (ответ придёт позже)
    build(); renderShell(); render();
    document.dispatchEvent(new CustomEvent('psy:ready'));
  }, function (e) {
    view.innerHTML = '<div class="page"><div class="empty-state"><h3>Не удалось загрузить данные / Не вдалося завантажити дані / Failed to load data</h3><p>' + esc(e.message) + '</p></div></div>';
  });
})();
