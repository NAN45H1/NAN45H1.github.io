/* Every page: the light/dark toggle in the header. Dark is the default; the choice is
   saved in localStorage ('site.theme'), which can throw, so every access is wrapped. */
(function () {
  'use strict';
  var root = document.documentElement;
  var btn = document.getElementById('theme-toggle');
  if (!btn) return;
  function isLight() { return root.getAttribute('data-theme') === 'light'; }
  function sync() {
    var light = isLight();
    btn.setAttribute('aria-pressed', light ? 'true' : 'false');
    btn.title = light ? 'Switch to the dark theme' : 'Switch to the light theme';
  }
  btn.addEventListener('click', function () {
    var light = !isLight();
    if (light) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme');
    try { localStorage.setItem('site.theme', light ? 'light' : 'dark'); } catch (e) { /* not saved, fine */ }
    sync();
    document.dispatchEvent(new CustomEvent('themechange'));
  });
  sync();
})();
