# Cookies from other sites, for one site

Maglev's browser refuses cookies from other sites. A few players and sign-ins sit inside a page but come from another site and don't work without them, so the page menu has "Allow cookies from other sites", for the site you are on and no other. WebView has one such switch per tab, not one per page, and it reports a new page a moment after the page is there. The model checks that the switch is already right when a page's first requests go out, that it goes back when the tab moves to another site, and that a navigation that ends with no page (a download, Stop, a failure) doesn't leave it wrong.

Check it:

```bash
node scripts/check-models.js specs/browser-site-cookies
```

## States

```mermaid
stateDiagram-v2
  state "Blocked page, cookies blocked" as Blocked
  state "Leaving a blocked page for an allowed site, cookies allowed" as Early
  state "Allowed page, cookies allowed" as Allowed
  state "Leaving an allowed page for a blocked site, cookies blocked" as Strict
  [*] --> Blocked
  Blocked --> Early: a navigation to an allowed site begins
  Early --> Allowed: its page starts
  Early --> Blocked: no page comes, Stop, or ten seconds
  Allowed --> Strict: a navigation to another site begins
  Strict --> Blocked: its page starts
  Strict --> Allowed: no page comes, or Stop
  Blocked --> Allowed: you turn the switch on
  Allowed --> Blocked: you turn the switch off
```

## Rules

| Rule | In plain words |
|---|---|
| `SettledPageKeepsItsRule` | With nothing on its way, cookies from other sites work exactly when the page in the tab is on the list. |
| `BlockedPageStartsBlocked` | A page not on the list never starts with them allowed, for every navigation Maglev is told about. |
| `AllowedPageStartsAllowed` | A page on the list starts with them allowed, so its player works on the first load. The one exception: the tab has already been open early for ten seconds in all over the page you are leaving, because that site or others you tried from it were slow to answer. Time with nothing on its way doesn't count. |
| `LeavingEnds` | A blocked page can't stay open with cookies allowed because the site you are going to never answers. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `BeforeThePage.cfg` | Moves the switch when a navigation begins, takes it back when the navigation ends with no page, and leaves a blocked page open for ten seconds at most. | All rules hold. |
| `AtPageStart.cfg`, `AtPageStartLeaves.cfg` | Moved the switch when WebView reports the page start. | `AllowedPageStartsAllowed` breaks: the player's first requests left without cookies. `BlockedPageStartsBlocked` breaks the other way round. |
| `NeverEnds.cfg` | Never took back a navigation that turned into a download. | `SettledPageKeepsItsRule` breaks: the page that stayed keeps the rule of the site the file came from. |
| `RefusalUnsaid.cfg` | Waited for WebView to report the end of a redirect Maglev itself refused (another app, a magnet link, a listed address). | `SettledPageKeepsItsRule` breaks: the report names the refused address, not the one the tab was going to, so the page that stayed keeps the other site's rule. |
| `ClockRunsOn.cfg` | Let the ten seconds run on after the navigation was over. | `AllowedPageStartsAllowed` breaks: a file or Stop uses up the time, and the next link to the player starts without cookies. |
| `NoLimit.cfg` | Had no ten second limit. | `LeavingEnds` breaks. The limit counts once until another site is shown, so a page can't start it again by navigating over and over or by reloading itself. |
| `IgnoresLateStart.cfg` | Dropped a page start that arrived after the next navigation had begun. | `LeavingEnds` breaks: the site before it still counts as the one shown, and the limit never starts. |

## Actions and the code they stand for

`SiteCookies` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/SiteCookies.kt`. Everything here runs on the main thread, one task at a time.

| Action | Code |
|---|---|
| `YouSwitch` | `app/browser.tsx` `toggleSiteCookies`, then the `crossSiteAllowHosts` prop: `SiteCookies.setHosts` |
| `Begin` | `MaglevBrowserView.kt` `expectMain`, which every navigation Maglev approves goes through: `SiteCookies.begin` |
| `PageMoves`, `PageComes`, `NoPage` | WebView does these. No Maglev code runs. |
| `PageStart` | `onPageStarted` and `acceptDocument`: `SiteCookies.shows`, then `SiteCookies.started`. When `PageCallbacks.start` says a newer navigation has begun, only `shows` runs |
| `NoPageReport` | `onPageFinished` and `onReceivedError` with the address the tab was going to: `SiteCookies.ended`; `onDownload`: `SiteCookies.downloaded` |
| `RedirectRefused` | `shouldOverrideUrlLoading`, where it refuses a redirect: `SiteCookies.refused` |
| `YouStop` | `MaglevBrowserView.stop`: `SiteCookies.stopped` |
| `TimeUp` | the timer `SiteCookies.count` runs while the tab is open early, for what is left of the ten seconds |

## What the model leaves out

- Form posts and a page's own history.back() are here (`PageMoves`), but only the first two rules' settled half covers them: WebView asks nobody before they begin, so the switch moves at the page start.
- While the tab leaves a blocked page for an allowed site, that page's own last requests can carry cookies from other sites too. The switch is per tab, so the choice is this short time or a player that fails on its first load. The limit bounds it, and the guide and the settings reference say so. They also name the form sent from an allowed page to a blocked site, whose page starts with the switch still open.
- Two navigations in a row to the same address. The end of the first can be taken for the end of the second. The switch then follows the page still in the tab until the new page starts.
- Older WebViews that report a page start before the server answers. When that server then sends the tab to an address Maglev refuses, `SiteCookies` takes the site that never came for the page shown. The page that stayed keeps that site's rule, without the ten second limit, until the next navigation.
- Which hosts belong to a site. That is the rule "Blocking on this site" uses, the host without "www." and everything under it, with one difference: a host whose subdomains belong to different people (`tumblr.com`, `github.io`) covers only itself.
- Private tabs. Each has a list of its own, in memory only, and the same machine runs on it.
- A page opened for a check or a sign-in, and "Block cookies from other sites" turned off: every site's cookies are allowed there, so the list has no effect. The page of a download that the site only refused, or that goes on, follows the saved list as a normal tab does. Its tab stays a normal one while private browsing is on, so the menu has no switch there: the choice would outlast private browsing.
