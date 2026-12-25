# Site checks in Search

Some search sources sit behind a Cloudflare check. Search shows "1 source needs a quick check" with a **Fix** button, you pass the check in a web page inside Maglev, and the source is asked again.

That second request goes out through another part of the app than the web page, and some sites refuse it whatever you pass. Before this model Maglev then dropped your pass and showed Fix again, for ever. With two such sources, one tap on Fix opened them in turn without end. In Settings → Search sources, passing the check took the mark away without asking the source at all.

Now one tap opens each source's check at most once, and a source that refuses Maglev right after its check says so and offers the browser instead. A site may also refuse only now and then, so a refusal counts only when that very request carried a pass that was still good, and Settings can always clear it. Maglev does nothing to get around a check: it sends the pass you got and takes the answer.

Check it:

```bash
node scripts/check-models.js specs/search-site-checks
```

## States

One source, in the shipped design (`SiteChecks.cfg`).

```mermaid
stateDiagram-v2
  state "Asked" as Asked
  state "Answered" as Answered
  state "Needs a quick check" as Needs
  state "Check open" as Open
  state "Asked with the new pass" as Retry
  state "Still refuses Maglev" as Refuses

  [*] --> Asked: you search
  Asked --> Answered: the site answers
  Asked --> Needs: the site asks for a check, or refuses a pass that is old or stayed at home
  Needs --> Open: you tap Fix, or ? in Settings
  Open --> Needs: you close it
  Open --> Retry: you pass the check
  Retry --> Answered: the site answers
  Retry --> Refuses: the site refuses again
  Answered --> Asked: you search again
  Refuses --> Answered: a later search gets an answer
  Refuses --> Needs: you clear the robot-check passes and search again, or another of its sites asks for a check
  Refuses --> [*]: Maglev closes, or you type another address
```

## Rules

| Rule | In plain words |
|---|---|
| `OncePerTap` | One tap on Fix opens each source's check at most once. |
| `StopsAfterRefusal` | Once a source refused a new pass, its check never opens again until the source answers or you clear the passes. |
| `RefusalIsReal` | Maglev says "still refuses" only about a source whose site now asking refused a request carrying a pass that was still good. A pass that ran out, or that the request didn't carry, is an ordinary check, and so is one from another of its sites. |
| `WayBack` | While Maglev remembers a refusal, Settings offers to clear it. |
| `MarkHonest` | A source loses its "Needs a quick check" mark by answering, not by the check being passed. |
| `FixEnds` | Someone who passes every check that opens is done at some point. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SiteChecks.cfg` | Shipped. A tap on Fix remembers what it opened. The first word on a new pass decides: an answer means it works, a check or a refusal means it doesn't help, whichever search hears it. The word counts only from a request that carried the pass, within half an hour. | All rules hold. |
| `BeforeFix.cfg` | Search before this model: after each check, any other source that still needed one opened. | `OncePerTap` breaks in 7 steps: two sources need a check, you pass the first, the second opens, the first is refused, you pass the second, and the first opens again. |
| `NoMemory.cfg` | Each source once per tap, but a refusal is not remembered. | `StopsAfterRefusal` breaks in 6 steps: you pass the check, the site refuses, Fix is back, you tap it. |
| `ClearOnPass.cfg` | Settings before this model: passing the check took the mark away. | `MarkHonest` breaks in 4 steps. |
| `ShownOnly.cfg` | A refusal counted only while a screen still waited for that search. | `StopsAfterRefusal` breaks in 7 steps: you pass the check and type something else before the refusal arrives. |
| `ExpiredCounts.cfg` | Any check a request with a pass gets counted as a refusal. | `RefusalIsReal` breaks in 6 steps: the pass ran out, and the site is said to refuse Maglev. |
| `OldPassCounts.cfg` | A pass nothing had answered with yet stayed new however old it was. | `RefusalIsReal` breaks in 6 steps: you pass the check, there is no connection for half an hour, and the next search is told the pass ran out. |
| `AnyRequest.cfg` | A check after a new pass counted, whether or not that request carried it. | `RefusalIsReal` breaks in 5 steps: you pass the check at one address of a source, and the next request goes to another one, which asks for its own. |
| `StickyRefusal.cfg` | A refusal stayed when another site of the source asked for a check of its own. | `RefusalIsReal` breaks in 7 steps: one site refused your pass, and the next search reaches another one, which is called refusing though you never passed its check. |
| `PassOnlyClear.cfg` | Settings showed **Clear robot-check passes** only while a pass was left. | `WayBack` breaks in 5 steps: the refusal takes the pass away, and the row with it, though the site might take the next pass. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `TapFix` | `app/(tabs)/search.tsx` `startFix` and `openNextCheck`, with `nextToFix` in `utils/search/siteCheck.ts` |
| `TapCheck` | `app/settings/search-providers.tsx`, the ? button of a source under "Needs a quick check" |
| `Pass` | `components/search/CloudflareSolverSheet.tsx` `check` stores the pass and calls `onSolved`: `handleSolved` in Search, `askAfterCheck` in Settings. Both call `notePassed` and ask the source once. |
| `Close` | `closeCheck` in Search, `onClose` in Settings; also **Open** and the source's name, which the sheet offers when no check came up |
| `Age` | `PASS_MS` in `utils/search/siteCheck.ts`: half an hour, how long Cloudflare lets a pass count unless a site says otherwise |
| `Clear` | "Clear robot-check passes" in `app/settings/search-providers.tsx`, shown while a pass or a refusal (`hasRefusals`) is held; `clearSiteChecks` in `utils/prefs/search.ts` |
| `NewSearch` | `searchAll` in `utils/search/aggregate.ts`; Search ignores answers of an older request (`reqId`), but `runProvider` still settles them |
| `Check`, `Answer`, `Silence` | `runProvider` in `utils/search/aggregate.ts` → `settleCheck`, and `dropClearance` for the pass that request used. `httpText` in `utils/search/http.ts` says which pass that was (`carried` in the model). |
| the mark | `needsCheck` in `utils/prefs/search.ts`: `nextNeedsCheck` after a search, `runTest` in Settings |

## What the model leaves out

- **The page a check opens on.** It is a plain function (`checkPage`): the page that answered with the check, so a typed address or a mirror is checked where the search really goes. `scripts/test-search.js` covers it.
- **A result's own page.** Some sources show the magnet only there, and a site may guard that page and not its search. A check there says nothing about the search, so it keeps the pass and Add offers the page in the browser. `scripts/test-search.js` covers it.
- **Android closing Maglev.** Refusals live in memory. After a restart Fix is offered once more, and one refusal ends it again.
- **Another address.** A source asked at another address is another site, so its refusal doesn't carry over. A source with several addresses of its own is one source here; `elsewhere` in `Check` is a check from another of its sites.
- **A closed line in Search.** It is forgotten with its refusal (`stillRefused`), so a refusal that comes back is shown again.
- **What the check itself does.** Whether you can pass it, and how long that takes, is up to the site and to you. The sheet's own rules are in [`sheet-dismissal/`](../sheet-dismissal/).
