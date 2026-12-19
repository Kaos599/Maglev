// Progressive extras. The page works without this file: the buttons it shows start out hidden.
(function () {
  // Close the phone menu after a link in it is chosen (it is a plain <details> without this).
  document.querySelectorAll('details.menu a').forEach(function (a) {
    a.addEventListener('click', function () { a.closest('details').open = false; });
  });

  // Copy buttons (the signing fingerprint and UPI ID).
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    var src = document.getElementById(btn.dataset.copy);
    if (!src || !navigator.clipboard) return;
    btn.hidden = false;
    var label = btn.querySelector('span');
    var container = btn.closest('.fp') || btn.parentElement;
    var status = container ? container.querySelector('[data-copy-status]') : null;
    if (!status && container) {
      status = document.createElement('span');
      status.className = 'vh';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      status.setAttribute('aria-atomic', 'true');
      status.setAttribute('data-copy-status', '');
      container.appendChild(status);
    }
    var timer = null;
    var announceTimer = null;
    function announce(msg) {
      if (!status) return;
      clearTimeout(announceTimer);
      status.textContent = '';
      announceTimer = setTimeout(function () { status.textContent = msg; }, 0);
    }
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(src.textContent.trim()).then(
        function () {
          clearTimeout(timer);
          if (label) label.textContent = 'Copied';
          announce('Copied to clipboard');
          timer = setTimeout(function () {
            if (label) label.textContent = 'Copy';
            clearTimeout(announceTimer);
            if (status) status.textContent = '';
          }, 2000);
        },
        function () {
          clearTimeout(timer);
          if (label) label.textContent = 'Select and copy';
          announce('Copy failed. Select and copy.');
        },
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
})();
