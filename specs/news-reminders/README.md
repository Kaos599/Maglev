# Reminders

**Approved design.** See the [proposal](../../handbook/designs/news-reminders.md) and [static preview](mockups.html). Run the three models and their counterexamples together.

```sh
node scripts/check-models.js specs/news-reminders --jobs 1
```

## States

```mermaid
stateDiagram-v2
  [*] --> Off
  Off --> Waiting: opt in
  Waiting --> Off: switch off
  Waiting --> Waiting: miss a moment or fail a check
  Waiting --> Visible: eligible milestone or upgrade
  Visible --> Off: switch off
  Visible --> Waiting: upgrade retires old notes and new note is skipped
  Visible --> Visible: upgrade retires old notes and posts eligible new notes
  Visible --> Waiting: open resets streak
  Visible --> Waiting: dismiss keeps streak
  Visible --> Waiting: first Not now
  Visible --> Stopped: second consecutive Not now
  Stopped --> [*]
```

The cooldown starts with the post. Waiting includes the entire cooldown and any time left before a new event. Closing a card never starts a new opportunity.

## Bounds and rules

[News](News.tla) samples counts 0, 4–6, 19–21 and 49–51. Long runs without a milestone collapse to a single step. It explores two upgrades, three milestone messages, two distinct sets of notes, zero to two refusals and elapsed hours 0, 335 and 336 (saturated). The initial age permits a first send. It interleaves switch changes, answers, expiry, restart, repeated delivery of posted and skipped opportunities and arbitrary final eligibility. A retained card across restart is a stutter. Restart can also remove the card.

| Rule | Acceptance condition |
| --- | --- |
| TypeOK | Counters stay bounded and a visible message has a receipt. |
| FifthFirst, RightMoment | Even notes require five completions. A new receipt matches its exact count or a new version. |
| Fortnight, NoClockReset | Posts need 336 hours between them. Losing a card cannot reset the gap. |
| CurrentNotes | Only the installed version’s note may remain visible. Upgrade retires the old note before evaluating eligibility, including during cooldown. |
| OneSlot, Once | No post over a still-valid card or reuse of a sent key. |
| MilestoneFirst | A simultaneous eligible milestone wins over new notes. An ineligible milestone lets eligible notes use the free slot. Both events expire in that decision. |
| NoCatchUp | The count and version identify all passed opportunities. Replaying a skipped key with eligibility restored cannot post it. |
| RefusalPolicy | An independent record of the last explicit answer checks each refusal. Refuse, swipe, refuse must lock. Refuse, open, refuse must leave one strike and keep news enabled. |
| Stopped | The second consecutive refusal prevents re-enabling. An off switch leaves no card. |
| CanNotify | With a free slot, consent and elapsed gap, each next valid event has a path to its intended message, including both the priority and fallback choices in a collision. This checks reachability at the boundary without promising that anyone opts in. |

[Lifetimes](Lifetimes.tla) starts at four earned completions with one additional pre-rollout success already receipted. A new link, a torrent and a second download of the link can bring the count to seven. Success keys survive restart. Running observations can arrive late, repeat after a recheck or never arrive. Only the first receipt for a new success feeds one logical completion to News.

| Rule | Acceptance condition |
| --- | --- |
| FirstFinished | Every pending success can immediately earn one credit, including one never seen running. |
| Once | The count equals four plus distinct new receipts. Baseline, replay and recheck add nothing. |
| EventuallyCounted | With fair processing of pending successes, each eventually has a receipt, even across restarts. |

[Eligibility](Eligibility.tla) expands the ready input independently. It checks 07:59, 08:00, 21:59 and 22:00, with one blocker at a time or none. The blockers represent a download, app-wide block, permission denial, news channel block or switch-off. For each message it explores all relevant subsets of observed actions. A previously read note refers only to this version. Unavailable or uncertain features are treated as used.

| Rule | Acceptance condition |
| --- | --- |
| GoodMoment | Only idle, permitted daytime samples can pass. |
| Independent | A news decision leaves transfer channel choices alone. This flag models settings ownership, not OS delivery under an app-wide block. |
| Unused, FirstUnused | No known completed request. Either support action suffices. Pick the first unused feature in Browser, video, Watches order. |
| Decision | Under weak fairness a stable sample resolves. It selects a message exactly when eligible. |

## Action mapping for implementation review

Trace the approved rules through [completion receipts](../../native/maglev-core/src/news.rs), [native delivery](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/service/NewsCompletions.kt) and [app synchronization](../../components/NewsSync.tsx). Device checks below are acceptance criteria.

