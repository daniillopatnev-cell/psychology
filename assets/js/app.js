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
  var norm = function (s) { return String(s).toLowerCase().replace(/ё/g, 'е'); };
  var index = function (arr) { var m = {}; arr.forEach(function (x) { m[x.id] = x; }); return m; };
  var uniq = function (arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); };
  var plural = function (n, f) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return f[2];
    if (b > 1 && b < 5) return f[1];
    if (b === 1) return f[0];
    return f[2];
  };

  var S = index(PSY.sections), T = index(PSY.topics), A = index(PSY.authors), G = index(PSY.glossary);
  var B = PSY.branches;

  var topicsOf = function (sid) { return PSY.topics.filter(function (t) { return t.section === sid; }); };
  var termsOf = function (tid) { return PSY.glossary.filter(function (g) { return g.topic === tid; }); };
  var topicsByAuthor = function (aid) { return PSY.topics.filter(function (t) { return t.authors.indexOf(aid) !== -1; }); };
  var authorsOfSection = function (sid) {
    return uniq([].concat.apply([], topicsOf(sid).map(function (t) { return t.authors; }))).map(function (id) { return A[id]; });
  };
  var minutes = function (t) {
    var words = (t.lead + ' ' + t.body.join(' ') + ' ' + t.points.join(' ')).split(/\s+/).length;
    return Math.max(2, Math.round(words / 160));
  };
  var surname = function (a) { var p = a.name.split(' '); return p[p.length - 1]; };
  var ava = function (a, cls) {
    return '<span class="ava ' + (cls || '') + '" aria-hidden="true">' + esc(surname(a)[0]) + '<i>.</i></span>';
  };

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

  var isBm = function (type, id) { return bm[type].indexOf(id) !== -1; };
  var toggleBm = function (type, id) {
    var i = bm[type].indexOf(id);
    if (i === -1) bm[type].unshift(id); else bm[type].splice(i, 1);
    store.set('bm', bm);
    return i === -1;
  };
  var isRead = function (id) { return readList.indexOf(id) !== -1; };
  var toggleRead = function (id) {
    var i = readList.indexOf(id);
    if (i === -1) readList.push(id); else readList.splice(i, 1);
    store.set('read', readList);
    return i === -1;
  };
  var readIn = function (sid) { return topicsOf(sid).filter(function (t) { return isRead(t.id); }).length; };

  /* ================= icons ================= */
  var ic = {
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    mark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v16l-5-4-5 4z"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/></svg>',
    retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>'
  };

  var crumbs = function (items) {
    return '<nav class="crumbs" aria-label="Навигационная цепочка">' + items.map(function (it, i) {
      var sep = i ? '<span aria-hidden="true">/</span>' : '';
      return sep + (it[1] ? '<a href="' + it[1] + '">' + esc(it[0]) + '</a>' : '<span aria-current="page">' + esc(it[0]) + '</span>');
    }).join('') + '</nav>';
  };
  var bmBtn = function (type, id, label) {
    var on = isBm(type, id);
    return '<button class="btn ghost' + (on ? ' on' : '') + '" data-bm="' + type + ':' + esc(id) + '" aria-pressed="' + on + '">' +
      ic.mark + '<span>' + (on ? 'В закладках' : (label || 'В закладки')) + '</span></button>';
  };
  var person = function (a) {
    return '<a class="person" href="#/a/' + a.id + '">' + ava(a) + '<span><b>' + esc(a.name) + '</b><span>' + esc(a.years) + '</span></span></a>';
  };
  var empty = function (title, text, href, cta) {
    return '<div class="empty-state"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
      (href ? '<a class="btn" href="' + href + '">' + esc(cta) + ' ' + ic.arrow + '</a>' : '') + '</div>';
  };

  /* ================= views ================= */

  /* --- Карта --- */
  function viewMap() {
    var leaf = function (s, i) {
      var n = topicsOf(s.id).length, soon = s.status === 'soon';
      var count = soon ? 'скоро' : (i === 0 ? n + ' ' + plural(n, ['тема', 'темы', 'тем']) : n);
      var title = s.popular ? '<span><span class="accent-dot" aria-label="популярное"></span>' + esc(s.title) + '</span>' : esc(s.title);
      return '<a class="leaf' + (soon ? ' soon' : '') + '" href="#/s/' + s.id + '" style="animation-delay:' + (0.05 * (i + 1)).toFixed(2) + 's">' +
        title + ' <em>' + count + '</em></a>';
    };
    var branch = function (bid, side) {
      var b = B[bid];
      return '<div class="branch ' + side + '">' +
        '<a class="hub" href="#/sections?b=' + bid + '" id="hub-' + bid + '">' +
        '<img src="' + b.img + '" alt="" />' +
        '<div><b class="serif">' + esc(b.title) + '</b><span>' + esc(b.sub) + '</span></div></a>' +
        PSY.sections.filter(function (s) { return s.branch === bid; }).map(leaf).join('') +
        '</div>';
    };
    var last = store.get('last', null);
    var cont = last && T[last] ? '<div class="continue"><a href="#/t/' + last + '">Продолжить: <b>' + esc(T[last].title) + '</b> ' +
      '<span>· прочитано ' + readList.length + ' из ' + PSY.topics.length + '</span></a></div>' : '';

    return {
      nav: 'map',
      sub: 'Карта психологии — выбери ветку и начни читать',
      html: '<section class="map" id="map" aria-label="Карта разделов психологии">' +
        '<svg id="wires" aria-hidden="true"></svg>' +
        '<a class="root" href="#/sections" id="root"><img src="assets/img/brain.webp" alt="" />' +
        '<h1 class="serif">Психология</h1><small>наука о психике и поведении</small></a>' +
        '<div class="tree">' + branch('fund', 'left') + branch('applied', 'right') + '</div>' +
        '<div class="legend"><span><i></i>раздел открыт</span><span><i class="d"></i>в работе</span>' +
        '<span><span class="accent-dot"></span>популярное на этой неделе</span></div>' + cont +
        '</section>',
      after: function () {
        drawWires();
        setTimeout(drawWires, 650);
        var img = $('#root img');
        if (img && !img.complete) img.addEventListener('load', drawWires);
      }
    };
  }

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
      '<div class="meta"><span class="tag">' + esc(B[s.branch].title) + '</span>' +
      (s.popular ? '<span><span class="accent-dot"></span>популярное</span>' : '') +
      (soon ? '<span>в работе</span>' : '') + '</div>' +
      '<h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p>' +
      (soon ? '<div class="meta"><span>' + s.planned.length + ' ' + plural(s.planned.length, ['тема', 'темы', 'тем']) + ' в плане</span><span>скоро</span></div>'
        : '<div class="progress" aria-hidden="true"><i style="width:' + (n ? Math.round(r / n * 100) : 0) + '%"></i></div>' +
          '<div class="meta"><span>' + n + ' ' + plural(n, ['тема', 'темы', 'тем']) + '</span><span>прочитано ' + r + ' / ' + n + '</span></div>') +
      '</a>';
  }

  function viewSections(m, q) {
    var only = q.get('b');
    var tabs = '<div class="pills" role="group" aria-label="Ветка">' +
      [['', 'Все'], ['fund', 'Фундаментальная'], ['applied', 'Прикладная']].map(function (p) {
        var cur = (only || '') === p[0];
        return '<a class="pill" href="#/sections' + (p[0] ? '?b=' + p[0] : '') + '" aria-current="' + cur + '">' + p[1] + '</a>';
      }).join('') + '</div>';
    var blocks = ['fund', 'applied'].filter(function (b) { return !only || only === b; }).map(function (bid) {
      var b = B[bid];
      return '<section class="branch-block"><div class="branch-title"><img src="' + b.img + '" alt="" />' +
        '<div><h2>' + esc(b.title) + '</h2><span>' + esc(b.desc) + '</span></div></div>' +
        '<div class="grid">' + PSY.sections.filter(function (s) { return s.branch === bid; }).map(sectionCard).join('') + '</div></section>';
    }).join('');
    var openN = PSY.sections.filter(function (s) { return s.status === 'open'; }).length;
    return {
      nav: 'sections', sub: 'Все разделы психологии', title: 'Разделы',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Разделы']]) +
        '<div class="page-head"><div><h1>Разделы</h1><p>' + openN + ' открытых разделов и ' + PSY.topics.length +
        ' тем. Начни с любого — внутри каждого статьи, авторы, термины и тест.</p></div>' + tabs + '</div>' +
        blocks + '</div>'
    };
  }

  /* --- Раздел --- */
  function viewSection(m) {
    var s = S[m[1]];
    if (!s) return notFound();
    var b = B[s.branch], list = topicsOf(s.id), soon = s.status === 'soon';
    var r = readIn(s.id), mins = list.reduce(function (acc, t) { return acc + minutes(t); }, 0);
    var firstUnread = list.filter(function (t) { return !isRead(t.id); })[0] || list[0];
    var secAuthors = authorsOfSection(s.id);

    var hero = '<div class="sec-hero"><div>' +
      '<div class="kicker">' + esc(b.title) + ' · ' + esc(b.sub) + (s.popular ? ' · <span><span class="accent-dot"></span>популярное</span>' : '') + '</div>' +
      '<div class="page-head" style="margin:0"><div><h1>' + esc(s.title) + '</h1><p>' + esc(s.desc) + '</p></div></div>' +
      (soon ? '' :
        '<div class="stats"><span><b>' + list.length + '</b>' + plural(list.length, ['тема', 'темы', 'тем']) + '</span>' +
        '<span><b>~' + mins + '</b>' + plural(mins, ['минута', 'минуты', 'минут']) + ' чтения</span><span><b>' + r + '</b>прочитано</span>' +
        '<span><b>' + secAuthors.length + '</b>' + plural(secAuthors.length, ['автор', 'автора', 'авторов']) + '</span></div>' +
        '<div class="progress" style="max-width:420px;margin-bottom:24px"><i style="width:' + Math.round(r / list.length * 100) + '%"></i></div>' +
        '<div class="btn-row"><a class="btn solid" href="#/t/' + firstUnread.id + '">' + (r ? 'Продолжить' : 'Начать с первой темы') + ' ' + ic.arrow + '</a>' +
        (PSY.tests[s.id] ? '<a class="btn" href="#/test/' + s.id + '">' + ic.quiz + ' Пройти тест</a>' : '') + '</div>') +
      '</div><div class="art"><img src="' + b.img + '" alt="" /></div></div>';

    var body;
    if (soon) {
      body = '<div class="cols"><div><p class="kicker">Что будет в разделе</p><ol class="tlist planned">' +
        s.planned.map(function (p, i) {
          return '<li><a href="#" tabindex="-1"><span class="n">' + (i + 1) + '</span><div><h3>' + esc(p) + '</h3><p>скоро</p></div><span></span></a></li>';
        }).join('') + '</ol></div><aside class="aside"><section>' +
        empty('Раздел в работе', 'Пока он готовится, загляни в соседние разделы — многие темы и авторы пересекаются.', '#/sections', 'Все разделы') +
        '</section></aside></div>';
    } else {
      body = '<div class="cols"><div><ol class="tlist">' + list.map(function (t, i) {
        return '<li><a href="#/t/' + t.id + '" class="' + (isRead(t.id) ? 'read' : '') + '">' +
          '<span class="n">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<div><h3>' + esc(t.title) + '</h3><p>' + esc(t.lead) + '</p></div>' +
          '<span class="st" title="' + (isRead(t.id) ? 'Прочитано' : 'Не прочитано') + '">' + (isRead(t.id) ? ic.check : '') + '</span></a></li>';
      }).join('') + '</ol></div>' +
        '<aside class="aside"><section><h4>Ключевые авторы</h4><div class="people">' +
        secAuthors.slice(0, 8).map(person).join('') + '</div>' +
        (secAuthors.length > 8 ? '<p style="margin-top:10px;font-size:13px"><a href="#/authors">и ещё ' + (secAuthors.length - 8) + ' — все авторы →</a></p>' : '') +
        '</section>' +
        '<section><h4>Книги по разделу</h4><ul class="mini-list">' +
        PSY.books.filter(function (bk) { return bk.section === s.id; }).map(function (bk) {
          return '<li><a href="#/books?s=' + s.id + '"><i>' + bk.year + '</i>' + esc(bk.title) + '</a></li>';
        }).join('') + '</ul></section></aside></div>';
    }

    return {
      nav: 'sections', sub: b.title + ' / ' + s.title, title: s.title,
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Разделы', '#/sections'], [s.title]]) + hero + body + '</div>'
    };
  }

  /* --- Тема --- */
  function viewTopic(m) {
    var t = T[m[1]];
    if (!t) return notFound();
    var s = S[t.section], list = topicsOf(s.id), i = list.indexOf(t);
    var prev = list[i - 1], next = list[i + 1];
    var terms = termsOf(t.id);
    var authors = t.authors.map(function (id) { return A[id]; });
    store.set('last', t.id);

    var related = PSY.topics.filter(function (x) {
      return x !== t && x.authors.some(function (a) { return t.authors.indexOf(a) !== -1; });
    }).slice(0, 6);

    var read = isRead(t.id);
    var article = '<article class="article">' +
      '<div class="kicker"><a href="#/s/' + s.id + '" style="text-decoration:none">' + esc(s.title) + '</a> · тема ' + (i + 1) + ' из ' + list.length + '</div>' +
      '<h1>' + esc(t.title) + '</h1><p class="lead">' + esc(t.lead) + '</p>' +
      '<div class="meta-row"><span>~' + minutes(t) + ' мин чтения</span>' +
      (authors.length ? '<span>' + authors.map(function (a) { return '<a href="#/a/' + a.id + '">' + esc(a.name) + '</a>'; }).join(', ') + '</span>' : '') +
      '</div>' +
      '<div class="prose">' + t.body.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
      '<div class="key"><h2>Главное</h2><ol>' + t.points.map(function (p) { return '<li><span>' + esc(p) + '</span></li>'; }).join('') + '</ol></div>' +
      '<div class="btn-row"><button class="btn' + (read ? ' on' : ' solid') + '" data-read="' + t.id + '" aria-pressed="' + read + '">' + ic.check +
      '<span>' + (read ? 'Прочитано' : 'Отметить как прочитанное') + '</span></button>' + bmBtn('t', t.id) + '</div>' +
      '<nav class="pager" aria-label="Соседние темы">' +
      (prev ? '<a href="#/t/' + prev.id + '"><small>← Предыдущая</small><b>' + esc(prev.title) + '</b></a>' : '') +
      (next ? '<a class="next" href="#/t/' + next.id + '"><small>Следующая →</small><b>' + esc(next.title) + '</b></a>'
        : (PSY.tests[s.id] ? '<a class="next" href="#/test/' + s.id + '"><small>Раздел пройден →</small><b>Проверь себя: тест</b></a>' : '')) +
      '</nav></article>';

    var aside = '<aside class="aside"><div class="sticky">' +
      (authors.length ? '<section><h4>Авторы</h4><div class="people">' + authors.map(person).join('') + '</div></section>' : '') +
      (terms.length ? '<section><h4>Термины</h4><div class="terms">' + terms.map(function (g) {
        return '<div class="term-mini"><b>' + esc(g.term) + '</b>' + esc(g.def) + '</div>';
      }).join('') + '</div></section>' : '') +
      '<section><h4>В разделе «' + esc(s.title) + '»</h4><ul class="mini-list">' + list.map(function (x, j) {
        return '<li><a href="#/t/' + x.id + '"' + (x === t ? ' aria-current="page"' : '') + '><i>' + (isRead(x.id) ? '✓' : j + 1) + '</i>' + esc(x.title) + '</a></li>';
      }).join('') + '</ul></section></div></aside>';

    var rel = related.length ? '<section class="related"><h2>Связанные темы</h2><div class="rgrid">' + related.map(function (x) {
      return '<a class="rcard" href="#/t/' + x.id + '">' + esc(x.title) + ' <em>' + esc(S[x.section].title) + '</em></a>';
    }).join('') + '</div></section>' : '';

    return {
      nav: 'sections', sub: s.title + ' / ' + t.title, title: t.title,
      html: '<div class="page">' + crumbs([['Карта', '#/'], [s.title, '#/s/' + s.id], [t.title]]) +
        '<div class="cols">' + article + aside + '</div>' + rel + '</div>'
    };
  }

  /* --- Авторы --- */
  function viewAuthors(m, q) {
    var school = q.get('school') || '', sort = q.get('sort') || 'time';
    var schools = uniq(PSY.authors.map(function (a) { return a.school; })).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
    var yearOf = function (a) { var mm = a.years.match(/\d{4}/); return mm ? +mm[0] : 0; };
    var list = PSY.authors.filter(function (a) { return !school || a.school === school; }).slice();
    list.sort(sort === 'abc' ? function (a, b) { return surname(a).localeCompare(surname(b), 'ru'); } : function (a, b) { return yearOf(a) - yearOf(b); });
    var link = function (sc, so) {
      var p = []; if (sc) p.push('school=' + encodeURIComponent(sc)); if (so && so !== 'time') p.push('sort=' + so);
      return '#/authors' + (p.length ? '?' + p.join('&') : '');
    };

    return {
      nav: 'authors', sub: 'Люди, которые создали психологию', title: 'Авторы',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Авторы']]) +
        '<div class="page-head"><div><h1>Авторы</h1><p>' + PSY.authors.length + ' исследователей — от Вундта до наших дней. ' +
        'Короткие биографии, главные идеи и книги.</p></div>' +
        '<div class="pills"><a class="pill" href="' + link(school, 'time') + '" aria-current="' + (sort !== 'abc') + '">по времени</a>' +
        '<a class="pill" href="' + link(school, 'abc') + '" aria-current="' + (sort === 'abc') + '">по алфавиту</a></div></div>' +
        '<div class="toolbar"><label class="field">' + ic.search + '<span class="sr-only">Фильтр по имени</span>' +
        '<input id="author-filter" type="search" placeholder="Имя или идея…" /></label></div>' +
        '<div class="pills" style="margin-bottom:28px"><a class="pill" href="' + link('', sort) + '" aria-current="' + (!school) + '">Все направления</a>' +
        schools.map(function (sc) { return '<a class="pill" href="' + link(sc, sort) + '" aria-current="' + (school === sc) + '">' + esc(sc) + '</a>'; }).join('') + '</div>' +
        '<div class="agrid" id="agrid">' + list.map(function (a) {
          var hay = norm(a.name + ' ' + a.school + ' ' + a.lead + ' ' + a.ideas.join(' '));
          return '<a class="acard" href="#/a/' + a.id + '" data-hay="' + esc(hay) + '"><div class="top-line">' + ava(a) +
            '<div><h3>' + esc(a.name) + '</h3><div class="yrs">' + esc(a.years) + ' · ' + esc(a.country) + '</div></div></div>' +
            '<p>' + esc(a.lead) + '</p><div><span class="tag">' + esc(a.school) + '</span></div></a>';
        }).join('') + '</div><div id="a-empty" hidden>' + empty('Никого не нашли', 'Попробуй другое имя или сбрось фильтр.') + '</div></div>',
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
    var books = PSY.books.filter(function (b) { return b.author === a.id; });
    var same = PSY.authors.filter(function (x) { return x !== a && x.school === a.school; });

    return {
      nav: 'authors', sub: 'Авторы / ' + a.name, title: a.name,
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Авторы', '#/authors'], [a.name]]) +
        '<div class="author-hero">' + ava(a) + '<div><div class="kicker">' + esc(a.school) + '</div>' +
        '<div class="page-head" style="margin:0"><div><h1>' + esc(a.name) + '</h1><p>' + esc(a.lead) + '</p></div></div>' +
        '<div class="facts"><span class="pill">' + esc(a.years) + '</span><span class="pill">' + esc(a.country) + '</span>' +
        '<a class="pill" href="#/authors?school=' + encodeURIComponent(a.school) + '">' + esc(a.school) + '</a></div>' +
        '<div class="btn-row" style="margin-top:20px">' + bmBtn('a', a.id) + '</div></div></div>' +
        '<div class="cols"><div class="article"><div class="prose">' + a.bio.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
        '<h2 class="h2">Главные идеи</h2><ul class="list-ideas">' + a.ideas.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        '<h2 class="h2">Основные работы</h2><ul class="works">' + a.works.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        (books.length ? '<h2 class="h2">Почитать на сайте в разделе «Книги»</h2><ul class="works">' + books.map(function (b) {
          return '<li><a href="#/books?s=' + b.section + '">' + esc(b.title) + '</a> — ' + esc(b.note) + '</li>';
        }).join('') + '</ul>' : '') +
        '</div><aside class="aside"><div class="sticky">' +
        (topics.length ? '<section><h4>Темы, где упоминается</h4><ul class="mini-list">' + topics.map(function (t) {
          return '<li><a href="#/t/' + t.id + '"><i>' + (isRead(t.id) ? '✓' : '·') + '</i>' + esc(t.title) + '</a></li>';
        }).join('') + '</ul></section>' : '') +
        (same.length ? '<section><h4>То же направление</h4><div class="people">' + same.slice(0, 5).map(person).join('') + '</div></section>' : '') +
        '</div></aside></div></div>'
    };
  }

  /* --- Словарь --- */
  function viewGlossary() {
    var sorted = PSY.glossary.slice().sort(function (a, b) { return a.term.localeCompare(b.term, 'ru'); });
    var groups = {};
    sorted.forEach(function (g) { var l = g.term[0].toUpperCase(); (groups[l] = groups[l] || []).push(g); });
    var alphabet = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ'.split('');
    var item = function (g) {
      var on = isBm('g', g.id);
      return '<div class="gl-item" data-hay="' + esc(norm(g.term + ' ' + g.def)) + '"><div><h3>' + esc(g.term) + '</h3><p>' + esc(g.def) + '</p>' +
        (T[g.topic] ? '<a class="more" href="#/t/' + g.topic + '">Подробнее: ' + esc(T[g.topic].title) + ' →</a>' : '') + '</div>' +
        '<button class="icon-btn' + (on ? ' on' : '') + '" data-bm="g:' + esc(g.id) + '" aria-pressed="' + on + '" aria-label="Закладка: ' + esc(g.term) + '">' + ic.mark + '</button></div>';
    };
    return {
      nav: 'glossary', sub: 'Словарь психологических терминов', title: 'Словарь',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Словарь']]) +
        '<div class="page-head"><div><h1>Словарь</h1><p>' + PSY.glossary.length + ' ' + plural(PSY.glossary.length, ['термин', 'термина', 'терминов']) +
        ' простыми словами. У каждого — ссылка на тему, где он разобран подробно.</p></div>' +
        '<label class="field">' + ic.search + '<span class="sr-only">Найти термин</span><input id="gl-filter" type="search" placeholder="Найти термин…" /></label></div>' +
        '<div class="letters" aria-label="Алфавит">' + alphabet.map(function (l) {
          return '<button data-letter="' + l + '"' + (groups[l] ? '' : ' disabled') + '>' + l + '</button>';
        }).join('') + '</div>' +
        '<div id="gl">' + Object.keys(groups).map(function (l) {
          return '<section class="gl-group" id="gl-' + l + '"><h2>' + l + '</h2><div>' + groups[l].map(item).join('') + '</div></section>';
        }).join('') + '</div><div id="gl-empty" hidden>' + empty('Термин не найден', 'Попробуй другое слово — или поищи по всему сайту в строке сверху.') + '</div></div>',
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
            var el = $('#gl-' + btn.getAttribute('data-letter'));
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
      }
    };
  }

  /* --- Тесты --- */
  function viewTests() {
    var ids = Object.keys(PSY.tests);
    var done = ids.filter(function (id) { return scores[id] != null; }).length;
    return {
      nav: 'tests', sub: 'Проверь, что запомнилось', title: 'Тесты',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Тесты']]) +
        '<div class="page-head"><div><h1>Тесты</h1><p>Короткие тесты по каждому разделу. Вспоминать полезнее, чем перечитывать, — ' +
        'это <a href="#/t/retrieval-practice">эффект тестирования</a>. Пройдено: ' + done + ' из ' + ids.length + '.</p></div></div>' +
        '<div class="grid">' + ids.map(function (id) {
          var s = S[id], n = PSY.tests[id].length, best = scores[id];
          return '<a class="card" href="#/test/' + id + '"><div class="meta"><span class="tag">' + esc(B[s.branch].title) + '</span>' +
            (best != null ? '<span>лучший результат: ' + best + ' / ' + n + '</span>' : '<span>не пройден</span>') + '</div>' +
            '<h3>' + esc(s.title) + '</h3><p>' + n + ' ' + plural(n, ['вопрос', 'вопроса', 'вопросов']) + ' по темам раздела.</p>' +
            '<div class="progress" aria-hidden="true"><i style="width:' + (best != null ? Math.round(best / n * 100) : 0) + '%"></i></div>' +
            '<div class="meta"><span>' + (best != null ? 'пройти ещё раз' : 'начать') + '</span>' + '<span>→</span></div></a>';
        }).join('') + '</div></div>'
    };
  }

  function viewTest(m) {
    var s = S[m[1]], qs = PSY.tests[m[1]];
    if (!s || !qs) return notFound();
    return {
      nav: 'tests', sub: 'Тест / ' + s.title, title: 'Тест: ' + s.title,
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Тесты', '#/tests'], [s.title]]) + '<div class="quiz" id="quiz"></div></div>',
      after: function () { runQuiz($('#quiz'), s, qs); }
    };
  }

  function shuffle(a) {
    for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)), t = a[k]; a[k] = a[j]; a[j] = t; }
    return a;
  }
  function runQuiz(root, s, source) {
    var i = 0, right = 0, letters = 'АБВГД', qs;
    function prepare() {
      qs = source.map(function (q) {
        var order = shuffle(q.o.map(function (_, k) { return k; }));
        return { q: q.q, e: q.e, o: order.map(function (k) { return q.o[k]; }), a: order.indexOf(q.a) };
      });
    }
    prepare();
    function render() {
      if (i >= qs.length) return finish();
      var q = qs[i];
      root.innerHTML = '<div class="quiz-top"><span>' + esc(s.title) + '</span><span>Вопрос ' + (i + 1) + ' из ' + qs.length + '</span></div>' +
        '<div class="progress"><i style="width:' + Math.round(i / qs.length * 100) + '%"></i></div>' +
        '<h2>' + esc(q.q) + '</h2><div class="options">' + q.o.map(function (o, j) {
          return '<button class="opt" data-j="' + j + '"><span>' + letters[j] + '</span>' + esc(o) + '</button>';
        }).join('') + '</div><div id="after"></div>';
      $$('.opt', root).forEach(function (btn) {
        btn.addEventListener('click', function () { answer(+btn.getAttribute('data-j')); });
      });
      var h = $('h2', root); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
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
      $('#after', root).innerHTML = '<div class="explain" role="status"><b>' + (ok ? 'Верно!' : 'Не совсем.') + '</b>' + esc(q.e) + '</div>' +
        '<div class="quiz-actions"><button class="btn solid" id="next">' + (i + 1 < qs.length ? 'Дальше' : 'Результат') + ' ' + ic.arrow + '</button></div>';
      var nb = $('#next', root);
      nb.focus();
      nb.addEventListener('click', function () { i++; render(); });
    }
    function finish() {
      var best = scores[s.id];
      if (best == null || right > best) { scores[s.id] = right; store.set('tests', scores); }
      var ratio = right / qs.length;
      var verdict = ratio === 1 ? 'Безупречно. Можно браться за следующий раздел.'
        : ratio >= 0.7 ? 'Хороший результат. Пара тем стоит того, чтобы к ним вернуться.'
          : ratio >= 0.4 ? 'Неплохое начало. Перечитай раздел и попробуй ещё раз через пару дней.'
            : 'Самое время почитать раздел — потом результат будет совсем другим.';
      root.innerHTML = '<div class="result"><div class="kicker" style="justify-content:center">' + esc(s.title) + '</div>' +
        '<div class="score">' + right + '<span style="color:var(--graphite)">/' + qs.length + '</span></div>' +
        '<p>' + verdict + '</p><div class="btn-row">' +
        '<button class="btn" id="retry">' + ic.retry + ' Ещё раз</button>' +
        '<a class="btn solid" href="#/s/' + s.id + '">К разделу ' + ic.arrow + '</a>' +
        '<a class="btn ghost" href="#/tests">Все тесты</a></div></div>';
      $('#retry', root).addEventListener('click', function () { i = 0; right = 0; prepare(); render(); });
    }
    render();
  }

  /* --- Книги --- */
  var LEVELS = { start: 'Для начала', deep: 'Углубиться', textbook: 'Учебник' };
  function viewBooks(m, q) {
    var lvl = q.get('level') || '', sec = q.get('s') || '';
    var link = function (l, s) {
      var p = []; if (l) p.push('level=' + l); if (s) p.push('s=' + s);
      return '#/books' + (p.length ? '?' + p.join('&') : '');
    };
    var list = PSY.books.filter(function (b) { return (!lvl || b.level === lvl) && (!sec || b.section === sec); })
      .sort(function (a, b) { return a.year - b.year; });
    var secs = PSY.sections.filter(function (s) { return PSY.books.some(function (b) { return b.section === s.id; }); });
    return {
      nav: 'books', sub: 'Что почитать', title: 'Книги',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Книги']]) +
        '<div class="page-head"><div><h1>Книги</h1><p>Классика, учебники и хорошие научно-популярные книги — от простого к сложному.</p></div></div>' +
        '<div class="filters"><div class="filter-group"><span>Уровень</span><div class="pills">' +
        [['', 'Все']].concat(Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k]]; })).map(function (p) {
          return '<a class="pill" href="' + link(p[0], sec) + '" aria-current="' + (lvl === p[0]) + '">' + p[1] + '</a>';
        }).join('') + '</div></div>' +
        '<div class="filter-group"><span>Раздел</span><div class="pills"><a class="pill" href="' + link(lvl, '') + '" aria-current="' + (!sec) + '">Все</a>' +
        secs.map(function (s) { return '<a class="pill" href="' + link(lvl, s.id) + '" aria-current="' + (sec === s.id) + '">' + esc(s.title) + '</a>'; }).join('') +
        '</div></div></div>' +
        (list.length ? '<ul class="blist">' + list.map(function (b) {
          var by = b.author && A[b.author] ? '<a href="#/a/' + b.author + '">' + esc(b.by) + '</a>' : esc(b.by);
          return '<li><span class="yr">' + b.year + '</span><div><h3>' + esc(b.title) + '</h3><div class="by">' + by +
            ' · <a href="#/s/' + b.section + '">' + esc(S[b.section].title) + '</a></div><p>' + esc(b.note) + '</p></div>' +
            '<span class="tag">' + LEVELS[b.level] + '</span></li>';
        }).join('') + '</ul>' : empty('Ничего не найдено', 'Сбрось один из фильтров.', '#/books', 'Все книги')) + '</div>'
    };
  }

  /* --- Закладки --- */
  function viewBookmarks() {
    var ts = bm.t.map(function (id) { return T[id]; }).filter(Boolean);
    var as = bm.a.map(function (id) { return A[id]; }).filter(Boolean);
    var gs = bm.g.map(function (id) { return G[id]; }).filter(Boolean);
    var reads = readList.map(function (id) { return T[id]; }).filter(Boolean);
    var total = ts.length + as.length + gs.length;

    var body = !total && !reads.length
      ? empty('Пока пусто', 'Сохраняй темы, авторов и термины кнопкой «В закладки» — они появятся здесь. Отметки о прочитанном тоже собираются тут.', '#/', 'Открыть карту')
      : (ts.length ? '<section class="res-group"><h2>Темы · ' + ts.length + '</h2>' + ts.map(function (t) {
        return '<a class="res" href="#/t/' + t.id + '"><b>' + esc(t.title) + '</b><p>' + esc(S[t.section].title) + ' · ' + esc(t.lead) + '</p></a>';
      }).join('') + '</section>' : '') +
      (as.length ? '<section class="res-group"><h2>Авторы · ' + as.length + '</h2><div class="people" style="max-width:420px">' + as.map(person).join('') + '</div></section>' : '') +
      (gs.length ? '<section class="res-group"><h2>Термины · ' + gs.length + '</h2>' + gs.map(function (g) {
        return '<a class="res" href="#/t/' + g.topic + '"><b>' + esc(g.term) + '</b><p>' + esc(g.def) + '</p></a>';
      }).join('') + '</section>' : '') +
      '<section class="res-group"><h2>Прогресс чтения · ' + reads.length + ' из ' + PSY.topics.length + '</h2>' +
      '<div class="progress" style="margin:16px 0 20px"><i style="width:' + Math.round(reads.length / PSY.topics.length * 100) + '%"></i></div>' +
      '<div class="grid">' + PSY.sections.filter(function (s) { return s.status === 'open'; }).map(function (s) {
        var n = topicsOf(s.id).length, r = readIn(s.id);
        return '<a class="res" href="#/s/' + s.id + '"><b>' + esc(s.title) + '</b><p>' + r + ' / ' + n +
          (scores[s.id] != null ? ' · тест: ' + scores[s.id] + '/' + PSY.tests[s.id].length : '') + '</p></a>';
      }).join('') + '</div></section>' +
      '<div class="btn-row"><button class="btn ghost" id="reset">Очистить закладки и прогресс</button></div>';

    return {
      nav: 'bookmarks', sub: 'Сохранённое и прогресс', title: 'Закладки',
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Закладки']]) +
        '<div class="page-head"><div><h1>Закладки</h1><p>Всё сохраняется в этом браузере — без регистрации.</p></div></div>' + body + '</div>',
      after: function () {
        var r = $('#reset');
        if (r) r.addEventListener('click', function () {
          if (!r.classList.contains('armed')) {
            r.classList.add('armed');
            r.textContent = 'Точно удалить всё? Нажми ещё раз';
            return;
          }
          bm = { t: [], a: [], g: [] }; readList = []; scores = {};
          store.set('bm', bm); store.set('read', readList); store.set('tests', scores); store.set('last', null);
          render();
        });
      }
    };
  }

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
      topics: rank(PSY.topics, function (t) { return score(t.title, t.lead + ' ' + t.body.join(' ') + ' ' + t.points.join(' ')); }),
      authors: rank(PSY.authors, function (a) { return score(a.name, a.lead + ' ' + a.school + ' ' + a.ideas.join(' ')); }),
      terms: rank(PSY.glossary, function (g) { return score(g.term, g.def); }),
      books: rank(PSY.books, function (b) { return score(b.title, b.by + ' ' + b.note); })
    };
  }
  var hl = function (text, q) {
    var t = esc(text), v = q.trim();
    if (!v) return t;
    var re = new RegExp('(' + esc(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    return t.replace(re, '<mark>$1</mark>');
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
    var group = function (title, items, fn) {
      return items.length ? '<section class="res-group"><h2>' + title + ' · ' + items.length + '</h2>' + items.map(fn).join('') + '</section>' : '';
    };
    $('#q').value = query;
    return {
      nav: '', sub: 'Поиск', title: 'Поиск: ' + query,
      html: '<div class="page">' + crumbs([['Карта', '#/'], ['Поиск']]) +
        '<div class="page-head"><div><h1>«' + esc(query) + '»</h1><p>' + (query ? n + ' ' + plural(n, ['результат', 'результата', 'результатов']) : 'Введи запрос в строку поиска сверху') + '</p></div></div>' +
        (query && !n ? empty('Ничего не нашлось', 'Попробуй другое слово: например, «память», «тревога» или «Выготский».', '#/sections', 'Все разделы') : '') +
        group('Темы', r.topics, function (t) {
          return '<a class="res" href="#/t/' + t.id + '"><b>' + hl(t.title, query) + '</b><p>' + esc(S[t.section].title) + ' · ' +
            hl(snippet(t.lead + ' ' + t.body.join(' '), query), query) + '</p></a>';
        }) +
        group('Авторы', r.authors, function (a) {
          return '<a class="res" href="#/a/' + a.id + '"><b>' + hl(a.name, query) + '</b><p>' + esc(a.years) + ' · ' + hl(a.lead, query) + '</p></a>';
        }) +
        group('Словарь', r.terms, function (g) {
          return '<a class="res" href="#/t/' + g.topic + '"><b>' + hl(g.term, query) + '</b><p>' + hl(g.def, query) + '</p></a>';
        }) +
        group('Книги', r.books, function (b) {
          return '<a class="res" href="#/books?s=' + b.section + '"><b>' + hl(b.title, query) + '</b><p>' + esc(b.by) + ', ' + b.year + '</p></a>';
        }) + '</div>'
    };
  }

  function notFound() {
    return {
      nav: '', sub: 'Страница не найдена', title: 'Не найдено',
      html: '<div class="page">' + empty('Такой страницы нет', 'Возможно, ссылка устарела. Вернись на карту и выбери ветку.', '#/', 'На карту') + '</div>'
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
    [/^\/search\/?$/, viewSearch]
  ];
  var view = $('#view');

  function render() {
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('?'), path = parts[0], qs = new URLSearchParams(parts[1] || '');
    var out = null;
    for (var i = 0; i < routes.length; i++) {
      var mm = path.match(routes[i][0]);
      if (mm) { out = routes[i][1](mm, qs); break; }
    }
    if (!out) out = notFound();
    view.innerHTML = out.html;
    $$('#nav a').forEach(function (a) {
      if (a.getAttribute('data-nav') === out.nav) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#subtitle').textContent = out.sub;
    document.title = out.title ? out.title + ' — Пятно' : 'Пятно — карта психологии';
    if (path !== '/search') $('#q').value = '';
    closeSuggest();
    window.scrollTo(0, 0);
    view.focus({ preventScroll: true });
    if (out.after) out.after();
  }

  window.addEventListener('hashchange', render);
  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(drawWires, 80); });

  /* ================= global actions ================= */
  var toastEl = $('#toast'), tt;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(tt); tt = setTimeout(function () { toastEl.classList.remove('show'); }, 1800);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-bm]');
    if (b) {
      var p = b.getAttribute('data-bm').split(':'), type = p[0], id = p.slice(1).join(':');
      var on = toggleBm(type, id);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
      var label = $('span', b);
      if (label) label.textContent = on ? 'В закладках' : 'В закладки';
      toast(on ? 'Добавлено в закладки' : 'Убрано из закладок');
      return;
    }
    var r = e.target.closest('[data-read]');
    if (r) {
      var id2 = r.getAttribute('data-read'), nowRead = toggleRead(id2);
      if (nowRead) {
        var t = T[id2], list = topicsOf(t.section), nx = list[list.indexOf(t) + 1];
        toast(nx ? 'Отмечено. Дальше: ' + nx.title : 'Раздел прочитан полностью!');
      }
      var y = window.scrollY; render(); window.scrollTo(0, y);
    }
  });

  /* ================= search box ================= */
  var qInput = $('#q'), sug = $('#suggest'), active = -1;
  function closeSuggest() { sug.classList.remove('open'); qInput.setAttribute('aria-expanded', 'false'); active = -1; }
  function openSuggest() {
    var v = qInput.value;
    if (!v.trim()) return closeSuggest();
    var r = search(v);
    var items = [].concat(
      r.topics.slice(0, 5).map(function (t) { return ['#/t/' + t.id, t.title, 'тема', scoreOf.get(t)]; }),
      r.authors.slice(0, 4).map(function (a) { return ['#/a/' + a.id, a.name, 'автор', scoreOf.get(a)]; }),
      r.terms.slice(0, 4).map(function (g) { return ['#/t/' + g.topic, g.term, 'термин', scoreOf.get(g)]; })
    ).map(function (it, i) { it.push(i); return it; })
      .sort(function (a, b) { return (b[3] - a[3]) || (a[4] - b[4]); }).slice(0, 8);
    sug.innerHTML = (items.length ? items.map(function (it) {
      return '<a href="' + it[0] + '" role="option">' + hl(it[1], v) + '<em>' + it[2] + '</em></a>';
    }).join('') : '<div class="empty">Ничего не нашлось</div>') +
      '<a class="all" href="#/search?q=' + encodeURIComponent(v) + '">Все результаты →</a>';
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
    if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); qInput.focus(); }
  });

  render();
})();
