# Site checks in Search

Some search sources sit behind a Cloudflare check. Search shows "1 source needs a quick check" with a **Fix** button, you pass the check in a web page inside Maglev, and the source is asked again.

That second request goes out through another part of the app than the web page, and some sites refuse it whatever you pass. Before this model Maglev then dropped your pass and showed Fix again, for ever. With two such sources, one tap on Fix opened them in turn without end. In Settings → Search sources, passing the check took the mark away without asking the source at all.

Now one tap opens each source's check at most once, and a source that refuses Maglev right after its check says so and offers the browser instead. Maglev does nothing to get around a check: it sends the pass you got and takes the answer.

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
  Asked --> Needs: the site asks for a check
  Needs --> Open: you tap Fix, or ? in Settings
  Open --> Needs: you close it
  Open --> Retry: you pass the check
  Retry --> Answered: the site answers
  Retry --> Refuses: the site refuses again
  Answered --> Asked: you search again
  Refuses --> Answered: a later search gets an answer
  Refuses --> [*]: Maglev closes, or you type another address
```

## Rules

| Rule | In plain words |
|---|---|
| `OncePerTap` | One tap on Fix opens each source's check at most once. |
| `StopsAfterRefusal` | Once a source refused a new pass, its check never opens again until the source answers. |
| `RefusalIsReal` | Maglev says "still refuses" only about a source that does. A pass that worked and ran out is an ordinary check. |
| `MarkHonest` | A source loses its "Needs a quick check" mark by answering, not by the check being passed. |
| `FixEnds` | Someone who passes every check that opens is done at some point. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SiteChecks.cfg` | Shipped. A tap on Fix remembers what it opened. The first word on a new pass decides: an answer means it works, a check or a refusal means it doesn't help, whichever search hears it. | All rules hold. |
| `BeforeFix.cfg` | Search before this model: after each check, any other source that still needed one opened. | `OncePerTap` breaks in 7 steps: two sources need a check, you pass the first, the second opens, the first is refused, you pass the second, and the first opens again. |
| `NoMemory.cfg` | Each source once per tap, but a refusal is not remembered. | `StopsAfterRefusal` breaks in 6 steps: you pass the check, the site refuses, Fix is back, you tap it. |
| `ClearOnPass.cfg` | Settings before this model: passing the check took the mark away. | `MarkHonest` breaks in 4 steps. |
| `ShownOnly.cfg` | A refusal counted only while a screen still waited for that search. | `StopsAfterRefusal` breaks in 7 steps: you pass the check and type something else before the refusal arrives. |
| `ExpiredCounts.cfg` | Any check after any pass counted as a refusal. | `RefusalIsReal` breaks in 7 steps: the refusal of an older pass is held against the site that takes the new one. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `TapFix` | `app/(tabs)/search.tsx` `startFix` and `openNextCheck`, with `nextToFix` in `utils/search/siteCheck.ts` |
| `TapCheck` | `app/settings/search-providers.tsx`, the ? button of a source under "Needs a quick check" |
| `Pass` | `components/search/CloudflareSolverSheet.tsx` `check` stores the pass and calls `onSolved`: `handleSolved` in Search, `askAfterCheck` in Settings. Both call `notePassed` and ask the source once. |
| `Close` | `closeCheck` in Search, `onClose` in Settings |
| `NewSearch` | `searchAll` in `utils/search/aggregate.ts`; Search ignores answers of an older request (`reqId`), but `runProvider` still settles them |
| `Check`, `Answer`, `Silence` | `runProvider` in `utils/search/aggregate.ts` → `settleCheck`; `httpText` in `utils/search/http.ts` drops the pass that request used (`dropClearance`) |
| the mark | `needsCheck` in `utils/prefs/search.ts`: `nextNeedsCheck` after a search, `runTest` in Settings |

## What the model leaves out

- **The page a check opens on.** It is a plain function (`checkPage`): the page that answered with the check, so a typed address or a mirror is checked where the search really goes. `scripts/test-search.js` covers it.
- **Android closing Maglev.** Refusals live in memory. After a restart Fix is offered once more, and one refusal ends it again.
- **Another address.** A source asked at another address is another site, so its refusal doesn't carry over.
- **What the check itself does.** Whether you can pass it, and how long that takes, is up to the site and to you. The sheet's own rules are in [`sheet-dismissal/`](../sheet-dismissal/).
