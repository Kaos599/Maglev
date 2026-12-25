# Downloads from a private tab

You sign in to a site inside a private tab and tap a file there. The download has to go out with that sign-in, or the site refuses it. It must never go out with your normal sign-in, nor with the one of another private session, and nothing of it may be saved. Private browsing can end between the tap and the moment the cookies are read, which is why this has a model.

One rule for every phone: a download carries what the tab it was tapped in would have sent, and nothing from any other session.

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
  state "Goes out without, and says why when refused" as Without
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
| `NothingSaved` | No cookie of a private session is written to disk. |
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
| `KeptOnDisk.cfg` | The cookies are saved with the download. | `NothingSaved` breaks. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `YouOpenPrivateTab` | `MaglevBrowserView.applyPrivate`: `PrivateProfiles.viewOpened` and `keepJar`, or `PrivateMarker.mark`, which starts a session only when no private view was open. |
| `YouClosePrivateTab` | `MaglevBrowserView.releasePrivacy`: `PrivateProfiles.viewClosed` lets go of the jar before it deletes the profile; `PrivateMarker.unmark` ends the session before the cleanup empties the one jar. |
| `YouTapFile` | The `session` beside `private` on `onPage`, `onFound` and `onDownloadRequest`, noted when the page started (`documentSession`). `buildDownloadHeaders` hands it on. |
| `ReadStarts`, `ReadEnds` | `DownloadCookies.readPrivate`: `jarOf` before, `sessionOpen` after. Both ask under the lock; the cookies are read outside it. |
| `Sent` | The headers go to the engine, which keeps them in memory (`http_dl/driver.rs`) and never in a saved record. |
| `AndroidClosesMaglev` | Android does this. No Maglev code runs. |

## What the model leaves out

- What the jar holds. On a phone without profiles there is one jar: private browsing does not empty it at the start, so the private tab itself begins signed in as you, and a download from it sends what the tab sends. When the last private tab closes, the whole jar is emptied.
- That cleanup's own steps, and every read that is not a private download. They stay shut while the marker is set: see [video-sites-cookies](../video-sites-cookies/README.md).
- Which cookies fit which address. That is a pure choice, made the same way for every download (`DownloadCookies.entries`, `pick_cookie`).
- A failed delete of a profile. The next start deletes it, and no later session gets its name.
