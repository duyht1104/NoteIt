// Sets data-theme before first paint (login page and app shell). The app keeps
// the saved choice in localStorage 'kn.theme' and the server-side prefs.
(function () {
  var root = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    var p = 'auto';
    try { p = localStorage.getItem('kn.theme') || 'auto'; } catch (e) {}
    root.dataset.theme = p === 'auto' ? (mq.matches ? 'dark' : 'light') : p;
  }
  apply();
  mq.addEventListener('change', apply);
})();
