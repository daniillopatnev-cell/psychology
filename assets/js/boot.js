/* Тема выставляется до отрисовки, чтобы не было вспышки светлого фона */
(function () {
  var t = null;
  try { t = JSON.parse(localStorage.getItem('psy.theme')); } catch (e) {}
  if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  /* и левое меню — скрыто, если его так оставили */
  try { if (JSON.parse(localStorage.getItem('psy.side')) === 'closed') document.documentElement.setAttribute('data-side', 'closed'); } catch (e) {}
})();
