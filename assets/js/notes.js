/* Конспекты: заметки к темам и свободные заметки.
   Хранятся в браузере (localStorage psy.notes) и, если читатель вошёл, синхронизируются:
   с сервером сайта (/api/me/notes) или с личным хранилищем внутри Claude.
   Заметка: { id, topic, title, text, updated }.
     id «t_<тема>» — конспект темы, «n_<случайные символы>» — свободная заметка.
   Из двух версий одной заметки побеждает более поздняя (updated). */
(function () {
  'use strict';
  var PSY = window.PSY = window.PSY || {};
  var LIMIT = { count: 500, title: 200, text: 20000 };
  var ID = /^(t_[\w-]{1,80}|n_[a-z0-9]{6,32})$/;

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function keep(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* приватный режим или нет места */ } }

  function clean(n) {
    if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !ID.test(n.id)) return null;
    var out = {
      id: n.id,
      topic: n.id.indexOf('t_') === 0 ? n.id.slice(2) : '',
      title: typeof n.title === 'string' ? n.title.slice(0, LIMIT.title) : '',
      text: typeof n.text === 'string' ? n.text.slice(0, LIMIT.text) : '',
      updated: typeof n.updated === 'number' && isFinite(n.updated) ? Math.round(n.updated) : 0
    };
    if (n.synced) out.synced = true;
    if (n.dirty) out.dirty = true;
    return out;
  }
  function empty(n) { return !n.text.trim() && !n.title.trim(); }

  var notes = {}, dels = [];
  (function init() {
    var raw = load('psy.notes', {});
    Object.keys(raw || {}).forEach(function (k) { var n = clean(raw[k]); if (n) notes[n.id] = n; });
    dels = (load('psy.notesDel', []) || []).filter(function (id) { return typeof id === 'string' && ID.test(id); });
  })();
  function persist() { keep('psy.notes', notes); keep('psy.notesDel', dels); }

  var adapter = null, busy = false, timer = 0, status = '', subs = [];
  function emit(what) { subs.forEach(function (f) { try { f(what); } catch (e) { /* подписчик сам разберётся */ } }); }
  function setStatus(s) { status = s; emit('status'); }

  /* ---------- чтение ---------- */
  function list() {
    return Object.keys(notes).map(function (k) { return notes[k]; }).sort(function (a, b) { return b.updated - a.updated; });
  }
  function get(id) { return notes[id] || null; }
  function topicNote(topic) { return notes['t_' + topic] || null; }

  /* ---------- запись ---------- */
  function newId() {
    var a = 'abcdefghijklmnopqrstuvwxyz0123456789', s = '';
    var r = window.crypto && crypto.getRandomValues ? crypto.getRandomValues(new Uint8Array(12)) : null;
    for (var i = 0; i < 12; i++) s += a[(r ? r[i] : Math.floor(Math.random() * 256)) % a.length];
    return 'n_' + s;
  }
  function full() { return Object.keys(notes).length >= LIMIT.count; }
  // fields: { title?, text? }. Пустая заметка удаляется.
  function save(id, fields) {
    if (!ID.test(id)) return null;
    var cur = notes[id];
    if (!cur && full()) return null;
    var n = clean(Object.assign({}, cur || { id: id }, fields, { id: id, updated: Math.max(Date.now(), cur ? cur.updated + 1 : 0) }));
    if (cur && cur.text === n.text && cur.title === n.title) return cur;
    if (empty(n)) { remove(id); return null; }
    n.dirty = true;
    if (cur && cur.synced) n.synced = true;
    notes[id] = n;
    var di = dels.indexOf(id); if (di !== -1) dels.splice(di, 1);
    persist(); schedule(); emit('change');
    return n;
  }
  function create(fields) { return save(newId(), Object.assign({ title: '', text: '' }, fields)); }
  function remove(id) {
    var cur = notes[id];
    if (!cur) return;
    delete notes[id];
    if (cur.synced && dels.indexOf(id) === -1) dels.push(id);
    persist(); schedule(); emit('change');
  }
  // добавить цитату в конспект темы
  function quote(topic, text, source) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    var cur = topicNote(topic);
    var block = '> ' + text + (source ? '\n> — ' + source : '');
    var body = cur && cur.text.trim() ? cur.text.replace(/\s+$/, '') + '\n\n' + block + '\n' : block + '\n';
    if (body.length > LIMIT.text) return null;
    return save('t_' + topic, { text: body });
  }

  /* ---------- синхронизация ---------- */
  function schedule(now) {
    if (!adapter) return;
    clearTimeout(timer);
    timer = setTimeout(flush, now ? 0 : 1000);
    setStatus('saving');
  }
  function flush() {
    if (!adapter || busy) return;
    var ad = adapter, job;
    if (dels.length) {
      var id = dels[0];
      job = ad.del(id).then(function () { var i = dels.indexOf(id); if (i !== -1) dels.splice(i, 1); });
    } else {
      var n = list().filter(function (x) { return x.dirty; })[0];
      if (!n) return setStatus('ok');
      var sent = n.updated;
      job = ad.put({ id: n.id, topic: n.topic, title: n.title, text: n.text, updated: n.updated }).then(function () {
        var cur = notes[n.id];
        if (cur) { cur.synced = true; if (cur.updated === sent) delete cur.dirty; }
      });
    }
    busy = true;
    job.then(function () {
      busy = false;
      if (adapter !== ad) return;
      persist(); flush();
    }, function (e) {
      busy = false;
      if (adapter !== ad) return;
      setStatus('error');
      if (!e || e.retry !== false) { clearTimeout(timer); timer = setTimeout(flush, 15000); }
    });
  }
  /* Подключить хранилище: adapter = { list() → Promise<[note]>, put(note), del(id) }.
     Заметки, которых нет в хранилище, но которые уже были там раньше (synced), удалены на другом устройстве. */
  function connect(ad) {
    adapter = ad; busy = false;
    setStatus('loading');
    return ad.list().then(function (remote) {
      if (adapter !== ad) return;
      var rmap = {};
      (remote || []).forEach(function (r) { r = clean(r); if (r) rmap[r.id] = r; });
      Object.keys(notes).forEach(function (id) {
        var l = notes[id], r = rmap[id];
        if (!r) { if (l.synced && !l.dirty) delete notes[id]; else l.dirty = true; return; }
        if (r.updated > l.updated) notes[id] = Object.assign(r, { synced: true });
        else { l.synced = true; if (l.updated > r.updated || l.text !== r.text || l.title !== r.title) l.dirty = true; else delete l.dirty; }
      });
      Object.keys(rmap).forEach(function (id) {
        if (!notes[id] && dels.indexOf(id) === -1) notes[id] = Object.assign(rmap[id], { synced: true });
      });
      dels = dels.filter(function (id) { return !!rmap[id]; });
      persist(); emit('change');
      schedule(true);
    }, function () {
      if (adapter === ad) setStatus('error');
    });
  }
  function disconnect(wipe) {
    adapter = null; clearTimeout(timer); status = '';
    if (wipe) { notes = {}; dels = []; persist(); emit('change'); }
  }

  /* ---------- экспорт в Markdown ---------- */
  function markdown(items, label) {
    // label(note) → заголовок: название темы или заметки
    return items.map(function (n) {
      return '## ' + label(n) + '\n\n' + n.text.replace(/\s+$/, '') + '\n';
    }).join('\n');
  }

  PSY.notes = {
    LIMIT: LIMIT,
    list: list, get: get, topicNote: topicNote,
    save: save, create: create, remove: remove, quote: quote,
    connect: connect, disconnect: disconnect, flush: function () { schedule(true); },
    status: function () { return status; },
    pending: function () { return dels.length + list().filter(function (n) { return n.dirty; }).length; },
    markdown: markdown,
    on: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; }
  };
})();
