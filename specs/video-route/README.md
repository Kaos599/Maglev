# Video reads after a proxy change

A normal read can use a cached answer from the same route. A fresh read skips that cache and can join a running read on that route. The old read may finish later. Its formats remain associated with its original route and cannot satisfy a handoff on another one.

In Android, VideoRoutes compares the complete effective proxy address in memory, including login changes. Direct reads use a versioned key. A proxy gets a random identifier that expires on a route change or process restart. Neither the cache keys nor the job record carry the proxy address or a digest of its credentials. Legacy entries with no route are misses. VideoSites checks the route before starting yt-dlp and again before delivering results. A stale request reports the existing network error. VideoJobs requeues a stale answer even if the proxy changed while the cover was loading. PlaylistQueue checks the route when consuming the next entry’s read and again under the add lock. A stale read leaves that entry first in line for another pass. ReadCookies separates the same media URL across routes.

## Device check

Use two SOCKS5 routes with distinguishable exits and a cacheable page whose format URL identifies the exit. Read through A, switch to B and reopen within ten minutes. Only B's URL should appear. Repeat with A's reply held until after B starts, including Try again, a Quick card handoff and a job waiting to add. Release A last. Reopening through B must still give B's answer. Repeat by changing only the login on a proxy with account-specific exits.

The browser's WebView override has a separate completion callback. The browser stays closed after the 15-second wait. A late callback allows queued changes to run in order. If the callback never arrives, restart the app process before retrying. Starting another process-wide override while the previous one is unresolved could send a page through the wrong route.
