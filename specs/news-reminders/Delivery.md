# Delivering a completion and spending its reminder opportunity

These checks extend [Lifetimes](Lifetimes.tla) and [Eligibility](Eligibility.tla).
The count must survive a retry. An offer has only the original moment to appear.

## One eligible generation

[Delivery](Delivery.tla) follows one newly tracked link or torrent. An older baseline
transfer with no news obligation is outside this model. The path cases represent
a configured staging root, its descendant on another configuration and a direct
folder with the same trailing components.

| Step | Required behavior in the engine |
| --- | --- |
| Complete | Rust news.rs staged(root, folder) and Book.complete classify by configured path components. A direct files/Staging lookalike immediately owes a receipt. |
| Poll | EngineHost and NewsCompletions.poll must distinguish an unreadable snapshot from a known absence. Only a complete response can bind the exact generation. |
| Verify | EngineHost.copyOne and copyOneDownload verify destination bytes. Missing evidence leaves a recoverable obligation. Deferring the copy until binding also satisfies this rule. |
| Publish | NewsCompletions.publish can persist the key locally, confirm Book.deliver, or do both. If both fail, keep reconciliation possible. Closed means a copied marker or staging cleanup can now suppress further copy attempts. |
| Restart and Replay | Lose the volatile binding. Preserve staging or equivalent verifiable evidence until publication. Replay a journaled key even after cleanup. Never substitute a reused transfer ID. |
| Commit and Ack | NewsStore.transact counts by key. Failed writes or acknowledgements can stutter. Repeated commits leave the count at one. Book.ack_many can retire the receipt only after commit. |

## The twentieth completion

[Moment](Moment.tla) fixes the other policy inputs at eligible, with browser already
used and watches still available. It separates actual video use from recorded use
and actual work from the sampled idle value.

| Step | Required behavior on Android |
| --- | --- |
| Submit | QuickVideoFlow and VideoJobs record video use through News.noteNewsUse before native submission. An unrelated completion can still suggest video. |
| Probe and Exception | After a valid receipt poll, a failed local activity probe at either check consumes the opportunity as busy. The receipt still counts. |
| StoreFailure and Restart | Retry accounting silently. A reserved notification cannot be posted from replay. |
| Start | NewsActivity.admitting invalidates an idle sample even while NewsActivity.polling is in progress. Work remains busy through the modeled handoff. |
| Commit and HandOff | News.process and NewsNotifications.post must exclude admission across the final idle check and handoff. Reservation and handoff are split so TLC can test intervening work. A healthy idle run must post the first unused tip. |

## Shortest rejected paths

| Configuration | Failure | Steps |
| --- | --- | ---: |
| MissingGeneration | Failed poll then verified copy closes without a key | 3 |
| LinkLost, TorrentLost | Both publication writes fail but cleanup proceeds | 4 |
| SuffixOnly | A direct destination waits for a copy that will never run | 1 |
| EarlyAck | A direct receipt disappears before commit | 2 |
| ProbeThrows | A failed probe leaves a live offer for the next idle poll | 5 |
| CachedIdle | Work starts after sampling and the old idle reading permits posting | 5 |
| QuickMiss, JobMiss | The native video entry point leaves video eligible | 4 |

Run each named configuration, including Delivery and Moment, with
`node scripts/check-models.js specs/news-reminders/Delivery.cfg --jobs 1`
substituting its filename. Progress assumes fair retries, eventual successful
storage and at most one restart per model. Safety allows repeated failures.
The models abstract generation uniqueness, filesystem operations and platform
delivery after handoff. The JNI fixture spelling is a separate static bridge
check and has no runtime transition.
