# Extractor routing (draft)

This model covers only a proposed new reader route. It is not connected to the app. Existing private-tab, file,
stream, cloud, magnet, and account flows continue to have their own rules. The new route may read only a page that
the caller has established is public, after an explicit action, outside a private tab, and without a prior refusal.
An unknown match, or an absent or outdated identity, is not eligible for the proposed route.

| Rule | Meaning |
|---|---|
| `Eligible` | Every new-route read has all five eligibility conditions. |
| `CurrentIndex` | Any match-directed read starts with the same reader that supplied the match. |

`Route.cfg` is the earlier candidate. `Private.cfg`, `Nonpublic.cfg`, `Denied.cfg`, `Consent.cfg`, and `Stale.cfg` deliberately
remove one guard each and must violate the named rule. `Update` and `Rollback` assume the updater cannot swap the reader
while a read holds its lock. A real integration must enforce that assumption across deciding and starting a read.

| Model action | Code and remaining work |
|---|---|
| `Choose`, `Read` | Proposed policy: `utils/extractorRouting.ts` `routeReader`; paste, share and retry are not yet connected. The identity comparison in JS is preliminary, not atomic with a read. |
| `Finish` | `VideoSites.run` releases the reader lock and completes the holder. |
| `Update`, `Rollback` | `YtDlpInstall.install` and startup repair stop the matcher while holding the write lock. They refuse to swap if it has not exited. |
| `Index` | `ExtractorMatcher` issues a one-use URL-bound ticket while holding `YtDlpInstall.reading`; no ticket is issued for an unknown match. |

The privacy state can be regular, private or unknown; only regular permits the proposed read. `Read` models the
generation check and read start as one atomic action. `ReaderGuard.run` checks the ticket and fresh privacy snapshot under
the swap lock, then runs the complete guarded operation under that lock. `VideoSites.readMatched` skips unbound cached
and joined reads. This internal operation is not connected to a screen or exposed as a bridge read: public-page and
request-policy evidence are still missing. The existing explicit reader keeps its own cache and join behavior.

The model assumes the caller's public/private, refusal and kind classifications are correct. It does not model redirects,
changing requests, process death during index publication, account use, file probing, asynchronous callbacks, or extractor
matching. Those require separate rules and implementation checks. It does not prove a URL is public from its shape.

The Android matcher keeps one Python process alive and calls the installed yt-dlp extractors' `suitable` methods. It
returns `specific` with a ticket or `unknown` without one; `unknown` includes errors. It rejects Python socket and subprocess audit events,
serializes requests and stops a timed-out worker. The audit hook is not an OS sandbox. A production route still needs to establish eligibility
and connect paste, share and retry. Desktop timings and fixture results are not Android timings or proof of coverage
across reader versions. The process's memory use on Android has not been measured.

The caller's deadline includes startup. Cancellation during startup stops waiting and prevents the URL being sent, but
cannot interrupt the operating system's process launch. A stuck launch keeps the updater's read lock until it returns;
the pending-request cap bounds how many such requests can accumulate.

`Worker.cfg` models a worker across matches, cancellation and reader swaps. `WorkerLate.cfg` accepts an answer after a
cancellation, `WorkerStale.cfg` reuses a worker after a swap, and `WorkerNoStop.cfg` swaps even if a worker cannot stop.
`WorkerRecovery.cfg` follows a failed stop through later retries. `ExtractorProcess.close` checks child exit, and
`ExtractorWorker.retire` also checks that the matching thread has ended. The negative configurations allow recovery
after child exit alone or leave matching disabled after both have stopped.

`GetInfoGate` separates a direct Get info tap from share and retry, a successful HTML answer from evidence that a page is
public, and regular browsing from private or unknown state. It requires a request policy enforced for the read and its
redirects, and an unchanged submission epoch. Its negative configurations omit each guard. This describes prerequisites,
not a new implemented read: the current probe and matcher do not supply the required public-page and enforcement evidence.
`Leave` and `Replace` map to invalidating `token` in Add a link before an asynchronous answer can start another operation.
The model abstracts the policy enforcement as an external fact and does not prove DNS, redirects or reader locking. It
models one pending answer at a time, not an old answer arriving while a replacement submission is pending; the screen
callback test covers that ordering for the current probe path.

`BoundRead` adds changes between the match and the actual guarded start. Its `Bound` rule requires the same generation,
regular privacy at that point, a specific match and a fresh operation. Its five negative configurations remove the generation or privacy
guard, accept an unknown match, or wrongly reuse a cache or running read. `Match` maps to `ExtractorMatcher.match`; `Swap` to the generation
rotation under `YtDlpInstall`'s write lock; `Start` to `ReaderGuard.run` on the worker thread; `Finish` to its unlock.
The model treats the privacy snapshot as instantaneous and does not guarantee privacy remains unchanged after start.
