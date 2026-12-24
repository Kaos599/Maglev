package com.maglev.engine.browser

import android.util.Log
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/** Each replacement WebView starts with its own provider defaults and no registered script. */
internal class BrowserDesktop(private val mobileAgent: String) {
    private var script: ScriptHandler? = null
    private var mobileHints: UserAgentMetadata? = null

    /** Compute once for both request tracking and WebView. */
    fun agent(desktop: Boolean): String = if (desktop) mobileAgent.replace(Regex("\\(Linux; Android[^)]*\\)"), "(X11; Linux x86_64)")
            .replace(" Mobile", "").replace(" Version/4.0", "") else mobileAgent

    /** Install the layout before changing the agent, which can itself restart a pending navigation. */
    fun applyTo(view: WebView, desktop: Boolean, agent: String) {
        try {
            if (desktop && script == null && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                script = WebViewCompat.addDocumentStartJavaScript(view, VIEWPORT, setOf("*"))
            } else if (!desktop) {
                script?.remove()
                script = null
            }
        } catch (e: RuntimeException) {
            Log.w("MaglevBrowserView", "Desktop viewport registration failed: ${e.javaClass.simpleName}")
        }
        val settings = view.settings
        // Capture hints before a custom agent changes the provider's defaults.
        // https://developer.android.com/reference/androidx/webkit/WebSettingsCompat#setUserAgentMetadata(android.webkit.WebSettings,androidx.webkit.UserAgentMetadata)
        if (desktop && mobileHints == null) {
            try {
                if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
                    mobileHints = WebSettingsCompat.getUserAgentMetadata(settings)
                }
            } catch (e: RuntimeException) {
                Log.w("MaglevBrowserView", "Cannot read browser hints: ${e.javaClass.simpleName}")
            }
        }
        mobileHints?.let { original ->
            try {
                val hints = if (desktop) desktopHints(original) else original
                WebSettingsCompat.setUserAgentMetadata(settings, hints)
            } catch (e: RuntimeException) {
                Log.w("MaglevBrowserView", "Cannot update browser hints: ${e.javaClass.simpleName}")
            }
        }
        settings.userAgentString = agent
    }

    /** Preserve the provider's real browser versions while matching the Linux desktop agent. */
    private fun desktopHints(original: UserAgentMetadata): UserAgentMetadata {
        val builder = UserAgentMetadata.Builder(original).setMobile(false).setPlatform("Linux")
            .setPlatformVersion("").setArchitecture("x86").setBitness(64).setModel("")
        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA_FORM_FACTORS)) {
            builder.setFormFactors(listOf(UserAgentMetadata.FORM_FACTOR_DESKTOP))
        }
        return builder.build()
    }

    companion object {
        const val RESTORE = """
            if (typeof window.__maglevDesktop === 'function') window.__maglevDesktop();
        """

        // A wide WebView still honours width=device-width. Leave zoom to overview mode and pinch.
        const val VIEWPORT = """
            (function() {
              if (window !== window.top || document.contentType !== 'text/html' || window.__maglevDesktop) return;
              var selector = 'meta[name="viewport" i]';
              var saved = new Map(), inserted = null, injected = false;
              var timer, next = 0, burst = 0;
              function restore(state, tag) {
                if (tag.content === state.written) {
                  if (state.original === null) tag.removeAttribute('content');
                  else tag.content = state.original;
                }
                saved.delete(tag);
              }
              // A page can reuse our tag. Leave that node to the page and patch it like any author tag.
              function releaseAdoptedTag() {
                if (inserted && (!inserted.matches(selector) || inserted.content !== 'width=1280')) {
                  inserted = null;
                }
              }
              function apply() {
                releaseAdoptedTag();
                timer = null;
                var tags = document.querySelectorAll(selector);
                var missing = !tags.length;
                if (missing && !document.head) return;
                observer.disconnect();
                saved.forEach(function(state, tag) {
                  if (!tag.isConnected || !tag.matches(selector)) restore(state, tag);
                });
                if (missing) {
                  inserted = document.createElement('meta');
                  injected = true;
                  inserted.name = 'viewport';
                  inserted.content = 'width=1280';
                  document.head.appendChild(inserted);
                }
                if (inserted && tags.length > 1) inserted.remove();
                tags.forEach(function(tag) {
                  if (tag === inserted) return;
                  var state = saved.get(tag);
                  if (state && state.written === tag.content) return;
                  var keep = tag.content.split(/[,;]/).filter(function(part) {
                    // Allow overview and pinch, keeping generous author zoom limits.
                    var max = /^\s*maximum-scale\s*=\s*(.*)/i.exec(part);
                    if (max) return parseFloat(max[1]) >= 5;
                    return part.trim() && !/^\s*(width|initial-scale|minimum-scale|user-scalable)\s*=/i.test(part);
                  });
                  var written = ['width=1280'].concat(keep).join(',');
                  saved.set(tag, {original: tag.getAttribute('content'), written: written});
                  if (written !== tag.content) tag.content = written;
                });
                observer.observe(document, {childList:true, subtree:true, attributeFilter:['name','content']});
              }
              // Coalesce opposing writes, backing off to one repair every two seconds.
              var observer = new MutationObserver(function(records) {
                if (timer || !records.some(function(r) {
                  if (r.type === 'attributes') return r.target === inserted || r.target.matches(selector) || saved.has(r.target);
                  return [r.addedNodes, r.removedNodes].some(function(nodes) {
                    return Array.prototype.some.call(nodes, function(n) {
                      return n.nodeType === 1 && (n.matches('head,' + selector) || n.querySelector(selector));
                    });
                  });
                })) return;
                var now = performance.now();
                burst = now < next ? Math.min(10, burst + 1) : 0;
                var delay = burst < 4 ? 0 : Math.min(2000, 50 * Math.pow(2, burst - 4));
                next = now + delay + 100;
                if (delay) timer = setTimeout(apply, delay);
                else apply();
              });
              window.__maglevDesktop = function() {
                clearTimeout(timer);
                releaseAdoptedTag();
                observer.disconnect();
                if (inserted) inserted.remove();
                // Chromium retains the last applied width after removal. An empty viewport would
                // override a new author tag, so reset only when there is no viewport left.
                var tags = document.querySelectorAll(selector);
                if ((injected || saved.size) && !tags.length) {
                  var reset = document.createElement('meta');
                  reset.name = 'viewport';
                  reset.content = '';
                  (document.head || document.documentElement).appendChild(reset);
                  reset.remove();
                }
                // A write to an older tag can win over a viewport appended before observer delivery.
                // Replay the last viewport after restoring any earlier ones in the document.
                var latest = tags.length > 1 && saved.size ? tags[tags.length - 1] : null;
                saved.forEach(restore);
                if (latest && latest.hasAttribute('content')) latest.setAttribute('content', latest.content);
                delete window.__maglevDesktop;
              };
              observer.observe(document, {childList:true, subtree:true});
              apply();
            })();
        """
    }
}
