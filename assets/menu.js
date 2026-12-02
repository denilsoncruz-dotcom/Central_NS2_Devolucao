(function () {
  var btn = document.getElementById('menuBtn'),
      closeBtn = document.getElementById('menuClose'),
      drawer = document.getElementById('drawer'),
      scrim = document.getElementById('scrim'),
      search = document.getElementById('navSearch'),
      empty = document.getElementById('navEmpty'),
      openers = document.querySelectorAll('[data-open-menu]');
  if (!btn || !drawer) return;

  function open() {
    drawer.classList.add('open');
    scrim.classList.add('show');
    drawer.removeAttribute('inert');
    btn.setAttribute('aria-expanded', 'true');
    document.body.classList.add('lock', 'menu-open');
    setTimeout(function () { closeBtn.focus(); }, 60);
  }
  function close() {
    drawer.classList.remove('open');
    scrim.classList.remove('show');
    drawer.setAttribute('inert', '');
    btn.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('lock', 'menu-open');
    btn.focus();
  }
  btn.addEventListener('click', function () {
    drawer.classList.contains('open') ? close() : open();
  });
  for (var i = 0; i < openers.length; i++) openers[i].addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer.classList.contains('open')) close();
    if (e.key === 'Tab' && drawer.classList.contains('open') && window.matchMedia('(max-width:900px)').matches) {
      var f = drawer.querySelectorAll('a[href],button,input');
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  function norm(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  search.addEventListener('input', function () {
    var t = norm(search.value.trim()), shown = 0;
    var items = drawer.querySelectorAll('.nav-item[data-search]');
    for (var i = 0; i < items.length; i++) {
      var ok = !t || norm(items[i].getAttribute('data-search')).indexOf(t) > -1;
      items[i].style.display = ok ? '' : 'none';
      if (ok) shown++;
    }
    var groups = drawer.querySelectorAll('.nav-group');
    for (var g = 0; g < groups.length; g++) {
      var any = groups[g].querySelector('.nav-item[data-search]:not([style*="none"])');
      groups[g].style.display = any ? '' : 'none';
    }
    empty.classList.toggle('show', shown === 0);
  });
})();