| Action | Source and acceptance check |
| --- | --- |
| Init, Switch | [Notifications settings](../../app/settings/notifications.tsx), the switch on the last [setup](../../app/onboarding.tsx) step (starts off; Continue with it off turns nothing on) and [search](../../utils/settingsIndex.ts). Verify default off, persist, find, toggle, cancel and lock on API 24 and 36. |
| Add, Complete | Persist a generation before work starts and record success with the completed state. Test a re-add with the same ID, a cancelled transfer and a pre-rollout finished row. |
| ObserveRunning, ObserveFinished, Finish | [EngineHost](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt) currently requires a previous unfinished observation in both `detectCompletions` and `detectDownloadCompletions`. Keep those notification detectors separate. For each engine, start at four, add and finish before polling, then consume the durable success. Expect five and one milestone decision. Replay after restart, recheck and consume again. Expect no change. Race two distinct finishes and expect six with just one fifth milestone. |
| Restart (Lifetimes) | Kill before receipt commit and after commit but before acknowledgement. Recover the count exactly once in both cases, with no delayed reminder. |
| Together | Batch a finish and upgrade observed together in one transaction. Test counts 5, 20 and 50 with both candidates eligible, only one eligible and neither eligible. Retire stale notes first. Evaluate both against the new count. Verify at most one post and no later delivery of the loser. |
| Replay | Skip a milestone or version while blocked. Restore permission, opt in or let the cooldown expire, then redeliver the same event across restart. Expect no new receipt or post. |
| Upgrade | [Installed notes](../../app/settings/whats-new.tsx). Install another upgrade with the previous note visible. Check retirement when blocked, missing notes or still cooling down, and a fresh token when eligible. Verify stale taps do nothing and a visible milestone survives. |
| Watches destination | Open [Search](../../app/%28tabs%29/search.tsx) at `/search` with no Watches. Run a search and tap **Watch**. Verify only that explicit action calls `addWatchToStore`. |
| Sample, Select, Pick | [Tips](../../constants/tipsCopy.ts), [About](../../constants/aboutCopy.ts), [star preferences](../../utils/prefs/star.ts), [star ticket](../../components/settings/StarTicket.tsx) and [reminder signals](../../utils/news.ts). Test each destination and eligibility combination, including the [legacy refusal policy](../../utils/star.ts). |
| Decide, Wait | [Policy](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/news/NewsPolicy.kt) runs before [delivery](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/news/NewsNotifications.kt) posts. Test busy and quiet boundaries, 336 hours across clock changes and channel isolation. |
| Answer, Restart | [Persistent reservation and token checks](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/news/NewsStore.kt). Simulate crash around post, duplicate and stale taps, refusal then swipe then refusal, refusal then open then refusal, and switch-off racing delivery. |

## Rejected designs

Each configuration checks its named rule on the shortest counterexample. A step is one model transition.

| Configuration | Fault | Rule | Steps |
| --- | --- | --- | --- |
| NotesFirst | Choose notes over an eligible simultaneous milestone | MilestoneFirst | 3 |
| CatchUp | Replay an expired opportunity once gates allow delivery | NoCatchUp | 4 |
| SwipeResets | Forget the first refusal on swipe and allow news after the next refusal | RefusalPolicy | 12 |
| OpenKeeps | Keep a refusal across an open and stop news after one more refusal | RefusalPolicy | 12 |
| StaleNote | Leave the first note visible through another upgrade | CurrentNotes | 4 |
| EdgeOnly | Require a running observation before crediting success | FirstFinished | 2 |
| EarlyUpdate | Opt in and upgrade before five | FifthFirst | 2 |
| ShortGap | Post again too soon | Fortnight | 4 |
| Overwrite | Replace a still visible card after the gap | OneSlot | 6 |
| Duplicate | Repost a consumed key | Once | 7 |
| ForgetStop | Allow the switch after two refusals | Stopped | 9 |
| ResetOnRestart | Lose the cooldown on restart | NoClockReset | 4 |
| AtNight, DuringDownload | Ignore quiet hours or a running transfer | GoodMoment | 1 each |
| UsedFeature | Always pick Browser | Unused | 1 |
| SharedChannel | Blocking news also changes transfer settings | Independent | 1 |

## Limits

The three models check receipt accounting, reminder decisions and eligibility separately. They assume stable lifetime keys, durable success records and serialized atomic commits. They do not prove the integration between models, Android event batching, Android posting, navigation, layout, wall-clock accuracy, crash consistency, permission races or external account state. Only events in the same transaction compete for priority. Separately observed events retain their arrival order. External membership, stars and sponsorships remain unknown without tracking. No liveness claim requires a person to dismiss a card or another event to occur.
