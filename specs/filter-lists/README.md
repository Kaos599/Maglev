# Filter lists: the ad-block engine, its lists and each page

## Goal

The in-app browser blocks ads with real filter lists (EasyList, EasyPrivacy and uBlock Origin's lists, Quick fixes included) through Brave's adblock-rust in maglev-core. The design is [handbook/designs/filter-engine.md](../../handbook/designs/filter-engine.md).

These models check the parts that move between states:

- **The lists and the engine** (`FilterLists.tla`): the lists that ship in the APK, the daily update, the 8-hour check of the quick fixes list, the compile, the canaries, the swap, a compile that fails or runs out of budget, a compile that takes the process down, Android closing Maglev at any step, an app update that changes the engine's file format, the list switches in Settings, and jobs given up halfway that still finish.
- **The lists set aside** (`SetAside.tla`): which of the lists the APK's texts pushed out at start is compiled again next, and when.
- **The stop of the quick-fix check** (`QuickFixStop.tla`): which of its compiles count, and when Maglev stops making it.
- **One tab** (`PageBlocking.tla`): when the network check, the element-hiding CSS and the scriptlets reach each frame, what the per-site switch does, and what "Reload without blocking" does for one visit.
- **A page and its blank frames** (`FrameWorlds.tla`): which of Maglev's two scripts puts the styles, the socket checks and the storage rules into a frame, so that each arrives and none runs twice. The styles of a blank frame that neither script reaches come from the isolated world of the page around it (`tendBlankFrames`). It gets no socket checks.
- **The hider's questions** (`HiderQuestions.tla`): how the page and its frames use their two allowances for looking up class and id names.

They check that a page never loads without an engine, never reads a half-built one, and never waits for ever; that a bad download never replaces a good list; that "Updated" moves only when a tested engine goes live; that a list switched off is gone from the next page and can't come back from a job that was given up; that Maglev always gets back to an engine even when a compile keeps killing it; that a list set aside at start comes back if it fits on the phone, whatever was set aside with it; that scriptlets are in before the page's own scripts; that a site switched off gets nothing; and that "Reload without blocking" lasts one visit.

Check it:

```bash
node scripts/check-models.js specs/filter-lists
```

## What was wrong

Today the browser blocks whole domains from one hosts list. Two of the rejected designs below are today's code:

- **The first page can load with no blocking.** `BlocklistStore.matcher()` waits at most 3 seconds for the first load, then returns the empty set. On a slow phone at a cold start, the first page loads unfiltered. `NeverEmpty` breaks in 3 steps in `Today.cfg`.
- **The element-hiding CSS comes late, and only in the top frame.** `PageScan.COSMETIC_JS` goes in with `evaluateJavascript` from `onPageStarted`. The page's scripts may run first, and ad iframes never get it. `ScriptletsFirst` breaks in 3 steps in `OnPageStarted.cfg`. Phase 2 of the code replaces it: `CosmeticBridge` registers a document-start script (`startScript`), and `PageScan` no longer carries the fixed CSS.

The list update itself (`ListUpdate.tla` in `specs/self-updating-parts/`) already keeps the last good list and a real "Updated" time. This model keeps those rules for the new engine, where an update ends in a compile.

## States

The lists and the engine (`FilterLists.cfg`). The design page has the fuller charts for owner approval.

```mermaid
stateDiagram-v2
  state "Bundled lists, no engine yet" as Bundled
  state "Compiling the stored texts (pages wait)" as Rebuild
  state "Engine in use" as Active
  state "Fetching changed lists into staging" as Fetching
  state "Compiling engine.new.bin beside the one in use" as Compiling
  state "Canaries and load test" as Testing
  [*] --> Bundled: first launch (the APK holds the list texts)
  [*] --> Active: Maglev starts and engine.bin loads
  Bundled --> Rebuild: Maglev starts
  Active --> Rebuild: you switch a list (epoch + 1, any running job is given up)
  Rebuild --> Testing: compiled
  Rebuild --> Active: a switch's rebuild fails, or a page waited one budget - switches go back
  Bundled --> Rebuild: two starts never finished compiling - the APK's texts
  Rebuild --> Bundled: the compile at start fails, or a page waited one budget - the APK's texts
  Active --> Fetching: daily job, Update now, or quick fixes over 8 hours old while you browse
  Fetching --> Active: every list unchanged (304) or unreachable
  Fetching --> Active: every answer refused or held (cut short, HTML, too small, half or less, too big a change)
  Fetching --> Compiling: at least one list passed its checks (staged)
  Compiling --> Active: compile fails or runs over budget - staging deleted
  Compiling --> Testing: written and synced
  Testing --> Active: a canary fails - new engine and staging deleted
  Testing --> Active: passes and the epoch is current - one rename and the pointer swap, under one lock
  Testing --> Active: a job given up earlier finishes - stale epoch, refused
  Active --> [*]: Android closes Maglev (staging is deleted at the next start)
```

At start, an `engine.bin` that is missing, fails its checksum, has another adblock-rust format, or was built from other lists than the ones switched on is not loaded. The stored texts are compiled instead, and pages wait for it, at most one compile budget.

One tab (`PageBlocking.cfg`):

```mermaid
stateDiagram-v2
  state "Navigation starts (waits for an engine built from the lists switched on now)" as Nav
  state "Site off - network check lets ads through, no Maglev script" as Off
  state "Document start in each frame - CSS and scriptlets in, synchronously" as Start
  state "Page scripts run, every request checked" as Running
  [*] --> Nav
  Nav --> Off: site in Allowed sites, or this visit exempt
  Nav --> Start: blocking on
  Start --> Running: start script returns
  Running --> Start: a new iframe is created
  Running --> Nav: new navigation, the site switch, or Reload without blocking (reload)
  Off --> Nav: new navigation (another site ends the exemption), the site switch, or Turn it back on (reload)
  Off --> Nav: the tab turns private or stops being private (the exemption ends, reload)
  Off --> Off: the page crashes, and Reload opens it again (the exemption stays)
  Running --> Nav: the page crashes, and Reload opens it again
```

## Rules

`FilterLists.tla`:

| Rule | In plain words |
|---|---|
| `NeverEmpty` | A page never loads without an engine. From the first launch on there is always one, built from the lists in the APK if nothing newer is there. |
| `NoHalfEngine` | Pages never read an engine that is still being built. |
| `KeepLastGood` | A refused, corrupt or cut-short download never replaces a stored list. The engine in use, and the one a restart would load, passed the canaries. |
| `UpdatedOnSwap` | A list's "Updated" line names the text in use. It moves only when a tested engine built from that text is swapped in. |
| `EngineMatchesTexts` | With nothing running, the engine in use is built from the texts on the phone, so "Updated" and the rules agree. |
| `SwitchesHold` | With nothing running, the engine in use holds exactly the lists the switches show. A job given up for a switch can't swap its engine in later. |
| `ListOffNextPage` | A page that starts after a list is switched off never uses that list. |
| `TwoCompilesAtMost` | Never more than two compiles run in Rust at once, given-up ones included. Each holds every list's rules, and a 2 GB phone closes Maglev past that. |
| `StaysOn` | Maglev never turns off a list you turned on that was in use. When the APK's texts take over at start, it stays on, even when its text was lost or its compile fails again. Only a list you just switched on goes back off when it can't be built. |
| `AsideAlone` | A list set aside never shares a compile with an update of another list, so one too big for the phone can't hold the others back. |
| `RowTellsTruth` | A list shown as working is in the engine, or on its way into it. Otherwise its row says it is waiting. |
| `CancelledComesBack` (property) | A rebuild for a switch cancels the download or compile that ran before it. When that rebuild fails, or a page stops waiting for it, the cancelled job starts again. |
| `PagesOpen` (property) | A page never waits for ever: it opens, or shows "Blocking couldn't start". |
| `EngineComes` (property) | Maglev always gets back to an engine in use, even when a compile keeps taking the process down at start. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

`PagesOpen` and `EngineComes` are about what happens eventually, so `FilterLists.cfg` checks them under `LiveSpec`: weak fairness only on what Maglev does by itself (it is reopened, it loads, fetches finish, a waiting compile starts once it may, each compile ends by finishing or by its budget, a tested engine is swapped or dropped, a waiting page opens or times out). Nothing forces a kill, a failure or a switch. Android's own kills are bounded to one (`MaxKills`), or a phone that kills Maglev at every start would break any promise; kills caused by the compile itself are not bounded.

`SetAside.tla`:

| Rule | In plain words |
|---|---|
| `FitsComesBack` (property) | A list that fits on this phone is in use again in the end, whatever else was set aside with it, even when none of your visits is long enough for a compile with the list that doesn't fit, and with nobody tapping Update now. |
| `WaitGrows` | After two compiles that didn't finish, a list waits before Maglev tries it by itself again, and longer after every further one. After one that was cut off, it waits at least an hour. |
| `SparesPhone` | Maglev never tries one by itself on a low battery, nor downloads one by itself on a metered link. |
| `GoodTextStays` | A good text is never thrown away because another list in the same compile was refused. |
| `TypeOK` | As above. |

`FitsComesBack` is checked under `LiveSpec`: every compile ends, hours and days pass, the phone is charged and on Wi-Fi now and then, and a list that may be compiled again and again is compiled at some point. Trouble that isn't the lists' (Android closing Maglev, a slow moment) is bounded to one for a compile without the list that doesn't fit, as Android's kills are in `FilterLists.cfg`. A compile with that list in it may fail or be cut off every time.

`QuickFixStop.tla`:

| Rule | In plain words |
|---|---|
| `StopsAfterTwo` | Two compiles of the quick-fix check in a row that didn't end in time, or that took Maglev down, stop the check. |
| `NoneForgotten` | Each of them is in the saved count, from the moment it starts and for as long as its work in Rust may go on. |
| `NothingElseCounts` | A check whose compile never started can't stop the next one. |
| `TypeOK` | As above. |

`PageBlocking.tla`:

| Rule | In plain words |
|---|---|
| `ScriptletsFirst` | On a page with blocking on, in every frame, Maglev's CSS and scriptlets are in place before the page's own scripts start. |
| `OffMeansOff` | On a page with blocking off, no ad request is blocked and no Maglev CSS or scriptlet goes into any frame, ad iframes included. Miners stay blocked. |
| `RightRules` | A frame gets the rules of the document that wrote it. A blank frame inside an ad never gets the top page's, and a frame a new page makes at once never gets the page before's. |
| `OpaqueTopGetsNothing` | A page that is `about:blank` or `data:` itself has no site, so no site's CSS or scriptlets go into it or into its frames. |
| `PageFollowsSwitch` | The page on screen runs with what the site switch and this visit's exemption say. An `about:blank` or `data:` page has neither, so its requests are checked. |
| `OneVisitOnly` | "Reload without blocking" never changes the site switch (only you do, in Site settings), and never follows the tab to another site. |
| `ExemptAsAsked` | Blocking is skipped for the visit you asked for and no other. A page that crashes and loads again keeps it, a tab that turns private or stops being private ends it. |
| `ReloadStays` (property) | Reload after a crash opens the site that crashed, not the one the tab was opened with. An `about:blank` or `data:` page is no site and has no address to open again: there the tab's first address loads. |
| `TypeOK` | As above. |

`FrameWorlds.tla`:

| Rule | In plain words |
|---|---|
| `SocketsChecked` | Every frame its start script runs in has its sockets, beacons and frames checked, also one that asks before the view holds a page. |
| `StylesArrive` | Once both scripts have had their turn, a frame has the site's styles, also a sandboxed one that may run no script. |
| `StorageOnce` | A rule that writes the site's storage runs in one of the two worlds, never in both. A second, late run would take away what the page has written since. |
| `LateInOwnOnly` | The isolated world's storage copies never run in a blank frame, which shares the storage of the page that wrote it. |
| `StorageArrives` | A page whose policy stops the scriptlets, or that asked too early to get them, still gets its storage rules from the isolated world. |
| `TypeOK` | As above. |

`HiderQuestions.tla`:

| Rule | In plain words |
|---|---|
| `NothingLost` | A name a frame asked about is never given up because the tab had used its allowance. |
| `RefusedOnce` | A frame that was refused asks nothing more until a new window has begun, whatever its page does. So a page can't keep Maglev busy with questions it has no room for. |
| `PageHasItsOwn` | The page itself is refused only when its own questions used an allowance up. Its frames, however many, can't hold back the hiding on the page. |
| `AllLookedUp` (property) | Every name the page shows is looked up in the end, also in the frame that came last. |
| `TypeOK` | As above. |

Decisions in the rules:

- **A switch wins over an update.** Switching a list gives up any running job (its epoch ends) and rebuilds from the texts on the phone, with no download. The update runs again at its next turn. So the wait after a switch is one compile, never a download.
- **A job that was given up still finishes, and is refused.** A compile in Rust can't be stopped. Each job carries the epoch it started in; the rename of `current` and the pointer swap happen under one lock and only when the epoch matches.
- **Pages wait for the engine, at most one compile budget.** A compile of all seven lists should take well under a second on a phone (to be measured in phase 1). After a budget, the change is given up and the page opens on the engine in use, or, at start, Maglev drops to the APK's texts and after a second budget shows "Blocking couldn't start". A page never opens without blocking.
- **Quick fixes are checked while you browse, not by a timer.** With Maglev closed no engine is loaded, and loading one to check a small list would cost more than the check. So a page that finishes loading starts the check when the copy is over 8 hours old. It rebuilds nothing when the list's rules are the ones in use, and it doesn't start on a low battery, on a metered link or on a 2 GB phone.
- **Two quick-fix compiles in a row without an answer in time stop the check**, until Update now is tapped or Maglev is updated. Refused texts and failed canaries are answers. A compile that ran out of time stays counted when Rust ends it later: it would take as long the next time. A compile that never started leaves the count as it was, and so does the daily update, also a good one. That update brings the quick fixes too, so the list still gets newer. A tap on Update now lets off a compile that runs at that moment.
- **A failed rebuild after a switch puts the switches back** to the lists the engine in use was built from, and says "Couldn't apply that change".
- **A fall back to the APK's texts loses no list.** The texts of switched-on lists the APK doesn't carry are set aside in `kept/` as the APK's texts go live, and are then compiled again beside that engine with a download's limit, with no request and no page waiting. The files are moved, not copied, so it needs no space, and each is checked against its checksum before it is used. A list whose text is lost all the same stays on and is downloaded. Giving the compile at start that longer limit instead would hold pages: one that asks while it runs would wait for it, where today the APK's texts are already compiling or in use.
- **A list set aside stays on until it is live again.** It was in use before, so a compile that fails says nothing about your choice. Its row says it is waiting whenever nothing is bringing it. An update never takes it along: it is compiled after the update, on its own.
- **One list that doesn't fit can't keep the others out.** Lists set aside are compiled together, which is one compile instead of several. Once one of them has had a wait (after two that didn't finish, a refusal or a cut-off) they go one at a time, the one whose wait ended first before the others, and the next follows when one fails. When the engine refuses such a compile, only a list that was alone in it loses its text.
- **The wait grows.** After two compiles that didn't finish a list waits a day, then 2, 4, 8 and 16 days, and 30 at most, as a list too big for the phone costs two minutes of work each time. By itself Maglev also doesn't try one on a low battery, download one on a metered link, or start one with neither a screen of Maglev in front nor a download running, since Android may then stop it half way. One that is cut off because you left isn't counted, and is tried again after an hour, or when its longer wait is over. From then on the lists go one at a time: someone who only opens Maglev for a moment never stays for a compile of all of them, but may for one that fits. Update now tries every list, whatever its wait, the battery or the link, but not against Wi-Fi only or VPN only.
- **The texts in the APK are the floor.** CI compiles them with the same adblock-rust and runs the canaries, so they always build, and phase 1 measures that they fit a 2 GB phone's budget. The model assumes it: a compile of the APK's texts alone never fails and never takes the process down. After two starts in a row whose compile never finished, Maglev uses them.
- **A switch during the first compile doesn't restart it.** That engine goes live, and the rebuild for the switch follows, so repeated taps can't keep a fresh install from ever getting an engine.

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `FilterLists.cfg` | List texts in the APK. An update stages each list, checks it, compiles beside the engine in use, runs the canaries, and promotes texts and engine with one rename under the epoch lock. Every compile can fail; a failure puts the switches back, or at start falls back to the APK's texts. Pages wait at most one compile budget. | All rules and properties hold in all 694,305 reachable states. |
| `Today.cfg` | Today's `BlocklistStore`: requests wait at most 3 s for the first load, then go on with what is there. | `NeverEmpty` breaks in 3 steps: Maglev starts, a page asks, and it opens before the first list has loaded. |
| `DownloadFirst.cfg` | No list text in the APK. The first launch downloads the lists. | `NeverEmpty` breaks in 3 steps: Maglev starts offline, a page asks, and it has nothing to block with. |
| `SaveThenCheck.cfg` | A download is written over the stored list, then checked. | `KeepLastGood` breaks in 6 steps: the first engine is built, the daily job starts, and a cut-short download lands on top of the good list. |
| `NoCanary.cfg` | A new engine goes live once it compiles. | `KeepLastGood` breaks in 8 steps: the first engine is built, the daily job fetches a list that still parses but no longer blocks known ads, it compiles, and it goes live. |
| `TimeAtDownload.cfg` | "Updated" moves when the download arrives. | `UpdatedOnSwap` breaks in 6 steps: the first engine is built, the daily job fetches a newer list, and "Updated" moves while the old rules are still in use. If the compile or a canary then fails, it stays wrong. |
| `BuildInPlace.cfg` | New rules are loaded into the engine pages are reading. | `NoHalfEngine` breaks in 6 steps: the first engine is built, you switch a list, and the rebuild is half done in the engine pages read. |
| `TextsFirst.cfg` | Checked texts replace the stored ones at once, and the engine follows after its compile. Loading checks the engine's lists, not their versions. | `EngineMatchesTexts` breaks in 7 steps: the first engine is built, the daily job fetches a newer list and stores it, the compile fails, and the old engine stays in use under the new text and its "Updated" time. A kill in place of the failed compile does the same at the next start. |
| `NeedsRestart.cfg` | Switching a list only saves the choice. The engine follows at the next start. | `SwitchesHold` breaks in 5 steps: the first engine is built, you switch the list off, and the engine in use still holds it with nothing running to change that. |
| `NoWaitForRebuild.cfg` | Switching a list starts a rebuild, but pages don't wait for it. | `ListOffNextPage` breaks in 7 steps: the first engine is built, you switch the list off, a page asks and opens while the rebuild runs. |
| `NoTimeOut.cfg` | This page's first draft: pages wait for the rebuild with no time-out, and a rebuild that fails after a switch is tried again with the same lists. | `PagesOpen` breaks: you switch on a list that makes the set too big for the phone, the rebuild fails and is tried again for ever, and a page waits for ever. (Without a time-out, a run of quick switches holds a page too.) |
| `NoTries.cfg` | No count of tries at start. | `EngineComes` breaks: a compile at start that takes the process down runs again at every start, and the browser never gets an engine. |
| `NoCap.cfg` | This pull request's code before the cap: a switch gives up the running compile, which keeps going in Rust, and starts the next one at once. | `TwoCompilesAtMost` breaks in 7 steps: the first engine is built, and three quick switches leave two given-up compiles running beside the third. |
| `NoEpoch.cfg` | No epoch on jobs: a job given up for a switch still renames its generation in and swaps its engine when it ends. | `SwitchesHold` breaks in 8 steps: you switch a list off and on quickly, the second rebuild goes live, then the first one (built with the list off) finishes and replaces it. The daily update racing a switch breaks it the same way. |
| `RevertsAll.cfg` | The code before `StaysOn`: when the compile of a list set aside fails, its switch goes back off like one just flipped. | `StaysOn` breaks in 18 steps: a list outside the APK is live, Maglev is closed, the compile at the next start fails, the APK's texts take over, and the compile of the list set aside fails too (too slow, or storage full). The list is off for good. |
| `KeepsByText.cfg` | A list set aside stays on only while its text is on the phone. | `StaysOn` breaks on the same path with a full storage: the text is lost as it is set aside, the list is downloaded again, its compile can't be written, and the list goes off. |
| `AsideInUpdate.cfg` | An update takes the lists set aside along. | `AsideAlone` breaks in 20 steps: the daily update fetches a newer list and the one set aside, and compiles them together. If that is too much for the phone, it fails every day and no list gets newer. |
| `RowFromText.cfg` | The code before `RowTellsTruth`: a row shows its rules and "Updated" time whenever the text is on the phone. | `RowTellsTruth` breaks in 17 steps: the text is set aside, it can't be staged, nothing runs any more, and the row looks like that of a list that blocks. |
| `LeavesCancelled.cfg` | The code before `CancelledComesBack`: a rebuild that fails, or that a page stops waiting for, ends with nothing running. | `CancelledComesBack` breaks in 8 steps: you switch a list off, then one on that isn't on the phone, and a page stops waiting for the rebuild. The list is on and nothing fetches it before the next start. |
| `SetAside.cfg` | Lists set aside at start go together at first and one at a time after two compiles that didn't finish or one that was cut off, each waits longer after every further one, and nothing runs by itself on a low battery or downloads on a metered link. | All rules and properties hold in all 101,637 reachable states. |
| `AsideTogether.cfg` | This pull request's code before the rule: always all of them in one compile. | `FitsComesBack` breaks: one list is too big for the phone, so every compile fails, and the one that fits never comes back. |
| `AsideByCount.cfg` | The same code with a count: one at a time after two compiles that didn't finish, where one that was cut off isn't counted. | `FitsComesBack` breaks: every visit is shorter than a compile of both lists, so each one is cut off, the count stays at 0, and the list that fits never gets its turn alone. |
| `AsideDaily.cfg` | The same code: after two failures, once a day for ever. | `WaitGrows` breaks in 8 steps: a list fails its third compile, and Maglev tries it again after one day, not two. |
| `AsideAnyPhone.cfg` | The same code: no look at the battery or the link. | `SparesPhone` breaks in 2 steps: the battery is low, and the compile starts. |
| `AsideThrowsAll.cfg` | The same code: a refused compile drops every text in it. | `GoodTextStays` breaks in 2 steps: two lists are compiled together, one is refused, and both have to be downloaded again. |
| `QuickFixStop.cfg` | A compile of the quick-fix check is counted as it starts in Rust. Only an answer within its time, Update now or an app update clears the count. | All rules hold in all 24 reachable states. |
| `ClearedOnReturn.cfg` | The earlier code: the count is cleared whenever the job returns, also when its time ran out and Rust still compiles. | `StopsAfterTwo` breaks in 10 steps: three checks in a row run out of time, and nothing stops the next one. `NoneForgotten` breaks after the first: Maglev may close while Rust still compiles, and the next start knows nothing of it. |
| `LateIsFine.cfg` | A compile whose time had run out clears the count when it ends after all. | `StopsAfterTwo` breaks in 10 steps: a phone that needs a little too long does it every 8 hours. |
| `DailyClears.cfg` | The earlier code: the daily update Maglev makes by itself while it is open clears the count like a tap on Update now. | `StopsAfterTwo` breaks in 11 steps: two checks run out of time, the daily update comes, and a third one follows. |
| `PageBlocking.cfg` | A document-start script in every frame asks Maglev synchronously and puts the CSS and scriptlets in before it returns. A blank frame goes by its parent's address. The answer follows the top page's switch and this visit's exemption. Flipping either reloads the page. A tab that turns private or stops being private ends the exemption, a crash doesn't, and Reload then opens the page that crashed. | All rules and the property hold in all 20,260 reachable states. |
| `OnPageStarted.cfg` | Today: one fixed stylesheet through `evaluateJavascript` from `onPageStarted`, top frame only. | `ScriptletsFirst` breaks in 3 steps: a page opens, its document is created, and its first script runs before `onPageStarted` gets to inject. The ad iframe never gets anything. |
| `AsyncReply.cfg` | The start script asks through `addWebMessageListener`, and the answer arrives by message. | `ScriptletsFirst` breaks in 3 steps: a page opens, the start script posts its question, and the page's first script runs before the answer is back. |
| `FrameOrigin.cfg` | Each frame asks with its own address. | `OffMeansOff` breaks in 4 steps: you switch the site off, open it, and the ad iframe, judged by the ad server's address, gets scriptlets. |
| `ViewHost.cfg` | Maglev answers a blank frame (`about:blank`, `srcdoc`) with the rules of the site the view shows. | `RightRules` breaks in 5 steps: a page opens, the view notes its site, the tab goes to another site, and the new page makes a blank frame at once. The view hasn't moved on, so the frame gets the scriptlets of the site before. A blank frame inside an ad gets the top page's in as many steps. |
| `InheritOpaqueTop.cfg` | A top-level `about:blank` or `data:` page takes the site before it. | `OpaqueTopGetsNothing` breaks in 3 steps: a page opens, the tab goes to `about:blank`, and the site before puts its scriptlets into the empty page. |
| `NoPageBlocks.cfg` | The earlier code: while the view of a new tab holds no page, its requests are checked as if blocking were on. | `OffMeansOff` breaks in 4 steps: a page opens in a new tab, you switch its site off, the page is made again, and it asks for a script before its start has reached the view. The script is blocked. |
| `NoReload.cfg` | Flipping the site switch only saves it. | `PageFollowsSwitch` breaks in 2 steps: a page opens, and you switch the site off while it keeps running with blocking on. |
| `SiteOffOnReload.cfg` | This page's first draft: "Reload without blocking" turns the site switch off. | `OneVisitOnly` breaks in 2 steps: a page opens and you reload it without blocking; the site is now off for good, though you never touched its switch. |
| `KeepAcrossPrivate.cfg` | "Reload without blocking" stays with a tab that turns private or stops being private. | `ExemptAsAsked` breaks in 3 steps: a page opens, you reload it without blocking, and the tab turns private with blocking still off for the site. |
| `CrashForgets.cfg` | A page that crashes ends the exemption, because the tab gets a new WebView with an empty page state. | `ExemptAsAsked` breaks in 3 steps: a page opens, you reload it without blocking, and it crashes. The reload blocks again on a site you had just let through. |
| `ReloadsFirst.cfg` | After a crash the new WebView has no address, so Reload opens the one the tab was opened with. | `ReloadStays` breaks in 3 steps: a tab opened on one site goes to another, the page crashes, and Reload opens the first site. An exemption for the second site ends there too. |
| `FrameWorlds.cfg` | A frame that asks before the view holds a page has its sockets wrapped and asks again. The isolated world always gets the styles for a frame whose address is another document's, and the storage copies only for a document whose own scriptlets didn't run. The page's own start script begins the note of its address anew. | All rules hold in all 88 reachable states. |
| `NoPageIsOff.cfg` | The earlier code: while the view holds no page, a frame is answered as if blocking were off. | `SocketsChecked` breaks in 1 step: a new tab's page asks before its start has reached the view. It stays without checks, and never asks again. |
| `StylesByAddress.cfg` | The earlier code: the isolated world gets the styles only when no start script got them for that address. | `StylesArrive` breaks in 3 steps: the page gets its styles, and a sandboxed blank frame in it, where no start script runs, sends the page's address and gets none. |
| `CopiesTwice.cfg` | The earlier code: the isolated world always gets the storage copies. | `StorageOnce` breaks in 3 steps: the page's scriptlets run, and the copies run again after them. |
| `NoteKept.cfg` | The earlier code: the note of an address goes on from one load to the next. | `StorageOnce` breaks in 3 steps: an earlier load had blocking off. The page's scriptlets run in this one, but the note still says that it got nothing, and the copies run after them. |
| `HiderQuestions.cfg` | A question past the allowance is answered with "again". The names go back in line, and the hider asks nothing until a new window has begun. The page has an allowance of its own, and its frames share another one. | All rules and the property hold in all 1,463 reachable states. |
| `DropsNames.cfg` | The earlier code: a question past the allowance gets an empty answer, and the hider never asks for a name twice. | `NothingLost` breaks in 4 steps: one frame uses the allowance, another one asks, and its names are gone. Its ads stay for the whole visit. |
| `AsksAtOnce.cfg` | A refused question is asked again at the hider's usual pace. | `RefusedOnce` breaks in 5 steps: one frame uses the allowance, and another one is refused twice in the same window, and so on until it ends. |
| `SharedAllowance.cfg` | The earlier code: the page and all its frames share one allowance. | `PageHasItsOwn` breaks in 4 steps: an ad frame uses the allowance, and the page's own question is refused. Its new ads stay until its hider has waited. |

### From the earlier model

An earlier draft model for the same feature (`specs/adblock-lists/` on the `spec/adblock-engine` branch) is reused here where it still fits:

- Kept: one generation of texts and engine promoted with one rename (`TextsFirst`), a switch taking effect without a restart (`NeedsRestart`), no rules loaded into the live engine (`BuildInPlace`), and "Updated" set at the swap, not at the download (`TimeAtDownload`).
- Changed: that draft shipped an engine compiled by CI and had pages wait up to 8 s for it. Here the APK ships list texts, the phone compiles them, and pages wait for the compile at most one budget, with the APK's texts as the floor.
- Not modelled here, still open for the code: patch updates, per-list `! Expires:`, refusing an older copy from a lagging mirror, and which lists may call privileged scriptlets. The design page states that rule: the permission is bound to the built-in uBO list ids at parse time, never to the host a list came from, because the jsDelivr fallback serves any GitHub repository.

## Actions and the code they stand for

`KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`. `FilterStore` is `KT/browser/filters/FilterStore.kt`; every step below is one function, and a function that changes the state does it under `FilterStore`'s one lock.

`FilterLists.tla`:

| Action | Code |
|---|---|
| `Start`, `Load` | `FilterStore.warm`, then `startUp` on a pool thread. It deletes every `staging-*` folder and each `gen-*` that `current` doesn't name, then, in one locked step, loads `engine.bin` (`nativeFiltersLoad`, which checks its checksum and format version) when it was built from exactly the lists switched on and nothing else has started. Otherwise it counts a try in `tries` and compiles the stored texts, or the APK's texts on the first launch and after two unfinished tries. |
| `Die` | Android ends the process. The next `startUp` deletes the staging folders. |
| `CompileKilled` | The low-memory killer or a native crash ends the process during `nativeFiltersCompile`. |
| `EngineFileBreaks` | An app update with another adblock-rust format, or a damaged file: the load answers an error and `startUp` compiles the stored texts. |
| `StartUpdate` | `ListsUpdateWorker` (daily, unmetered, Maglev open or closed) or Update now, both into `FilterStore.update`. It leaves out the lists in `kept` (`Updated`). It waits for its turn in `awaitTurnLocked`, and no list set aside starts meanwhile. |
| `StartAside` | `startAsideLocked`: after an engine went live or loaded (`afterLiveLocked`), after a download, after an update, and when Maglev comes back on screen (`onScreen`). Which lists go, and when, is `SetAside.tla`. |
| `kept`, `gone`, `StaysOn` | `FilterStore.kept`, saved in `kept/manifest.json`: a list without a text there (`gone`) needs a download. `keepTextsLocked` names the lists first, then moves their texts, just before the APK's go live; the model does it as the APK's texts start to compile. `revertLocked` leaves these lists on. |
| `Row`, `Coming` | `statusLocked` and `comingLocked`. |
| `StartQuickFix` | `FilterStore.pageFinished`, then `checkQuickFixes`: the lists marked `fastRefresh` in `FilterCatalog` (uBlock Origin's quick fixes), when `QuickFixes.due` says the last answer is over 8 hours old and the page's view has Block ads on. It never uses the fallback. |
| `Fetch` | `runFetch`: one list's conditional request through `FilterFetch`, then `checkList` (shape, then `ListChange.judge` for shrink and the change cap). A held text is dropped like a refused one, and taken after its own host served such a change for three days in a row (`good`), with no more than two days between two answers. A fallback copy over a copy that went live less than 48 hours ago is `same`. A list that passes goes to `staging-<epoch>/`. A first download of a list switched on that isn't on the phone is `startFetchLocked("download")`; when its text was set aside in `kept/` and matches its checksum, that text is the answer (`good`) and nothing is requested; when it can't be put in the staging folder now, it waits (`same`). |
| `CompileStep`, `RebuildFails` | `runCompile` (rounds in `compileRound`) with `nativeFiltersCompile`. A compile that ran past its budget keeps going in Rust (`still`: one more in `zombies`) until it ends. A compile of the stored or staged texts has a budget of 10 s; a compile of the APK's texts has none (`FloorCompile`: nothing sits below it). On an error or the budget: with an engine in use, `compileFailed` puts the switches back (`undoLocked`, `revertLocked`), a rebuild starts what it had cancelled again (`afterLiveLocked`), and the screen says "Couldn't apply that change"; with none, `startCompileLocked(floor = true)` compiles the APK's texts, and `swap` sets aside the texts only the old generation had (`keepTextsLocked`). The lists only the stored texts had stay on (`kept`). A build whose APK lacks a list that is switched on fails the floor too. |
| `Swap`, `CanaryFails` | The canaries run in Rust before the compile answers. `swap` then, under the lock and only for the current epoch, promotes the staging folder (`promote`: one rename of the folder and one of `current`) and calls `nativeFiltersLoad` with the epoch. When a switch moved meanwhile, `swap` answers `behind` and `runCompile` goes round again with the switches as they are. |
| `ZombieEnds` | `swap` for an epoch that is no longer current deletes its staging folder and calls `nativeFiltersDrop`. A compile that ran over its budget does the same when it ends. |
| `zombies`, `slot`, `CompileStarts`, `RustEnds`, `ZombieWaitEnds` | `rustCompiles` counts the compiles running in Rust, given-up ones included (`zombies` plus the job's own when `slot = "on"`); the `finally` after `nativeFiltersCompile` counts one down (`RustEnds` for a given-up one). In `compileRound`, under the lock, a compile starts (`rustCompiles++`, and a download's try is counted right then) only while fewer than `MAX_RUST_COMPILES` (2) run: a rebuild or the compile at start waits at most `BUDGET_MS`, then fails as `RebuildFails` does (the switches go back); the APK's texts wait with no limit. A download's or an update's compile first waits for `rustCompiles` to reach 0 (`held`), at most `BACKGROUND_BUDGET_MS` in all (`ZombieWaitEnds`), then starts beside one. A round after `behind` asks again. A page never waits on a slot beyond its own budget: `PageTimeOut` gives the waiting compile up, and one that never started adds no zombie. |
| `Toggle` | `FilterStore.configure` saves the switches, and `applyPending` waits 500 ms for more taps, then `applySwitches`: a rebuild (`giveUpLocked`, `startCompileLocked`), or a download first for a list that isn't on the phone. |
| `RequestPage`, `OpenPage` | `FilterStore.awaitPage` (from `shouldInterceptRequest` for the main frame, before anything else) waits until `canOpenLocked`. |
| `PageTimeOut` | `awaitPage` runs out of time. With an engine in use: `giveUpLocked`, `undoLocked`, and the page opens on that engine. With none and a compile of stored texts: give it up and start the APK's texts. With the APK's texts compiling (`FloorCompile`): the model's `held`. The page is not let through, and in code it keeps waiting until that compile ends, since the compile has no limit. Only a failed floor shows "Blocking couldn't start", with Try again (`floorFailed`). |
| `PageDone` | No code. |

`SetAside.tla` (the choice is `SetAside.kt`, pure and covered by `SetAsideTest`; `FilterStore` keeps the state):

| Action | Code |
|---|---|
| `aside`, `text`, `tries`, `rested`, `cut`, `asked` | `FilterStore.kept` (a list without a text there: `"none"`), `retry` (the count, and the time its wait ends: `HadWait` is a time that was set) and `asked`. |
| `Wait`, `Ready`, `Picks`, `Start` | `SetAside.next`, asked by `startAsideLocked`. Of several, it takes the one whose wait ended first, then the one with the fewest rules. A list tried just before in the same run is left out, so each run tries a list once. |
| `UpdateNow` | `retryAsideLocked`, from `FilterStore.update` when it isn't a background run. |
| `Live` | `swap`, which drops the list from `kept` and its count. |
| `Fails` | `SetAside.counted`, saved by `countTriesLocked` as the compile starts. |
| `Refused` | `asideRefusedLocked`, for an engine that refuses the texts (`compileFailed`) and a failed canary (`runFetch`). |
| `CutOff` | `leftScreen`, when Maglev leaves the screen and no download keeps it running: `SetAside.cutOff`. |
| `Hour`, `Day`, `PhoneBecomes` | No code: time, the battery and the link. |

`QuickFixStop.tla`:

| Action | Code |
|---|---|
| `count` | `ListsUpdater` in `KT/lists/ListsUpdateWorker.kt` (`killedQuickFixRuns`), saved with `commit`. |
| `Check` | `checkQuickFixes`, which asks `quickFixHoldReason`, and `runFetch` when a changed text was staged. |
| `Starts` | `compileRound`: `markQuickFixRun(true)` right before `nativeFiltersCompile`, on the same thread. |
| `NeverStarts` | `compileRound` when `gate` isn't `go`. |
| `Answers` | `compileRound`: `future.get` answers or throws what Rust threw, then `markQuickFixRun(false)`. A switch tapped meanwhile only makes `swap` refuse the engine. `behind` is the next round in `runCompile`. |
| `TimeOut` | The `TimeoutException` in `compileRound`. |
| `EndsLate` | The thread that waits for the given-up compile and calls `nativeFiltersDrop`. |
| `UpdateNow`, `DailyUpdate` | `filtersUpdateNow` in `KT/FilterModulePart.kt`: `clearKilled` unless `background` is true. The daily job (`ListsUpdateWorker`) has a count of its own. |
| `Dies`, `Opens` | Android ends the process. An app update clears the counts (`resetKilledOnAppUpdate`). |

`PageBlocking.tla`:

| Action | Code |
|---|---|
| `Navigate` | `MaglevBrowserView` `onPageStarted` and `shouldInterceptRequest`: the view reads the site switch (`blockingOn`) and the tab's exemption for the new top page; another site (`RegistrableHost.sameSite`) clears the exemption (`PageState.shows`). |
| `NavigateOpaque` | The same with an address that has no host: `PageState.host` is null. The network check blocks as on any page (`BlockSwitches.blocks`), and the top page and every frame in it get `{}` from `CosmeticBridge.answerUrl`. |
| `ViewMoves` | `onPageStarted`, on the UI thread: `PageState.starts`. |
| `DocCreated` | The start script (`CosmeticScripts.start`) runs in every frame through `addDocumentStartJavaScript` and asks `MaglevFilters.forUrl` with `frameAddress()`: the frame's own address, or for a blank frame the address of the page around it. `CosmeticBridge.answerUrl` takes the rules from that address, and from the view only whether blocking is on. A frame with no web address to go by gets `CHECKS_ONLY`. A WebView without document-start scripts gets it late, from `onPageStarted`, in the top frame only: `ScriptletsFirst` is not met there. |
| `PageScript` | No code: the page's own scripts. |
| `AdRequest` | `shouldInterceptRequest` calls `FilterStore.check` (`nativeFiltersCheck`) with the top page as the source. While the view holds no page, that is the one being loaded (`askingPage`, `PageState.whileLoading`). |
| `FlipSite` | "Blocking on this site" in the ⋮ menu (saved; Allowed sites), then a reload once the new value has reached the view. |
| `ReloadWithout`, `EndExemption` | "Reload without blocking" and "Reload with blocking" in the ⋮ menu, "Turn it back on" on the note, or a tap on "Blocking on this site" (Site settings) or "Block ads" (⋮ menu) while the visit is exempt: `setVisitExempt`, then `reload()`. |
| `InjectLate`, `ReplyArrives` | Rejected designs only. |
| `PrivateChanges` | `setPrivateMode` with `PageState.privateChanged`. The page loads again in a new WebView (`rebuildForPrivacy`). Where a page stays (leaving private browsing on a WebView without profiles), it is reloaded only when an exemption ended; without one the switch it runs with is still the right one. |
| `Crash` | `onRenderProcessGone`, then `swapWebView` with `PageState.newWebView`. A new WebView for another look (`setAppDark`) takes the same way. The address of the page is kept first (`PageState.toReopen`). |
| `Reload` | Reload on the "This page stopped working" screen: `reload` loads the kept address, since the new WebView has none. |
| `Leave` | `forgetPage` (`PageState.forgotten`), or the tab's view is dropped. |

`FrameWorlds.tla`:

| Action | Code |
|---|---|
| `ViewMoves` | `onPageStarted`: `PageState.starts` fills `docUrl`. Until then the page being loaded counts (`PageState.whileLoading`), and `BridgePage.noPage` is true only when WebView never said which one that is. |
| `Start` | The start script. `CosmeticBridge.answerUrl` notes in `GivenStyles` whether it got its answer (`given`). The top frame's begins a new note (`Anew`). While `tooEarly` holds it gets `CHECKS_ONLY`. When neither `eval` nor a `<script>` element ran its scriptlets, it calls `MaglevFilters.scriptsRefused` (`told`). |
| `World` | The isolated world's `init` question, with `borrowed` when the address isn't the frame's own, and `CosmeticBridge.worldReply`. While nothing can be looked up it is told `again` and asks three times more within 16 seconds. |

`HiderQuestions.tla`:

| Action | Code |
|---|---|
| `Show` | `note` and `scan` in the hider (`HIDER_BODY` in `KT/browser/filters/CosmeticScripts.kt`), from the page as it is and then from a `MutationObserver`. |
| `Answered`, `Refused` | `flush` in the hider asks for at most 400 classes and 400 ids. `CosmeticBridge.answerIds` takes one of the `MAX_ID_CALLS` (120), or answers `again` and looks nothing up; then `askLater` puts the names back. The isolated world's questions have two counts of their own, one for the top frame, which WebView names (`isMainFrame`), and one for all others. Questions the top frame asks for a blank frame in it say so (`frame`) and count with the others. Where the hider has to run in the page's world, nobody can tell the frames apart, and all share one count. |
| `WindowTurns` | `Window`: ten seconds after the first question it counted, the next one begins a new count. |
| `WaitOver` | The hider's wait of 11 seconds (`AGAIN`) runs out. |

## Out of scope

- **Several lists failing at once.** The model fetches each list on its own. A canary failure drops every staged list, because it can't tell which one broke; the next day's job tries again.
- **Patch updates and mirrors.** The model has one answer per list. Which host answers, and in what order, is in the design page.
- **Time.** The daily schedule, the page time-out and the compile's budget are not clocks in the model. A compile may fail or a page may time out at any moment, and fairness says each eventually ends.
- **Several zombies.** The model counts the given-up compiles still running in Rust (`zombies`), for the memory rule, but keeps only the newest one's engine (`zombie`) for the epoch rule: each one is refused the same way, so more add nothing there.
- **Quick taps.** The screen coalesces taps over 500 ms into one rebuild; the model lets every tap through, which is harder.
- **What the user is told.** "Couldn't apply that change", "Didn't use the new version" and "Up to date" are copy on the design page, not states.
- **Generic hiding and procedural filters.** They run after the page loads, through a `MutationObserver`. Late is fine for them, so they are not in the page model. The same goes for the styles when the start script got no answer (its allowance was spent, or no engine was ready): the isolated world asks again and puts them in late. The scriptlets of that page are lost until it loads again.
- **Old WebView without `DOCUMENT_START_SCRIPT`.** It falls back to `evaluateJavascript`, and scriptlets come late. That is a known limit, not a design choice.
- **Requests from service workers.** They are checked, but hold no state of their own: each one is judged at that moment by the open tabs of the worker's own profile (`WorkerJudge`), so a private tab's exemption says nothing about a normal tab's worker, nor the other way round. With no tab of its profile open there is no visit to exempt, so the main switch and Allowed sites decide, as any other open tab has them; with no tab at all only the miner list is checked. On a WebView without profiles both kinds of tab share one profile, and a worker is judged by all of them. The worker client gets no page, only the `Referer` or `Origin`, so the per-site switch can't be exact; the design page states the limit.
- **A blank frame inside a sandboxed ad.** Without `allow-same-origin` such a frame can see no address at all, neither its own nor that of the ad around it. It gets the socket checks only, so nothing in it is hidden, not even by the rules for every site.
- **A sandboxed ad frame that sends itself to `about:blank`.** The address it can still see is that of the page around it, so it gets the page's rules. `RightRules` leaves this out. The ad gains nothing: the rules are public, and it stays in its own origin.
- **The switch of a frame that asks at once.** Whether blocking is on for a request, or for a frame that isn't the top one, comes from the page the view holds, and the view learns of a new page on the UI thread. What a page asks for in its first moments can be judged by the switch of the page before it in the same tab. In a new tab there is none, and the page being loaded counts (`NoPageBlocks.cfg`). The rules it gets are still the right ones (`RightRules`). The model reads the switch at once, so it doesn't show this.
- **WebSockets and beacons.** The start script asks for each (`blockSocket`, `blockBeacon`), and the answer follows the same switch as any request. The allowance on questions is a number, not a state. A socket opened while the view holds no page is judged by the page being loaded. It is let through only when WebView never said which one that is.
- **A change of lists between the two questions.** The note in `FrameWorlds.tla` is about one engine. When a new one goes live after a page's start script asked and before its isolated world does, the isolated world gets everything from the new one, and a storage rule can run twice there.
- **A frame that says it is the top one.** In the page's world Maglev has only the caller's word for it, so a frame can begin the note of its page anew. The worst is that the page goes without its late styles or storage rules, or runs one of those rules twice, in that tab only.
- **Blank frames the start script doesn't reach.** WebView sends its scripts to a new frame by a message, so the empty document a frame begins with never has them, also after `document.open()` or a load of `about:blank`. `DocCreated` takes them as reached, and `ScriptletsFirst` is not met there: no scriptlet runs in them. The isolated world of the page hides their ads, late like all it does. Their sockets and beacons are not checked: the page's start script could only wrap them by changing what `contentWindow` gives the page, and the scripts of two frames of one site would then wrap each other's work at every read. On a WebView without isolated worlds nothing is hidden in them.
- **Storage rules in the page's world of a blank frame.** They run again in each one, as they do in uBO. Only the late copies stay out.
- **The blocked page for `$document` rules.** A page in place of the navigation, with Go back and Open anyway (this once); it holds no state beyond the visit.
- **The blocked counter.** It is a number on screen, not a state.

## On a phone

The design page lists every test for phase 1 on a real phone. These are the ones tied to a model:

1. **First launch offline** (`Today`, `DownloadFirst`, 3 steps). Install fresh, turn on airplane mode, open Maglev and open a page with ads from the browser's history or a saved file. Ads are blocked from the first page.
2. **A bad list** (`SaveThenCheck`, `NoCanary`). With a debug build pointing one list at a local server: serve a list cut in half, then a list with the ad rules removed. Neither goes live. Settings shows the old "Updated" time, and the page still blocks.
3. **Kill during an update** (`TextsFirst`). Tap Update now and `am kill` Maglev while it compiles. On reopen, pages block, and "Updated" is the time before.
4. **Switch a list off** (`NeedsRestart`, `NoWaitForRebuild`). Switch EasyList off and open a page EasyList blocks at once. The ad loads. Switch it back on and reload: blocked again.
5. **Scriptlets first** (`OnPageStarted`, `AsyncReply`, 3 steps). Open a page with an anti-adblock wall that uBO's lists defuse. The wall never shows.
6. **Site off** (`FrameOrigin`, `NoReload`). Switch blocking off for a site with ads in iframes. The page reloads, the ads show, including those in iframes. Switch it back on: the page reloads and they are gone.
7. **One visit** (`SiteOffOnReload`). "Reload without blocking" on a site, follow a link to another site (blocked), come back (blocked). Allowed sites is still empty.
8. **A switch that can't build** (`NoTimeOut`). A debug build with a tiny compile budget: switch a list on and open a page. The switch goes back with "Couldn't apply that change", and the page opens within the budget, blocked.
9. **Killed at start** (`NoTries`). A debug build with a 5 s artificial compile: delete `engine.bin`, start, `am kill` during the compile, twice. The third start uses the APK's texts, and pages block.
10. **Reload after a crash** (`CrashForgets`, `ReloadsFirst`). Open a site, follow a link to another one, "Reload without blocking", and end the page's process (`scripts/device/README.md` has the command). Reload opens the second site, still without blocking.
11. **A list set aside** (`RevertsAll`, `RowFromText`). With HaGeZi Pro on, a debug build with a tiny budget for the compile at start and for a download: delete `engine.bin` and start. HaGeZi Pro stays on and its row says it is waiting; after a restart with the normal budgets a day later, or Update now, it shows its rules again. With a second list outside the APK on as well (StevenBlack) and a budget that only HaGeZi Pro runs over, StevenBlack comes back and HaGeZi Pro waits (`AsideTogether`).
12. **A phone too slow for the quick fixes** (`ClearedOnReturn`). A debug build with a tiny budget for the compile of a quick-fix check and no 8 hours to wait: let two checks run out of time, then open more pages. The log says "quick fixes wait: two quick-fix compiles in a row didn't end in time", also after a restart, until Update now is tapped.
13. **Switch during an update** (`NoEpoch`). The same debug build: Update now, then switch EasyList off while it compiles. After both end, an EasyList ad loads, and the generation on disk has EasyList off.
