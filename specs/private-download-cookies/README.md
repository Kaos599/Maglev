# Downloads from a private tab

You sign in to a site inside a private tab and tap a file there. The download has to go out with that sign-in, or the site refuses it. It must never go out with your normal sign-in, nor with the one of another private session, and nothing of it may be saved. When private browsing ends, its cookies have to leave the disk at once and not at Maglev's next start. Private browsing can end between the tap and the moment the cookies are read, which is why this has a model.

One rule for every phone: a download carries what the tab it was tapped in would have sent, and nothing from any other session. A download that is running when private browsing closes keeps its cookies in memory until it ends.

Check it:

```bash
node scripts/check-models.js specs/private-download-cookies
```

## States

```mermaid
stateDiagram-v2
  state "On the page" as New
  state "Tapped" as Tapped
  state "Reading that session's cookies" as Reading
  state "Goes out with them" as With
  state "Goes out without" as Without
  [*] --> New
  New --> Tapped: you tap the file
  Tapped --> Reading: the session is still open
  Tapped --> Without: private browsing was closed
  Reading --> With: still open
  Reading --> Without: closed meanwhile
  With --> Without: Android closes Maglev
```

## Rules

| Rule | In plain words |
|---|---|
| `OwnJarOnly` | A download holds the cookies of the private session its page belonged to, or none. |
| `NoneAfterClose` | A read that ends after that session closed gives nothing. |
| `WorksWhileOpen` | A read that ends while that session is open gives its cookies. |
| `NothingSaved` | No cookie of a private session is written to disk with a download. |
| `OpenJarStays` | The cookies of the session that is open are never emptied under it. |
| `ClosedIsEmptied` | Once a private session is over its cookies leave the disk, also when Maglev is never closed. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PrivateJar.cfg` | The page tells its session; a read takes that session's jar, and checks before and after that it is open. | Expected to pass. |
| `OneJar.cfg` | The same with several private tabs in one session. | Expected to pass. |
| `SendNone.cfg` | A private download never carries a cookie. | `WorksWhileOpen` breaks: you open a private tab, tap the file, and it goes out without the sign-in you made. |
| `LiveSession.cfg` | A read takes whichever private session is open now. | `OwnJarOnly` breaks: you tap, close private browsing, open it again, and the old file gets the new session. |
| `FallBack.cfg` | With the private jar gone, the normal one is read. | `OwnJarOnly` breaks: you tap and close private browsing, and your normal sign-in goes out. |
| `CheckOnce.cfg` | The session is checked only before the cookies are read. | `NoneAfterClose` breaks: private browsing closes during the read, and its cookies still go out. |
| `EpochPerView.cfg` | On a phone without profiles the session is known by the marker's number now, which grows with every private tab. | `WorksWhileOpen` breaks: you open a second private tab, and a file on the first one goes out without its sign-in. |
| `DeleteOnly.cfg` | Closing the last private tab only asks for its profile to be deleted. | `ClosedIsEmptied` breaks: the WebView refuses to delete a profile it used since Maglev started, so the sign-in stays on disk for as long as Maglev runs. |
| `KeptOnDisk.cfg` | The cookies are saved with the download. | `NothingSaved` breaks. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouOpenPrivateTab` | `MaglevBrowserView.applyPrivate`: `PrivateProfiles.viewOpened` and `keepJar`, or `PrivateMarker.mark`, which starts a session only when no private view was open. |
| `YouClosePrivateTab` | `MaglevBrowserView.releasePrivacy`: `PrivateProfiles.viewClosed` ends the session, so `jarFor` answers nothing from then on; `PrivateMarker.unmark` does the same for the one jar. |
| `JarEmptied` | `PrivateProfiles.empty`, posted to the main thread by `viewClosed` after the WebView is destroyed. Chromium may end the page a moment later, so the cookies are removed once more after a second. Without profiles: `PrivateMarker.runCleanup`, which empties the one jar. |
| `NextStartSweeps` | `PrivateProfiles.sweep` deletes the profiles of earlier runs. |
| `YouTapFile` | The `session` beside `private` on `onPage`, `onFound` and `onDownloadRequest`, noted when the page started (`documentSession`). `buildDownloadHeaders` hands it on. |
| `ReadStarts`, `ReadEnds` | `DownloadCookies.readPrivate`: `jarOf` before, `sessionOpen` after. Both ask under the lock; the cookies are read outside it. |
| `Sent` | The headers go to the engine, which keeps them in memory (`http_dl/driver.rs`) and never in a saved record. |
| `AndroidClosesMaglev` | Android does this. No Maglev code runs. |

## What stays on disk until the next start

With profiles, the folder of a closed private session stays until Maglev starts again: `deleteProfile` throws for a profile that was loaded in this run. `PrivateProfiles.empty` empties it when the last private tab closes.

- **WebView with `DELETE_BROWSING_DATA`:** cookies, the page cache, local storage, IndexedDB, saved files of sites, cache storage and service workers are removed.
- **Older WebView:** cookies, local storage, IndexedDB, saved files of sites and the page cache are removed. No public call removes cache storage and service workers, so those can stay.
- **Either way:** the emptied files themselves, and the network stack's own notes (which hosts asked for https only, which speak HTTP/3) until the folder is deleted. Android may still hold deleted bytes on the storage chip, as for any deleted file.
- **When Maglev is killed before the emptying ran,** everything stays until the next start.

## What the model leaves out

- A jar that can't be reached. `PrivateProfiles.keepJar` can fail, and a read can throw: the file then goes out without cookies though its session is open, so `WorksWhileOpen` does not hold there. The answer says `unreadable` and not `closed`. The emptying then opens the profile by its name.
- A file of a normal tab. It is saved with no private session at all (`openTarget` in `app/browser.tsx` takes both answers from the tab the file came from, not from the tab on screen), and is never given one.
- The words for a refused file. The browser's file sheet and quality sheet say that no sign-in went along; a batch and Add a link show the usual words.

- What the jar holds. On a phone without profiles there is one jar: private browsing does not empty it at the start, so the private tab itself begins signed in as you, and a download from it sends what the tab sends. When the last private tab closes, the whole jar is emptied; a private tab opened again before that finished shares what is left in it.
- That cleanup's own steps, and every read that is not a private download. They stay shut while the marker is set: see [video-sites-cookies](../video-sites-cookies/README.md).
- Which cookies fit which address. That is a pure choice, made the same way for every download (`DownloadCookies.entries`, `pick_cookie`).
- The one jar of a phone without profiles under `OpenJarStays`. The cleanup at start can still empty it just after you opened a private tab: that tab loses its first cookies, and nothing leaks. The rule is about phones with profiles.
- An emptying or a delete that fails. **Clear browsing data** and the next start try again, and no later session gets the profile's name.
