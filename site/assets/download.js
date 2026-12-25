// Smart Download for the Maglev site. Hand-written, no dependencies.
// In the browser it points every Download button at the right APK of the newest release.
// In node it exports the same pure functions for scripts/test-site-download.js.
// Without this file, or if GitHub's API is down, the buttons keep the link baked in by build-site.mjs.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.MaglevDownload = api; if (typeof document !== 'undefined') api.init(); }
})(typeof self !== 'undefined' ? self : this, function () {
  var API = 'https://api.github.com/repos/Kaos599/Maglev/releases?per_page=6';
  var ALL_RELEASES = 'https://github.com/Kaos599/Maglev/releases';
  var CACHE_KEY = 'maglev-releases-v1';
  var TIMEOUT_MS = 5000;
  var BASE = ''; // folder this script was loaded from, for the QR image (set in the browser)
  /** Every word the script shows. A translated page carries its own set in <script id="dl-strings">, read by init(). */
  var STRINGS = {
    'use.arm64': 'For most phones',
    'use.universal': 'For any device',
    'use.x86_64': 'For Chromebooks and emulators',
    'file.arm64-v8a': 'Most phones from the last six years',
    'file.armeabi-v7a': 'Older 32-bit phones',
    'file.x86_64': 'Chromebooks and emulators',
    'file.universal': 'Any device, if you are not sure',
    'button': 'Download latest',
    'buttonTitle': 'Download Maglev {{VERSION}}',
    'recommended': 'Recommended',
    'picked': 'Picked for your phone',
    'heading': 'Downloading Maglev {{VERSION}}',
    'headingDesktop': 'Get Maglev on your phone',
    'latest': 'Latest: Maglev {{VERSION}}',
    'released': 'Released {{DATE}}',
    'next': 'Next: tap the file to install. Step 2 below shows how.',
    'pickTitle': 'Pick a different file',
    'pickTitleDesktop': 'Or download a file',
    'olderTitle': 'Older versions',
    'qrTitle': 'Scan with your Android phone',
    'qrText': 'Maglev is an Android app. Scan this with your phone to get it.',
    'qrAlt': 'QR code that opens this page on a phone',
    'close': 'Close',
    'didntStart': 'Didn\u2019t start?',
    'again': 'Download again',
    'allReleases': 'All releases on GitHub',
  };
  var words = STRINGS;
  var dateLang = ''; // the page's language on a translated page; '' keeps the English form below
  function w(key, vars) {
    var s = words[key] || STRINGS[key] || key;
    return s.replace(/\{\{([A-Z]+)\}\}/g, function (m, name) { return vars && name in vars ? vars[name] : m; });
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /** "2026-11-16T12:32:35Z" -> "16 Nov 2026"; '' when unknown. */
  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (m && dateLang) {
      try {
        return new Intl.DateTimeFormat(dateLang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(m[0] + 'T12:00:00Z'));
      } catch (e) {}
    }
    return m && MONTHS[+m[2] - 1] ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }

  var FILES = [
    { kind: 'arm64', part: 'arm64-v8a' },
    { kind: 'armeabi-v7a', part: 'armeabi-v7a' },
    { kind: 'x86_64', part: 'x86_64' },
    { kind: 'universal', part: 'universal' },
  ];

  function isApk(a) { return !!a && typeof a.name === 'string' && /\.apk$/i.test(a.name) && !!a.browser_download_url; }
  function apks(release) { return ((release && release.assets) || []).filter(isApk); }
  function when(r) { var t = Date.parse(r && r.published_at); return isNaN(t) ? 0 : t; }

  /** Usable releases, newest first: not a draft, not a prerelease, with at least one APK. */
  function recentReleases(releases, limit) {
    if (!Array.isArray(releases)) return [];
    var list = releases.filter(function (r) { return r && !r.draft && !r.prerelease && apks(r).length > 0; });
    list = list.map(function (r, i) { return { r: r, i: i }; })
      .sort(function (a, b) { return when(b.r) - when(a.r) || a.i - b.i; })
      .map(function (x) { return x.r; });
    return typeof limit === 'number' ? list.slice(0, limit) : list;
  }

  function pickLatest(releases) { return recentReleases(releases)[0] || null; }

  function findFile(release, part) {
    var re = new RegExp('-' + part.replace(/[-_]/g, '[-_]') + '\\.apk$', 'i');
    return apks(release).filter(function (a) { return re.test(a.name); })[0] || null;
  }

  /**
   * env: { userAgent, platform, uaPlatform, architecture, bitness } (all optional strings).
   * Browsers mostly hide the CPU, so a wrong guess is worse than the big file: arm64 and x86_64 need a
   * positive signal on Android; every other Android gets the universal file; everything else is desktop mode.
   */
  function classify(env) {
    env = env || {};
    var ua = String(env.userAgent || ''), plat = String(env.platform || '');
    var arch = String(env.architecture || '').toLowerCase(), bits = String(env.bitness || '');
    var android = /android/i.test(ua) || String(env.uaPlatform || '').toLowerCase() === 'android';
    if (!android) return 'desktop';
    if (/armv[78]l/i.test(plat)) return 'universal'; // 32-bit userland, even on a 64-bit chip
    var both = plat + ' ' + ua;
    if ((arch === 'arm' && bits === '64') || /aarch64|arm64/i.test(both)) return 'arm64';
    if ((arch === 'x86' && bits === '64') || /x86[_-]64/i.test(both)) return 'x86_64';
    return 'universal';
  }

  /** The file to offer and why: { asset, kind: 'arm64' | 'universal' | 'x86_64' | 'desktop' }. */
  function pickAsset(release, env) {
    if (!release || !apks(release).length) return null;
    var kind = classify(env);
    var universal = findFile(release, 'universal');
    var want = kind === 'arm64' ? findFile(release, 'arm64-v8a') : kind === 'x86_64' ? findFile(release, 'x86_64') : null;
    if (want) return { asset: want, kind: kind };
    var asset = universal || findFile(release, 'arm64-v8a') || apks(release)[0];
    return { asset: asset, kind: kind === 'desktop' ? 'desktop' : 'universal' };
  }

  function formatSize(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '';
    var mb = bytes / 1e6; // decimal, like Android's file manager
    if (mb < 1) return Math.round(bytes / 1000) + ' KB';
    return (mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10) + ' MB';
  }

  function versionOf(tag) { return String(tag || '').replace(/^v/i, ''); }

  /** Keep the accessible name aligned with the visible words used for voice control. */
  function buttonLabel(a) {
    var label = a && typeof a.querySelector === 'function' && a.querySelector('[data-dl-label]');
    return (label && label.textContent.trim()) || w('button');
  }

  /** Preserve localized link copy when the release API supersedes the baked APK. */
  function releaseLabel(label, href, tag) {
    var old = /\/download\/v([^/]+)\//.exec(href || '');
    return label && old && tag ? label.replace(old[1], versionOf(tag)) : label;
  }

  /** Replace only the size suffix added by a previous release refresh. */
  function withSize(text, asset) {
    var size = formatSize(asset && asset.size);
    return text.replace(/, \d+(?:\.\d+)? (?:KB|MB)$/, '') + (size ? ', ' + size : '');
  }

  /** Use the page's own title so the verb stays in the right place for this language. */
  function buttonTitle(release, asset, title, href) {
    var localized = releaseLabel(title, href, release.tag_name);
    return withSize(localized || w('buttonTitle', { VERSION: versionOf(release.tag_name) }), asset);
  }

  function fileLabel(kind) {
    var f = FILES.filter(function (x) { return x.kind === kind; })[0];
    return f ? w('file.' + f.part) : kind;
  }

  /**
   * Everything the "download started" dialog shows, as plain data (the browser renders it with renderDialog).
   * releases: the usable releases, newest first (the first is `release`).
   */
  function buildDialog(release, env, releases) {
    var picked = pickAsset(release, env);
    if (!picked) return null;
    var desktop = picked.kind === 'desktop';
    var size = formatSize(picked.asset.size);
    var files = [];
    FILES.forEach(function (f) {
      var a = findFile(release, f.part);
      if (!a) return;
      var isPick = a.name === picked.asset.name;
      files.push({
        part: f.part, name: w('file.' + f.part), tech: f.part, size: formatSize(a.size), url: a.browser_download_url,
        picked: isPick, badge: isPick ? w(desktop ? 'recommended' : 'picked') : '',
      });
    });
    var older = recentReleases(releases || [release], 5).filter(function (r) { return r.tag_name !== release.tag_name; }).map(function (r) {
      return {
        version: versionOf(r.tag_name), date: String(r.published_at || '').slice(0, 10),
        files: FILES.map(function (f) {
          var a = findFile(r, f.part);
          return a ? { part: f.part, label: w('file.' + f.part), size: formatSize(a.size), url: a.browser_download_url } : null;
        }).filter(Boolean),
      };
    });
    var date = formatDate(release.published_at);
    var part = (FILES.filter(function (f) { return findFile(release, f.part) === picked.asset; })[0] || {}).part || '';
    var version = versionOf(release.tag_name);
    // Desktop: nothing is downloaded, so no "started" or "tap the file" lines; the QR leads.
    return {
      heading: desktop ? w('headingDesktop') : w('heading', { VERSION: version }),
      summary: desktop ? '' : [w('use.' + (desktop ? 'universal' : picked.kind)), part, size].filter(Boolean).join(' \u00b7 '),
      released: desktop ? w('latest', { VERSION: version }) + (date ? ' \u00b7 ' + w('released', { DATE: date }) : '') : (date ? w('released', { DATE: date }) : ''),
      retryUrl: desktop ? '' : picked.asset.browser_download_url,
      next: desktop ? '' : w('next'),
      pickTitle: w(desktop ? 'pickTitleDesktop' : 'pickTitle'),
      files: files,
      olderTitle: w('olderTitle'),
      older: older,
      allReleasesUrl: ALL_RELEASES,
      desktop: desktop,
      qr: desktop ? { title: w('qrTitle'), text: w('qrText') } : null,
    };
  }

  /** The dialog when GitHub's API has not answered: the baked version and link, no file list. */
  function fallbackDialog(version, url, desktop) {
    return {
      heading: desktop ? w('headingDesktop') : w('heading', { VERSION: version }),
      summary: desktop ? '' : w('use.universal') + ' \u00b7 universal',
      released: desktop ? w('latest', { VERSION: version }) : '',
      retryUrl: desktop ? '' : url,
      next: desktop ? '' : w('next'),
      pickTitle: '', files: [], olderTitle: '', older: [],
      allReleasesUrl: ALL_RELEASES, desktop: !!desktop,
      qr: desktop ? { title: w('qrTitle'), text: w('qrText') } : null,
    };
  }

  /** Browser only: resolves to the env pickAsset needs. Never rejects. */
  function detectEnv() {
    var n = typeof navigator !== 'undefined' ? navigator : {};
    var env = { userAgent: n.userAgent || '', platform: n.platform || '' };
    var d = n.userAgentData;
    if (!d) return Promise.resolve(env);
    env.uaPlatform = d.platform || '';
    if (typeof d.getHighEntropyValues !== 'function') return Promise.resolve(env);
    var timeout = new Promise(function (res) { setTimeout(res, 800); });
    var ask = d.getHighEntropyValues(['architecture', 'bitness', 'platform']).then(function (v) {
      env.architecture = v.architecture || ''; env.bitness = v.bitness || '';
      if (v.platform) env.uaPlatform = v.platform;
    }, function () {});
    return Promise.race([ask, timeout]).then(function () { return env; });
  }

  // ------------------------------------------------------------ browser wiring

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function fetchReleases() {
    try {
      var cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
      if (Array.isArray(cached) && cached.length) return Promise.resolve(cached);
    } catch (e) {}
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT_MS);
    return fetch(API, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        clearTimeout(timer);
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) {}
        return data;
      }, function (err) { clearTimeout(timer); throw err; });
  }

  /** Extract the APK ABI identifier from a download URL or filename. */
  function detectAbiFromHref(href) {
    var s = String(href || '').toLowerCase();
    if (/[-_]arm64[-_]v8a\.apk(?:[?#]|$)/.test(s)) return 'arm64-v8a';
    if (/[-_]armeabi[-_]v7a\.apk(?:[?#]|$)/.test(s)) return 'armeabi-v7a';
    if (/[-_]x86[_-]64\.apk(?:[?#]|$)/.test(s)) return 'x86_64';
    if (/[-_]universal\.apk(?:[?#]|$)/.test(s)) return 'universal';
    return 'unknown';
  }

  /** True on comparison or alternative landing pages (/compare, *-alternative). */
  function isComparePage(pathname) {
    var p = String(pathname || '').toLowerCase();
    return /\/compare(?:\/|$)|-alternative(?:\/|$)/.test(p);
  }

  /** Classify outbound store or releases anchor clicks by host/scheme (no loose substrings). */
  function classifyCtaHref(href) {
    var raw = String(href || '').trim();
    if (!raw) return null;
    if (/^obtainium:\/\//i.test(raw)) return 'obtainium_click';
    try {
      var u = new URL(raw);
      var host = u.hostname.toLowerCase();
      var path = u.pathname.toLowerCase();
      if (host === 'apps.obtainium.imranr.dev') return 'obtainium_click';
      if (host === 'orion.store') return 'orion_store_click';
      if (host === 'rookieenough.github.io' && /^\/orion-data(?:\/|$)/.test(path)) return 'orion_store_click';
      if (host === 'github.com' && /^\/kaos599\/maglev\/releases(?:\/|$)/.test(path) && !/^\/kaos599\/maglev\/releases\/download\//.test(path)) {
        return 'github_releases_click';
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  /** Allow only same-origin relative paths (not protocol-relative //) or https: URLs. */
  function isValidEndpoint(endpoint) {
    if (typeof endpoint !== 'string') return false;
    var s = endpoint.trim();
    if (!s) return false;
    if (s.charAt(0) === '/') return s.charAt(1) !== '/';
    try {
      return new URL(s).protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  /** True when a <details> summary/text mentions verifying checksums / SHA-256. */
  function isChecksumDetails(text) {
    return /verify|sha[- ]?256|checksum/i.test(String(text || ''));
  }

  /** Respect browser DNT and GPC privacy signals. */
  function isTrackingBlocked(nav) {
    if (!nav) return false;
    return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
  }

  /**
   * Cookieless, dependency-free CTA event helper.
   * Respects DNT/GPC, dispatches CustomEvent('maglev:cta') on window, and only
   * sends a beacon when the host explicitly sets window.MAGLEV_ANALYTICS_ENDPOINT.
   */
  function track(eventName, props) {
    try {
      var nav = typeof navigator !== 'undefined' ? navigator : null;
      if (isTrackingBlocked(nav)) return false;
      var page = typeof location !== 'undefined' && location.pathname ? location.pathname : '';
      var detail = { event: String(eventName || ''), page: page };
      if (props && typeof props === 'object') {
        for (var k in props) {
          if (Object.prototype.hasOwnProperty.call(props, k)) detail[k] = props[k];
        }
      }
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('maglev:cta', { detail: detail }));
      }
      var endpoint = typeof window !== 'undefined' ? window.MAGLEV_ANALYTICS_ENDPOINT : '';
      if (isValidEndpoint(endpoint) && nav && typeof nav.sendBeacon === 'function') {
        var payload = JSON.stringify(detail);
        var body = typeof Blob === 'function' ? new Blob([payload], { type: 'text/plain' }) : payload;
        nav.sendBeacon(endpoint.trim(), body);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function trackApkClick(href) {
    var abi = detectAbiFromHref(href);
    track('apk_download_click', { abi: abi });
    var page = typeof location !== 'undefined' && location.pathname ? location.pathname : '';
    if (isComparePage(page)) {
      track('compare_to_download_click', { abi: abi });
    }
  }

  function link(href, text, cls) {
    var a = el('a', cls || null, text);
    a.href = href; a.rel = 'noopener';
    return a;
  }

  function renderDialog(d) {
    var dlg = el('dialog', 'dlg');
    dlg.setAttribute('aria-labelledby', 'dlg-title');
    var inn = el('div', 'dlg-in');
    var close = el('button', 'btn small dlg-close', w('close'));
    close.type = 'button';
    close.addEventListener('click', function () { dlg.close(); });
    inn.appendChild(close);
    var h = el('h2', 'h3', d.heading); h.id = 'dlg-title';
    inn.appendChild(h);
    if (d.summary) inn.appendChild(el('p', 'dlg-sum', d.summary));
    if (d.released) inn.appendChild(el('p', 'dlg-date', d.released));
    if (d.retryUrl) {
      var again = el('p', 'dlg-again', w('didntStart') + ' ');
      again.appendChild(link(d.retryUrl, w('again')));
      inn.appendChild(again);
    }
    if (d.next) inn.appendChild(el('p', 'dlg-next', d.next));
    if (d.qr) {
      var q = el('div', 'dlg-qr');
      var img = el('img');
      img.src = BASE + 'qr-maglev.svg'; img.width = 176; img.height = 176; img.alt = w('qrAlt');
      q.appendChild(img);
      var qt = el('div');
      qt.appendChild(el('p', 'dlg-qr-title', d.qr.title));
      qt.appendChild(el('p', null, d.qr.text));
      q.appendChild(qt);
      inn.appendChild(q);
    }
    if (d.files.length) inn.appendChild(el('h3', 'dlg-h', d.pickTitle));
    var rows = el('ul', 'dlg-files');
    d.files.forEach(function (f) {
      var li = el('li');
      var a = link(f.url, null, 'dlg-row' + (f.picked ? ' picked' : ''));
      var main = el('span', 'dlg-row-main');
      main.appendChild(el('strong', null, f.name));
      main.appendChild(el('span', 'dlg-row-sub', f.tech + ' \u00b7 ' + f.size));
      a.appendChild(main);
      if (f.badge) a.appendChild(el('span', 'dlg-badge', f.badge));
      li.appendChild(a);
      rows.appendChild(li);
    });
    if (d.files.length) inn.appendChild(rows);
    if (d.older.length) {
      var det = el('details', 'older');
      det.appendChild(el('summary', null, d.olderTitle));
      d.older.forEach(function (r) {
        var v = el('div', 'ver');
        var head = el('p', 'ver-head');
        head.appendChild(el('span', 'ver-name', 'Maglev ' + r.version));
        if (r.date) head.appendChild(el('span', 'ver-date', ' ' + r.date));
        v.appendChild(head);
        var row = el('ul', 'ver-row');
        r.files.forEach(function (f) {
          var li = el('li');
          var a = link(f.url, f.part + ' \u00b7 ' + f.size);
          a.title = f.label; a.setAttribute('aria-label', f.part + ' \u00b7 ' + f.size + ', ' + f.label);
          li.appendChild(a); row.appendChild(li);
        });
        v.appendChild(row);
        det.appendChild(v);
      });
      inn.appendChild(det);
    }
    var all = el('p', 'ver-all');
    all.appendChild(link(d.allReleasesUrl, w('allReleases')));
    inn.appendChild(all);
    dlg.appendChild(inn);
    // Backdrop click: the dialog element itself is the backdrop area (its content fills the box).
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    // Track release asset and all-releases clicks inside the modal/sheet.
    dlg.addEventListener('click', function (e) {
      var a = e.target && typeof e.target.closest === 'function' ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || a.href || '';
      if (/\.apk(?:[?#]|$)/i.test(href)) trackApkClick(href);
      else {
        var cta = classifyCtaHref(href);
        if (cta) track(cta, {});
      }
    });
    return { dlg: dlg, close: close };
  }

  var state = null; // { release, list, env } once GitHub has answered
  var open = null;

  var envNow = null; // set once detectEnv answers

  function showDialog(opener, e) {
    if (typeof HTMLDialogElement === 'undefined') return;
    var desktop = !!envNow && classify(envNow) === 'desktop';
    if (desktop && e) e.preventDefault(); // an APK is useless on a computer: show the QR instead
    var d = state && buildDialog(state.release, state.env, state.list);
    if (!d) {
      var v = /\/download\/v([^/]+)\//.exec(opener.href || '');
      if (!v) return;
      d = fallbackDialog(v[1], opener.href, desktop);
    }
    if (open) { open.dlg.remove(); open = null; }
    var r = renderDialog(d);
    document.body.appendChild(r.dlg);
    document.documentElement.classList.add('dlg-lock');
    r.dlg.addEventListener('close', function () {
      document.documentElement.classList.remove('dlg-lock');
      r.dlg.remove();
      if (open === r) open = null;
      if (opener && opener.focus) opener.focus();
    });
    open = r;
    r.dlg.showModal();
    r.close.focus();
  }

  function applyRelease(release, picked) {
    var asset = picked.asset;
    document.querySelectorAll('[data-dl]').forEach(function (a) {
      var previous = a.href;
      a.href = asset.browser_download_url;
      if (a.getAttribute('data-dl') === 'link') {
        var name = releaseLabel(a.getAttribute('aria-label'), previous, release.tag_name);
        if (name) a.setAttribute('aria-label', name);
        if (a.title) a.title = releaseLabel(a.title, previous, release.tag_name);
      }
      if (a.getAttribute('data-dl') === 'main') {
        var label = a.querySelector('[data-dl-label]');
        if (label) label.textContent = buttonLabel(a);
        a.title = buttonTitle(release, asset, a.title, previous);
        a.setAttribute('aria-label', buttonLabel(a) + ', ' + withSize('Maglev ' + versionOf(release.tag_name), asset));
      }
    });
  }

  /** A translated page's own words and date format. English pages carry none and keep the defaults. */
  function readStrings() {
    var tag = document.getElementById('dl-strings');
    if (!tag) return;
    try {
      words = JSON.parse(tag.textContent);
      dateLang = document.documentElement.lang || '';
    } catch (e) {}
  }

  function init() {
    readStrings();
    // Wired at load, so a click before GitHub answers still shows the dialog (for the baked version).
    document.querySelectorAll('[data-dl]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        trackApkClick(a.getAttribute('href') || a.href || '');
        showDialog(a, e);
      });
    });
    // Outbound store & GitHub releases links (outside the dialog, which has its own listener).
    document.addEventListener('click', function (e) {
      var a = e.target && typeof e.target.closest === 'function' ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('data-dl')) return;
      if (typeof a.closest === 'function' && a.closest('dialog.dlg')) return;
      var cta = classifyCtaHref(a.getAttribute('href') || a.href || '');
      if (cta) track(cta, {});
    });
    // Checksum / SHA-256 verification <details> expand (site/index.html uses id="verify").
    document.querySelectorAll('details').forEach(function (det) {
      var summary = det.querySelector('summary');
      var label = (summary && summary.textContent) || det.textContent || '';
      if (det.id !== 'verify' && !isChecksumDetails(label)) return;
      det.addEventListener('toggle', function () {
        if (det.open) track('checksum_expand', {});
      });
    });
    try { var cs = document.currentScript; if (cs && cs.src) BASE = cs.src.replace(/[^\/]*$/, ''); } catch (e) {}
    var envP = detectEnv();
    // Desktop mode does not need GitHub: show the QR code as soon as we know it is not an Android phone.
    envP.then(function (env) {
      envNow = env;
      if (classify(env) !== 'desktop') return;
      document.querySelectorAll('[data-dl-qr]').forEach(function (q) { q.hidden = false; });
      document.querySelectorAll('[data-dl-note]').forEach(function (n) { n.hidden = true; });
      document.querySelectorAll('[data-dl-note-desktop]').forEach(function (n) { n.hidden = false; });
    });
    Promise.all([envP, fetchReleases()]).then(function (res) {
      var list = recentReleases(res[1], 5);
      var latest = list[0];
      if (!latest) return;
      var picked = pickAsset(latest, res[0]);
      state = { release: latest, list: list, env: res[0] };
      if (picked) applyRelease(latest, picked);
    }).catch(function () { /* the baked links stay */ });
  }

  return {
    STRINGS: STRINGS,
    pickLatest: pickLatest, pickAsset: pickAsset, detectEnv: detectEnv, formatSize: formatSize,
    recentReleases: recentReleases, buildDialog: buildDialog, fallbackDialog: fallbackDialog, formatDate: formatDate, versionOf: versionOf, buttonLabel: buttonLabel, releaseLabel: releaseLabel, buttonTitle: buttonTitle, fileLabel: fileLabel,
    detectAbiFromHref: detectAbiFromHref, isComparePage: isComparePage, classifyCtaHref: classifyCtaHref, isValidEndpoint: isValidEndpoint, isChecksumDetails: isChecksumDetails, isTrackingBlocked: isTrackingBlocked, track: track,
    classify: classify, init: init,
  };
});
