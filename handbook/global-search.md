# One search bar for downloads

**Recommendation for 1.9** — Let people choose where to search, then show what each result will do. A saved list called Books could combine Gutenberg, LibriVox, a public library directory and a personal indexer. Switching to Linux should leave the user's global switches untouched.

## What works today and what needs a decision

The dev registry declares 46 built-ins, six enabled by default and eight marked risky. These counts describe the source code, not an installed phone. Signed lists, adult visibility, personal servers and local choices change what is available. The [existing provider interface](../utils/search/types.ts) accepts JSON, RSS, HTML and Torznab. Gutenberg and LibriVox already return direct files. Jackett and Prowlarr already cover user-hosted Torznab servers.

| Source | How a person adds it | Where the query goes | Scope |
|---|---|---|---|
| Built-in | Turn on the source | Its configured provider | Existing |
| Jackett or Prowlarr | Connect a server and key | Their server | Existing |
| Public directory | Paste a static HTTPS page listing files | Fetch one page and filter filenames locally | Local draft |
| Site search | Paste a search URL with one query slot, such as `https://example.org/find?q={query}` | The enabled site receives the encoded query | Local draft |
| Ordinary website or video search | Save a site search shortcut | Open results in the browser only when tapped | Local draft |
| Structured catalog | Import a versioned JSON description and test a sample | Only the domains shown before activation | Later |

The draft accepts one HTML page up to 1 MiB and examines at most 5,000 links. It returns recognized same-host HTTPS file paths, excluding installers and links that require query parameters. It rejects redirects, login flows, custom scripts and cross-host file links. This will miss signed URLs, CDNs and pages rendered by JavaScript. Show a browser action for those sites instead of guessing a file. A directory sees the page request even when it never receives the search words. The host checks inspect written addresses and do not establish the final DNS destination.

## Import web sources

In **Settings → Search sources → Manage sources → Web sources**, choose **Import JSON** and select a local UTF-8 file up to 32 KB. Check the full addresses and what each site receives. Cancel leaves saved sources unchanged. Confirming adds the entire list with each switch off. Turn on only the sites you trust.

```json
{
  "version": 1,
  "sources": [
    { "kind": "directory", "name": "Public files", "url": "https://example.org/files/" },
    { "kind": "search", "name": "Books", "url": "https://example.org/books?q={query}" },
    { "kind": "website", "name": "Videos", "url": "https://example.org/videos?search={query}" }
  ]
}
```

Replace these examples with public addresses. A directory has no search parameters. File searches and website shortcuts take one parameter with the exact value `{query}`. No scripts, login details, headers or switches belong in the file. Only the fields shown above are accepted. Up to 12 web sources fit on a phone. A duplicate address, invalid entry or insufficient room stops the entire import. File selection and review make no requests to the listed sites.

The [Expo file handle](https://docs.expo.dev/versions/latest/sdk/filesystem/#filehandle) reads at most the limit plus one byte and closes after each attempt. Providers that do not offer a readable local file can be used by saving a local copy first.

## Interaction

| Current friction | Local experiment | Further decision |
|---|---|---|
| Long On and Off lists ahead of the indexer action | Manage sources groups setup and search options. Filter beside Find a source narrows the list by category. On, Off and Risky show totals above their rows. Eight entries mount per page after filtering | Put custom and built-in sources in the same searchable manager as the collection grows |
| Repeatedly toggling sources | Choose a source list and category in Sort and filter. Edit lists in Search sources. Intersect list members with enabled, available and permitted sources | Offer recent lists and per-list ordering only if useful |
| Torrent terminology on mixed results | Search files and torrents. Result filters include Files, Torrents, Videos and With page. Videos can be files or torrents. With page includes rows with a source page | Offer standalone Pages only when a provider can return them |
| Different kinds of result compete for attention | Results use FlashList. Rows show file or torrent, source, media icon and size. Only torrents show peer counts. Tap the current sort beside Watch to reorder | Consider showing host names when source names conflict |

Keep the three kinds of result distinct. A direct file opens the download sheet. A torrent opens file selection. A page opens the browser. Do not merge unrelated files because their names match. Keep private torrents separate. Use a stable source ID and item ID for file identity. Avoid putting search terms, credentials or full signed URLs in diagnostics.

**Example flow** — Add a directory, test it, switch it on, then put it in Books. Search for a filename in Books. Disable the directory and repeat. If that was the last eligible source, show an empty state and make zero requests. Deleting the active list should clear the query before broadening the selection. Tests and changes to sources should never silently start downloads.

## Which upstream ideas transfer

- [Getter's site files](https://github.com/Boostryx/getter/blob/690e901c8d1743621f5a2ec3505551ab4c28a469/app/src/main/java/com/getter/search/added/SiteFile.kt) use jsoup and SnakeYAML Engine for a subset of Jackett-style definitions. This is a parser for described sites. A bare homepage does not supply a search contract. Keep Torznab for complex authenticated sources. Start with declarative, previewable formats for everyone else.
- [Getter's watcher](https://github.com/Boostryx/getter/blob/690e901c8d1743621f5a2ec3505551ab4c28a469/app/src/main/assets/scripts/mdm_page.js) and [bridge](https://github.com/Boostryx/getter/blob/690e901c8d1743621f5a2ec3505551ab4c28a469/app/src/main/assets/scripts/mdm_shim.js) adapt Mister Download Manager. The bridge has 291 tokens, including 12 wildcard patterns. Only 60 literal entries overlap Maglev's original 87 registered types. Neither list covers the other.
- [Mister Download Manager's watcher](https://github.com/anefzaoui/misterdownloadmanager/blob/d891c222688a5488372048307d20342723438534/extension/page.js) looks at the event path, download attribute and decoded last path segment. Its [capture preferences](https://github.com/anefzaoui/misterdownloadmanager/blob/d891c222688a5488372048307d20342723438534/docs/options-file-types.md) include site exceptions and custom extensions. Reuse these ideas independently. Leave existing WebView navigation intact. Avoid replaying a click that might submit the same action twice.
- Treat [download names](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/a#download) as hints. The draft adds decoded paths and explicit file hints to passive scanning, increasing recognized anchor types from 72 to 103. Keep [WebView bridge boundaries](https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges) separate from site configuration. Never run imported code.

## What to validate next

1. Compare a static directory, a search page returning real links, an empty response and a JavaScript-only page. Test slow sources, Stop, missing members and deletion while searching. A page that returns no files should not be advertised as compatible.
2. Before broad imports, bound concurrent requests globally and by host. The current aggregator dispatches eligible providers together. Measure time to first usable result, requests per query and cancelled work before choosing a limit.
3. For import and export, include names, public templates, version and capabilities. Leave subscriptions off on import. Keep credentials, history and permission choices local. Reject unknown operations and show a preview before activation.
4. Test GoFile separately. Distinguish a missing anchor from an interrupted WebView transfer and from an unsupported playlist. Check a public Instagram carousel separately from browser discovery. A missing thumbnail does not establish a failed download.
