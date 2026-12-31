---
title: "Search files, torrents, videos and audio"
description: "Pick YouTube or SoundCloud, search files and torrents, or connect Jackett or Prowlarr."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>Quick answer:</strong> Type a title in the <strong>Search</strong> tab. Maglev searches the enabled sources that match your filters.
</div>

## Choose where to search

The **Search provider picker** is on by default. To keep a plain search box for files and torrents, turn it off in **Settings → Search sources → Options**. Turning it off cancels a media search and keeps the words you typed. Submit them again to search your file and torrent sources.

Tap **All** on the left of the search box to choose a destination before typing. **Files and torrents** uses the sources you enabled in **Settings → Search sources**. Choose **YouTube** or **SoundCloud** to search one service, or **All media** to send your search to both. Changing the destination keeps your words in the box.

For media, tap the arrow to search. Each service returns up to ten results at first. Tap **Load more** below the last result for up to twenty more from each service. Tap a result to see its artwork and details. The download arrow opens the available formats. Choose a quality before starting the download.

**Bilibili** is experimental. A result may have only an ID, and some searches may fail. Website shortcuts open in the browser.

## Search and filter

Tap the filter icon at the top of **Search** to open **Sort and filter**. Choose a category or source list, then tap **Apply**. You can do this before typing a title. Above the results you can see how many sources answered.

To make a list, go to **Settings → Search sources → Lists → New list**. Give it a name, choose sources and tap **Save**. Go back to **Sort and filter** to pick it. Only sources in the list that are on and cover your category can answer. If none match, try a different category or turn on a source in that list.

Once you have results, tap the current sort above the list to change the order. The **Source** filter shows matches from a single source.

- **Files** and **Torrents** separate direct downloads from torrents. Only torrents show peer counts.
- **Videos** includes both files and torrents. Maglev uses the file extension when available for direct files, and the category or title for torrents.
- **With page** shows results that have a source page. Tap a result, then **Open page** to view it in the browser.
- **Watch** is available when the background search can use the same sources and the result type is **All**.

- **Best match** (the default) puts results that contain every word you typed first, then the most shared.
- **Most shared** sorts by seeders.
- The size slider hides results that are too small or too big, and **Custom size** takes an exact range such as 1.5 GB to 4 GB.
- **Hide torrents no one is sharing** removes results with zero seeders.
- **Reset** selects all enabled sources, all categories and the default result filters. Tap **Apply** to use these choices or **Cancel** to keep your current search.

Open a torrent to choose its files in **Add torrent**. A direct file opens the download screen.

## Sources

Use **Find a source** to search the full group by name. Tap **On**, **Off** or **Risky** to switch groups. Each group scrolls continuously. Choose **Options** to change the settings below.

- **Show adult sources** keeps 18+ sources hidden until you turn it on. Their results then appear under the **Adult** chip; **Include adult results in All** mixes them into normal results.
- **Warn about risky sources** marks results from sources known for bad uploads.
- A source that fails repeatedly rests for a few minutes and stops slowing the search.
- **Clear robot-check passes** forgets the "I'm not a robot" checks a site remembered.
- Free books from Project Gutenberg and audiobooks from LibriVox are sources too. They open as normal file downloads, not torrents.

## Public file directories and site search

In **Settings → Search sources → Add**, add a public directory to match filenames on your phone. Maglev requests the page and keeps your search words on your phone. A site search URL with `{query}` sends your search words to the site. New web sources start off. Open one under **Off** to check its address and use **Test** before turning it on. Website shortcuts only send a query when you choose that site.

## Jackett and Prowlarr

If you run your own indexer, add its Torznab address in **Settings → Search sources → Add → Connect Jackett or Prowlarr**. Its results appear beside the public ones.

## Sources update themselves

The source list is signed and updated without an app update. Check the time under **Settings → Updates → Search sources and trackers**, or tap it to check now.

## Why are there no results?

Most empty searches are sources, filters or wording: a source that is off or did not answer cannot return anything, and the size, seeder and source filters can hide what did arrive. Read the sources line under the count, then loosen the filters or turn on more sources.

- Try fewer, shorter words.
- Turn on more sources.
- Check the sources line: a site that did not answer is named there with its reason. Tap it to see which sources failed and why (no connection, no answer in time, a bot check, or a quick check needed).
- Raise **Wait for slow sources** in **Settings → Search sources → Options** if a slow site keeps timing out.
- Adult results need **Show adult sources** on, then the **Adult** chip or **Include adult results in All**.
- Clear the size range and source filter, and turn off **Hide torrents no one is sharing**, in **Sort and filter**.
- **Trusted uploaders only** hides ordinary uploads on The Pirate Bay; turn it off in **Settings → Search sources → Options** to see them.
- Pick **All** if the category chip (Movies, TV, Anime, Music) has no source covering it.
