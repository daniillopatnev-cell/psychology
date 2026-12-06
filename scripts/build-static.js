/* Сборка статической версии сайта в dist/ — для Firebase Hosting или любого статического хостинга.
   node scripts/build-static.js

   Переменные окружения:
     SITE_URL                 полный адрес сайта, например https://mindly.web.app (для sitemap, robots и превью ссылок)
     SITE_API                 адрес сервера с аккаунтами; без него сайт работает без сервера (api: false)
     GOOGLE_SITE_VERIFICATION код подтверждения Google Search Console (только содержимое content="…")
*/
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/+$/, '');
const SITE_API = process.env.SITE_API || '';
const VERIFY = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();

if (SITE_URL && !/^https:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(SITE_URL)) throw new Error('SITE_URL должен начинаться с https://');
if (SITE_API && !/^https:\/\/[\w.-]+(:\d+)?$/.test(SITE_API)) throw new Error('SITE_API должен быть вида https://host');
if (VERIFY && !/^[\w-]{10,100}$/.test(VERIFY)) throw new Error('GOOGLE_SITE_VERIFICATION: нужен только код из content="…"');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const item of ['assets', 'data']) fs.cpSync(path.join(ROOT, item), path.join(OUT, item), { recursive: true, filter: (f) => !f.endsWith('.DS_Store') });

// адрес сервера: на статическом хостинге его обычно нет
const cfgPath = path.join(OUT, 'assets/js/config.js');
const cfg = fs.readFileSync(cfgPath, 'utf8').replace(/api:\s*[^,\n]+,/, 'api: ' + (SITE_API ? JSON.stringify(SITE_API) : 'false') + ',');
if (!/api: /.test(cfg)) throw new Error('config.js: не найден параметр api');
fs.writeFileSync(cfgPath, cfg);

// index.html: превью ссылок, канонический адрес, подтверждение для Google
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || 'Mindly';
const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
const extra = [];
if (SITE_URL) {
  extra.push(
    '<link rel="canonical" href="' + esc(SITE_URL + '/') + '" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Mindly" />',
    '<meta property="og:title" content="' + title + '" />',
    '<meta property="og:description" content="' + desc + '" />',
    '<meta property="og:url" content="' + esc(SITE_URL + '/') + '" />',
    '<meta property="og:image" content="' + esc(SITE_URL + '/assets/img/og.png') + '" />',
    '<meta name="twitter:card" content="summary_large_image" />'
  );
}
if (VERIFY) extra.push('<meta name="google-site-verification" content="' + VERIFY + '" />');
if (extra.length) html = html.replace(/(<meta name="theme-color"[^>]*>\n)/, '$1' + extra.join('\n') + '\n');
fs.writeFileSync(path.join(OUT, 'index.html'), html);

// robots.txt и sitemap.xml. Страницы сайта открываются через #/…, поэтому в карте сайта — главная.
fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nAllow: /\n' + (SITE_URL ? 'Sitemap: ' + SITE_URL + '/sitemap.xml\n' : ''));
if (SITE_URL) {
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    '  <url><loc>' + esc(SITE_URL + '/') + '</loc><lastmod>' + today + '</lastmod></url>\n</urlset>\n');
}

let n = 0;
(function count(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? count(path.join(d, f.name)) : n++; })(OUT);
console.log('dist/: ' + n + ' файлов' + (SITE_URL ? ', адрес ' + SITE_URL : ', без SITE_URL (sitemap не создан)') + (SITE_API ? ', сервер ' + SITE_API : ', без сервера'));
