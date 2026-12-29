# Queue a post before it loads

Queueing a photo or mixed post before it loads keeps its children in Not started across a restart. Resume all leaves them there. Backup Start all can start restored transfers. Individual Start for a queued item uses the [Add to queue model](../add-to-queue/README.md).

| Model step | Code |
| --- | --- |
| Add | `VideoJobs` retains the queued post's parent ID. `PlaylistQueue` applies the queued hold when it adds a photo or video child. |
| Restart | `WorkStore` reloads the parent ID. `NotStarted` can recover the queued mark. |
| ResumeAll | `EngineHost` excludes Not started rows from Resume all. |
| RestoreStart | `PlaylistQueue` and the native add path keep backup start authority for eligible restored transfers. |

`EarlyPostQueue.cfg` checks that post children retain their mark and stay paused after Resume all, that restored transfers alone have backup start authority, and that the ordinary batch keeps its mark. `EarlyPostQueueIgnored.cfg` removes post recognition. Its counterexample starts a post child through Resume all.
