---
title: "Using Maglev's built-in browser"
description: "Use Maglev's built-in Android browser to open pages, detect videos, audio, and downloadable files, and manage tabs, bookmarks, and browsing history."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>Quick answer:</strong> Open the page in the <strong>Browser</strong> tab, play the video, then pick it in <strong>Found</strong>. Ads are blocked by default.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="The Browser tab on a new install: the address bar, one tab, and the start page with No bookmarks yet." width="540" height="1200" loading="lazy" />
</figure>

Maglev's **Browser** tab is a browser built around downloading: it blocks ads and trackers by default and watches pages for videos, streams and files you can save.

To find a browser option, open **⋮ → Browser settings** and type in **Search browser settings**. Try “private tabs” or “toolbar shortcut”. Results include browser options and saved password settings. Use the main **Settings** tab to search the whole app.

## Open and move around

Type an address or search words in the bar, or tap it to pick a bookmarked or recent page. It tries HTTPS first and falls back to HTTP only when the site does not answer.

- **New tab** keeps your current page open. **Home** resets the current tab to the start page and clears its Back and Forward history.
- Hold a link and choose **Open in private tab**. When you enter private browsing, Maglev keeps your regular tabs aside. Opening a link this way from a regular tab needs a browser that supports separate profiles.
- Choose **Browser settings** in the menu for changes across sites.
- Swipe the address bar left or right to switch tabs, or down to see them all.
- Pull down on a page to reload it.
- Tabs can be grouped, and a group collapses into one row.
- **Find in page**, **Desktop site** and text size live in the page menu and browser settings.
- **Save as PDF** in the page menu opens Android's print screen for the page. Pick **Save as PDF** there, then a folder. The file is named after the page. Wait for the page to load first, and scroll down once on pages that load as you scroll.
- **Dark pages** darkens sites that only have a light look.
- Set your own search engine, such as SearXNG or Kagi, in **Settings → Browser → General**.

## Save videos and files from a page

Play a video on a page, then open the **Found** list and tap the video to pick a quality or download it. A site that sends the video in small stream pieces is combined into one playable file when it finishes. DRM-protected streams cannot be saved.

Long-press a video or a link for a direct menu too. Files a page offers land in the **Found** list, where you can add them one at a time or together. A PDF shown inside a page is listed too, whatever its address looks like. The download button over the page opens it. The number is how many files the page has, and the sign follows the files and videos you started from that page, not torrents: a line while they download, a pause sign, a check when one finishes, and a warning if one fails. Downloads keep the page's cookies and referrer, so sites that check where a file came from still work.

In the **Found** list:

- **Scan again** (the circular arrow at the top) looks for files the page added since. Nothing listed goes away, and your order, filters and ticks stay. **Show** takes you to the new files, which are marked **New**. Files you removed stay removed, unless the list is empty.
- **Select**, then **Select all**, ticks everything your filters show. Streams, apps, files already in Transfers and, with a size limit on, files of unknown size are left out. Tap **Why?** to see how many of each.
- **Add to queue** puts the ticked files in Transfers under **Not started**, in your usual folder. **Download** lets you check names and the folder first. Many files are fine: they start a few at a time, as set in **Downloads at once**.
- **Sort and filter** sorts by size, newest, name or the order the files were found in. Turn on **All images** there to list small pictures and page backgrounds too, in this tab.

One page can list 500 files. After that, new files push out the oldest.

## Tabs, bookmarks and history

- **Bookmarks**: add from the page menu, then search, rename or remove them. Import and export work with other browsers' HTML files.
- **Folders**: tap **Choose folder** on the "Bookmark added" message, or open a saved bookmark. On the Bookmarks screen, long press to select bookmarks, then **Move to**. Folders are one level deep, and deleting one keeps its bookmarks.
- **Site icons**: bookmarks and start page tiles show a site's icon after you have opened it in Maglev's browser. Private tabs save none, and no icon service is used. Clearing browsing data removes them.
- **History**: search it, clear it, or turn saving off. **Clear history when Maglev closes** is in **Settings → Browser → Privacy and site data**.
- **Private browsing**: keeps no history and does not reopen your tabs. When you turn it off, Maglev signs you out of every site in its browser, so keep it on while you are signed in somewhere you care about. Cookies and cached pages from sites you visited in private mode are cleared; site storage and third-party cookies can stay.
- **Start page**: folders and bookmarks, the sites you visit most, and recent pages.

## Privacy

Maglev's browser sends the Global Privacy Control signal, which asks sites not to sell or share your data. It also strips tracking from links, hides "open in app" banners, and blocks known crypto-mining scripts.

For ads, pop-ups and per-site choices, see [Ad blocking and browser privacy](/maglev/docs/guides/ad-blocking-and-privacy).

## Phones without a WebView

If Android System WebView is turned off or missing, Maglev hides the browser and says so. Downloads, torrents and video links keep working.
