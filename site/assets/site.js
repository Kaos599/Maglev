// Progressive extras. The page works without this file: the buttons it shows start out hidden.
(function () {
  // Close the phone menu after a link in it is chosen (it is a plain <details> without this).
  document.querySelectorAll('details.menu a').forEach(function (a) {
    a.addEventListener('click', function () { a.closest('details').open = false; });
  });

  // Copy buttons (the signing fingerprint).
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    var src = document.getElementById(btn.dataset.copy);
    if (!src || !navigator.clipboard) return;
    btn.hidden = false;
    var label = btn.querySelector('span');
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(src.textContent.trim()).then(
        function () { label.textContent = 'Copied'; setTimeout(function () { label.textContent = 'Copy'; }, 2000); },
        function () { label.textContent = 'Select and copy'; },
      );
    });
  });

  // The UPI link only does something on Android; elsewhere the code and the ID are enough.
  if (/Android/i.test(navigator.userAgent)) {
    document.querySelectorAll('[data-upi-link]').forEach(function (a) { a.hidden = false; });
  }

  // A link to a closed <details> (or an element inside one, such as #note-1) opens it.
  function openTarget() {
    var t = location.hash && document.getElementById(location.hash.slice(1));
    var d = t && (t.tagName === 'DETAILS' ? t : t.closest('details'));
    if (d) d.open = true;
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var t = document.getElementById(a.getAttribute('href').slice(1));
    var d = t && t.closest('details');
    if (d) d.open = true;
  });
  window.addEventListener('hashchange', openTarget);
  openTarget();

  // Keep keyboard-focused elements clear of the sticky header during reverse-tabbing.
  var reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || el.nodeType !== 1 || typeof el.matches !== 'function') return;
    try { if (!el.matches(':focus-visible')) return; } catch (_) { return; }
    var header = document.querySelector('header.top');
    if (!header || header.contains(el) || (el.closest && el.closest('dialog'))) return;
    var headerRect = header.getBoundingClientRect();
    var clearance = Math.ceil(headerRect.height) + 16;
    var rect = el.getBoundingClientRect();
    if (rect.top >= clearance) return;
    var targetY = Math.max(0, Math.round(window.scrollY + rect.top - clearance));
    if (targetY === Math.round(window.scrollY)) return;
    var behavior = reduceMotion && reduceMotion.matches ? 'instant' : 'smooth';
    try { window.scrollTo({ top: targetY, behavior: behavior }); }
    catch (_) { window.scrollTo(0, targetY); }
  });
})();
