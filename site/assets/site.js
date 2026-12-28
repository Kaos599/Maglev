// Progressive extras. The page works without this file: the buttons it shows start out hidden.
(function () {
  // Close the phone menu after a link in it is chosen (it is a plain <details> without this).
  document.querySelectorAll('details.menu a').forEach(function (a) {
    a.addEventListener('click', function () { a.closest('details').open = false; });
  });

  // Escape returns focus to the summary. Tabbing out leaves it on the next control.
  document.querySelectorAll('details.menu, details.lang-menu').forEach(function (d) {
    d.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && d.open) { d.open = false; d.querySelector('summary').focus(); }
    });
  });
  function closeOutsideMenus(e) {
    document.querySelectorAll('details.menu[open], details.lang-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.open = false;
    });
  }
  document.addEventListener('pointerdown', closeOutsideMenus);
  document.addEventListener('focusin', closeOutsideMenus);

  // Copy buttons (the signing fingerprint).
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    var src = document.getElementById(btn.dataset.copy);
    if (!src || !navigator.clipboard) return;
    btn.hidden = false;
    var label = btn.querySelector('span');
    // Translated pages carry their own word for Copy; the answers below are English, and say so.
    var own = label.textContent;
    // The button's own text changes silently; a polite status region says the result aloud.
    var status = document.createElement('div');
    status.className = 'vh';
    status.setAttribute('role', 'status');
    status.lang = 'en';
    btn.parentNode.appendChild(status);
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(src.textContent.trim()).then(
        function () { label.lang = 'en'; label.textContent = 'Copied'; status.textContent = 'Copied to clipboard'; setTimeout(function () { label.removeAttribute('lang'); label.textContent = own; status.textContent = ''; }, 2000); },
        // Emptied first: a status set to the text it already has is not read out again.
        function () { label.lang = 'en'; label.textContent = 'Select and copy'; status.textContent = ''; setTimeout(function () { status.textContent = 'Could not copy. Select the text and copy it.'; }, 50); },
      );
    });
  });

  // The UPI link only does something on Android; elsewhere the code and the ID are enough.
  if (/Android/i.test(navigator.userAgent)) {
    document.querySelectorAll('[data-upi-link]').forEach(function (a) { a.hidden = false; });
  }

  // On small screens use the existing headings as native disclosure controls.
  // Leave all sections readable on a wide screen and when scripts are disabled.
  var home = document.querySelector('main > .hero');
  var compact = home && window.matchMedia && window.matchMedia('(max-width: 719px)');
  var header = document.querySelector('header.top');
  function fold(heading) {
    var parent = heading.closest('.ft') || heading.parentElement;
    var group = document.createElement('details');
    var summary = document.createElement('summary');
    group.className = 'topic';
    summary.appendChild(heading);
    group.appendChild(summary);
    while (parent.firstChild) group.appendChild(parent.firstChild);
    parent.appendChild(group);
  }

  function openTarget(hash) {
    var target = hash && document.getElementById(hash.slice(1));
    if (!target) return;
    var group = target.querySelector(':scope > .wrap > .topic, :scope > .topic, :scope > .wrap > .maker-card > .topic');
    if (group) group.open = true;
    if (target.matches('.ft')) {
      var specs = target.querySelector('.more-specs');
      if (specs) specs.open = true;
    }
    for (var node = target; node; node = node.parentElement) {
      if (node.tagName === 'DETAILS') node.open = true;
    }
  }

  function showScreens() {
    var template = document.getElementById('home-gallery');
    if (!template) return;
    var actions = [template.dataset.previous, template.dataset.next];
    var showcase = document.createElement('div');
    var reel = document.createElement('div');
    var controls = document.createElement('div');
    var previous = document.createElement('button');
    var next = document.createElement('button');
    var title = document.createElement('h2');
    var note = document.createElement('p');
    var active;
    var status = document.createElement('span');
    showcase.className = 'showcase';
    showcase.setAttribute('role', 'group');
    showcase.setAttribute('aria-label', template.dataset.label);
    reel.className = 'reel';
    controls.className = 'screen-nav';
    previous.type = next.type = 'button';
    status.className = 'vh';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-atomic', 'true');
    controls.append(previous, title, next);
    showcase.append(controls, note, reel, status);

    function distance(link) {
      var frame = reel.getBoundingClientRect();
      var box = link.getBoundingClientRect();
      return box.left + box.width / 2 - frame.left - frame.width / 2;
    }

    function highlight(link) {
      if (link === active) return;
      var old = active;
      active = link;
      active.removeAttribute('aria-hidden');
      active.tabIndex = 0;
      if (old) {
        if (document.activeElement === old) active.focus({ preventScroll: true });
        old.removeAttribute('aria-current');
        old.setAttribute('aria-hidden', 'true');
        old.tabIndex = -1;
      }
      active.setAttribute('aria-current', 'true');
      caption.textContent = active.dataset.caption;
      description.textContent = active.dataset.note;
      status.textContent = active.dataset.position + ' / ' + reel.children.length + '. ' + title.textContent + '. ' + note.textContent;
      var before = active.previousElementSibling || reel.lastElementChild;
      var after = active.nextElementSibling || reel.firstElementChild;
      previous.setAttribute('aria-label', actions[0] + '. ' + before.dataset.caption);
      next.setAttribute('aria-label', actions[1] + '. ' + after.dataset.caption);
    }

    // Rotate the existing links only after a swipe settles. Keeping the selected
    // picture at the same coordinate avoids duplicate links and works in RTL.
    function center(link) {
      var middle = Math.floor(reel.children.length / 2);
      var offset = Array.prototype.indexOf.call(reel.children, link) - middle;
      while (offset < 0) { reel.prepend(reel.lastElementChild); offset++; }
      while (offset > 0) { reel.appendChild(reel.firstElementChild); offset--; }
      reel.scrollLeft += distance(link);
      highlight(link);
    }

    reel.appendChild(template.content.cloneNode(true));
    reel.querySelectorAll('a').forEach(function (link) {
      // A tap on a neighbouring preview should never focus an aria-hidden link.
      link.addEventListener('mousedown', function (event) {
        if (link !== active) event.preventDefault();
      });
    });
    if (reel.children.length < 3) return;
    // Reserve the tallest caption in this language at the current text size.
    // Only the live text contributes to the heading and announcement.
    function reserveCaptions(element, field) {
      var live = document.createElement('span');
      element.append(live);
      Array.from(reel.children).forEach(function (item) {
        var sample = document.createElement('span');
        sample.setAttribute('aria-hidden', 'true');
        sample.dataset.sample = item.dataset[field];
        element.append(sample);
      });
      return live;
    }
    var caption = reserveCaptions(title, 'caption');
    var description = reserveCaptions(note, 'note');
    home.appendChild(showcase);
    center(reel.firstElementChild);
    // Resolve the selected link and keyboard focus immediately. Only its artwork
    // travels, so snapping and link coordinates stay independent of animation.
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var slides = [];
    function stopSliding() {
      slides.forEach(function (animation) { animation.cancel(); });
      slides = [];
    }
    function step(link) {
      var shift = distance(link);
      var prior = slides[0];
      if (prior && prior.playState === 'running') {
        shift += parseFloat(getComputedStyle(prior.effect.target).translate) || 0;
      }
      stopSliding();
      center(link);
      if (motion.matches || !link.animate || !CSS.supports('translate', '1px')) return;
      var stride = Math.abs(distance(link.nextElementSibling));
      shift = Math.max(-2 * stride, Math.min(2 * stride, shift));
      if (Math.abs(shift) < 1) return;
      var middle = Math.floor(reel.children.length / 2);
      Array.from(reel.children).slice(middle - 3, middle + 4).forEach(function (item) {
        slides.push(item.querySelector('picture').animate(
          [{ translate: shift + 'px' }, { translate: '0px' }],
          { duration: 310, easing: 'cubic-bezier(.22,.72,.26,1)' }
        ));
      });
    }
    reel.addEventListener('pointerdown', stopSliding, { passive: true });
    reel.addEventListener('wheel', stopSliding, { passive: true });
    previous.addEventListener('click', function () { step(active.previousElementSibling || reel.lastElementChild); });
    next.addEventListener('click', function () { step(active.nextElementSibling || reel.firstElementChild); });
    var timer;
    reel.addEventListener('scroll', function () {
      // Desktop styles can take effect before arrangeHome moves focus out of the reel.
      if (!compact.matches || !reel.isConnected) return;
      highlight(Array.from(reel.children).reduce(function (best, link) {
        return Math.abs(distance(best)) < Math.abs(distance(link)) ? best : link;
      }));
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (compact.matches && reel.isConnected && Math.abs(distance(active)) < 2) center(active);
      }, 120);
    }, { passive: true });

    var shortcuts = document.getElementById('screen-links');
    if (shortcuts) {
      shortcuts.hidden = false;
      shortcuts.onclick = function (event) {
        var button = event.target.closest('button');
        if (!button) return;
        var target = reel.querySelector('a[href$="/' + button.dataset.show + '-1080.webp"]');
        if (!target) return;
        stopSliding();
        center(target);
        target.focus({ preventScroll: true });
        controls.scrollIntoView({ block: 'start' });
      };
    }
  }

  function arrangeHome() {
    var install = document.getElementById('install');
    var faq = document.getElementById('faq');
    var focused = document.activeElement;
    var gallery = home.querySelector('.showcase');
    var revealGalleryFocus = false;
    if (compact.matches) {
      if (focused.matches('.hero [data-dl]')) focused = document.querySelector('.top .dl');
      if (focused.matches('.top .gh, .maker-link.strip')) focused = document.querySelector('.top .brand');
      if (focused.matches('.hero .ctas a:not([data-dl])')) focused = document.querySelector('#install a[href*="obtainium"]') || document.querySelector('.top .dl');
      if (focused.matches('.top .links a')) focused = document.querySelector('.top .menu summary');
      if (install) home.after(install);
      home.parentElement.querySelectorAll('section > .wrap > h2, .ft-text > h3, .maker-card > h2').forEach(fold);
      showScreens();
    } else if (document.querySelector('details.topic')) {
      var shortcuts = document.getElementById('screen-links');
      // After rotation keep Enter in the same feature, away from the APK link.
      if (gallery && (gallery.contains(focused) || (shortcuts && shortcuts.contains(focused)))) {
        revealGalleryFocus = focused.matches(':focus-visible');
        var selected = gallery.querySelector('[aria-current="true"]');
        var id = focused.dataset.show || selected.dataset.feature;
        var feature = document.getElementById(id === 'ad-blocker' ? 'browser' : id);
        focused = (feature && feature.querySelector('h3')) || home.querySelector('h1');
        focused.tabIndex = -1;
      }
      if (shortcuts) {
        shortcuts.hidden = true;
        shortcuts.onclick = null;
      }
      if (gallery) gallery.remove();
      if (faq && install) faq.before(install);
      home.parentElement.querySelectorAll('details.topic').forEach(function (group) {
        var summary = group.firstElementChild;
        var title = summary.firstElementChild;
        if (focused === summary) {
          title.tabIndex = -1;
          focused = title;
        }
        summary.remove();
        var box = group.querySelector(':scope > .ft-text');
        (box || group).prepend(title);
        group.replaceWith(...group.childNodes);
      });
    }
    openTarget(location.hash);
    if (focused && focused !== document.body && focused !== document.activeElement) {
      if (focused.parentElement.tagName === 'SUMMARY') focused = focused.parentElement;
      for (var node = focused.parentElement; node; node = node.parentElement) {
        if (node.classList.contains('topic')) node.open = true;
      }
      focused.focus({ preventScroll: true });
      if (revealGalleryFocus) {
        var box = focused.getBoundingClientRect();
        var clear = header ? Math.ceil(header.getBoundingClientRect().bottom) + 16 : 0;
        if (box.top < clear || box.bottom > window.innerHeight) {
          // Keep the focus outline in view as soon as the layout changes.
          window.scrollTo({ top: window.scrollY + box.top - clear, behavior: 'instant' });
        }
      }
    }
  }
  if (compact) {
    arrangeHome();
    compact.addListener(arrangeHome);
  }

  // A repeated tap on a link to the current fragment does not fire hashchange.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || !a.hash || a.origin !== location.origin || a.pathname !== location.pathname) return;
    openTarget(a.hash);
  });
  window.addEventListener('hashchange', function () { openTarget(location.hash); });
  openTarget(location.hash);

  // Browsers don't scroll to a focused control that is already on screen, even when the sticky header covers it,
  // which happens on Shift+Tab back up the page. Scroll it clear of the header. Only for keyboard focus, so a tap
  // never moves the page. The page's own scroll-behavior decides smooth or instant, so reduce motion is respected.
  if (header) {
    document.addEventListener('focusin', function (e) {
      var el = e.target;
      if (!el || !el.getBoundingClientRect || header.contains(el) || (el.closest && el.closest('dialog'))) return;
      try { if (!el.matches(':focus-visible')) return; } catch (_) { return; }
      var clear = Math.ceil(header.getBoundingClientRect().height) + 16;
      var top = el.getBoundingClientRect().top;
      if (top >= clear) return;
      window.scrollTo({ top: Math.max(0, Math.round(window.scrollY + top - clear)) });
    });
  }
})();

// The static articles remain the fallback. Phone layouts use the existing gallery and disclosures.
;(function () {
  var list = document.querySelector('#features .ft-list');
  if (!list || !window.matchMedia) return;
  var compact = matchMedia('(max-width: 719px)');
  var desktop = matchMedia('(min-width: 900px)');
  var articles = Array.from(list.querySelectorAll('.ft'));
  if (!articles.length || articles.some(function (article) {
    return !article.id || !article.querySelector('h3') || !article.querySelector('.phone a[href] img');
  })) return;
  var selected = articles[0];
  var picker;
  var tabs = [];

  function choose(article) {
    selected = article;
    articles.forEach(function (panel, i) {
      panel.hidden = panel !== selected;
      if (tabs[i]) {
        tabs[i].tabIndex = panel.hidden ? -1 : 0;
        tabs[i].setAttribute('aria-selected', String(!panel.hidden));
      }
    });
    if (!tabs.length) picker.value = selected.id;
    else {
      var current = tabs[articles.indexOf(selected)];
      if (current.offsetTop < picker.scrollTop) picker.scrollTop = current.offsetTop;
      else if (current.offsetTop + current.offsetHeight > picker.scrollTop + picker.clientHeight) {
        picker.scrollTop = current.offsetTop + current.offsetHeight - picker.clientHeight;
      }
    }
  }

  function selectFromPicker(article) {
    choose(article);
    history.replaceState(history.state, '', '#' + article.id);
  }

  function makeTab(article, index) {
    var tab = document.createElement('button');
    tab.type = 'button';
    tab.id = article.id + '-tab';
    tab.textContent = article.querySelector('h3').textContent;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', article.id);
    article.setAttribute('role', 'tabpanel');
    article.setAttribute('aria-labelledby', tab.id);
    tab.onclick = function () { selectFromPicker(article); };
    tab.onkeydown = function (event) {
      var next = {ArrowDown:index + 1, ArrowUp:index - 1, Home:0, End:articles.length - 1}[event.key];
      if (typeof next !== 'number') return;
      event.preventDefault();
      var target = tabs[(next + tabs.length) % tabs.length];
      target.click();
      target.focus();
    };
    picker.append(tab);
    return tab;
  }

  function arrange() {
    var focused = document.activeElement;
    var moveFocus = picker && picker.contains(focused);
    var active = focused.closest('.ft');
    if (articles.includes(active)) selected = active;
    if (picker) picker.remove();
    tabs = [];
    articles.forEach(function (article) {
      article.hidden = false;
      article.removeAttribute('role');
      article.removeAttribute('aria-labelledby');
    });
    list.classList.toggle('explorer', !compact.matches);
    if (compact.matches) {
      picker = null;
      if (moveFocus) {
        var group = list.closest('details');
        if (group) group.open = true;
        var summary = selected.querySelector('summary');
        if (summary) summary.focus();
      }
      return;
    }
    picker = document.createElement(desktop.matches ? 'div' : 'select');
    picker.className = 'choices';
    picker.setAttribute('aria-labelledby', 'features-title');
    if (desktop.matches) {
      picker.setAttribute('role', 'tablist');
      picker.setAttribute('aria-orientation', 'vertical');
      tabs = articles.map(makeTab);
    } else {
      articles.forEach(function (a) { picker.add(new Option(a.querySelector('h3').textContent, a.id)); });
      picker.onchange = function () { selectFromPicker(articles[picker.selectedIndex]); };
    }
    list.prepend(picker);
    choose(selected);
    if (moveFocus) (tabs[articles.indexOf(selected)] || picker).focus();
  }

  function reveal(hash) {
    var target = hash && document.getElementById(hash.slice(1));
    var article = target && target.closest('.ft');
    if (!articles.includes(article)) return;
    selected = article;
    if (!picker) return;
    choose(article);
    article.scrollIntoView({block:'start', behavior:'instant'});
  }
  // A layout change can move the active heading by several screens. Remember
  // which articles were in view so reading elsewhere never pulls the page back.
  var visible = new Set();
  if (window.IntersectionObserver) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      });
    }, { rootMargin: '-64px 0px 0px' });
    articles.forEach(function (a) { observer.observe(a); });
  }

  var pending;
  function resizeExplorer() {
    var target = document.getElementById(location.hash.slice(1));
    var anchor = target && target.closest('.ft');
    var keepAnchor = anchor && visible.has(anchor);
    arrange();
    // The phone folds and the picker both change the document height before paint.
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(function () {
      var focus = document.activeElement;
      if (list.contains(focus) && focus.matches(':focus-visible')) {
        var rect = focus.getBoundingClientRect();
        var clear = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
        if (rect.top < clear || rect.bottom > innerHeight) {
          focus.scrollIntoView({block:'center', behavior:'instant'});
        }
      } else if (keepAnchor && anchor === selected && anchor.getClientRects().length) {
        anchor.scrollIntoView({block:'start', behavior:'instant'});
      }
    });
  }

  arrange();
  compact.addListener(resizeExplorer);
  desktop.addListener(resizeExplorer);
  window.addEventListener('hashchange', function () { reveal(location.hash); });
  document.addEventListener('click', function (event) {
    var a = event.target.closest('a[href]');
    if (a && a.origin === location.origin && a.pathname === location.pathname) reveal(a.hash);
  });
  reveal(location.hash);
})();

// Keep the heading readable without JavaScript. Replay the burst without resetting the continuous trail.
(function () {
  var phrase = document.querySelector('#hero-title strong[data-ride]');
  if (!phrase) return;
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'speed-ride';
  button.setAttribute('aria-description', phrase.dataset.ride);
  phrase.replaceWith(button);
  button.append(phrase);
  var end;
  button.addEventListener('click', function () {
    clearTimeout(end);
    if (button.classList.contains('boosting') && button.getAnimations) {
      button.getAnimations({ subtree: true }).forEach(function (effect) {
        if (effect.animationName === 'launch' || effect.animationName === 'rail') effect.currentTime = 0;
      });
    }
    button.classList.add('boosting');
    end = setTimeout(function () { button.classList.remove('boosting'); }, 520);
  });
})();
