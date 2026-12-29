# Constrained origins and whole responses

[Previous results](../v4/README.md) · [Pilot data](pilots/) · [Method](../../README.md)

## Architecture review

A public GitHub search covered Rust transfer engines and runtime implementations. Project descriptions are design references, not independent speed measurements.

* [Snatch](https://github.com/derniercri/snatch/blob/devel/README.md) describes falling back to a single thread without partial responses. Here the normal probe already receives the whole response if the server ignores Range. A fresh Auto download can now give that response directly to the immediately admitted single-stream worker.
* [Zing](https://github.com/TharukRenuja/zing/blob/main/README.md) describes adaptive concurrency and racing the last blocks. Maglev measures progress but avoids sending duplicate speculative requests while a host is refusing extra slots. It can instead combine the remaining unissued ranges after a failed capacity check.
* [OctoHeft](https://github.com/Th3Gold3nRainbow/OctoHeft/blob/main/README.md) describes adaptive concurrency, strict range checks and Windows preallocation. Android storage does not share NTFS-specific behavior. Preserve Maglev's validated layouts, storage checks and existing server backoff.
* [Tokio file I/O](https://github.com/tokio-rs/tokio/blob/master/tokio/src/fs/mod.rs) explains the cost of repeated blocking jobs. [Bytes](https://github.com/tokio-rs/bytes/blob/master/src/bytes.rs) supports shared views. Following [Rust Skills](https://github.com/leonardomso/rust-skills/tree/0e94a9e517cb2539bfd30694f5d785f610c27374), the new path transfers ownership of the response without collecting it. Single-stream write buffers now request at most the remaining known bytes, retaining a 512 KiB maximum block. A 256 KiB file thus requests 256 KiB less initial capacity. This does not guarantee lower resident memory.
* [HTTP semantics, combining parts](https://github.com/httpwg/http-core/blob/main/rfc9110.xml#L8831-L8844) requires a common strong validator for safe combination. Equal sizes or matching samples cannot rule out a changed unsampled region. The no-validator case stays on a single response. Its 12 MiB payload at 5 MiB/s per connection takes at least 2.4 seconds on that path. The prior aria2-next median of 0.325 seconds used eight connections. There is no integrity-preserving route to that time on this fixture with the current single-origin evidence.

## Eight previous losses

| Case | Hypothesis and action |
| --- | --- |
| single | Serial 1 MiB requests encounter per-request overhead. Combine remaining work after the failed probe if aggregate written progress predicts completion before the next capacity check. The 3 s transfer floor leaves little room. |
| limited | Same policy with two survivors. Balance short work before issuing the larger final ranges. |
| staggered | A recovery probe can precede a brief capacity increase. Later probes must respect backoff. Combining work saves repeated 60 ms setups during that wait. |
| sequential | The server ignored the one-byte range. Avoid discarding the full response and starting a second request. The single-stream payload floor is 2.4 s. |
| no-validator | No trusted version identifier. Retain protection against stitching different revisions. |
| distance | Response setup repeats at each growth wave. Tried moving work to earlier lanes after measuring slow headers. |
| edge-redirect | A temporary redirect repeats per request. A redacted display address cannot become an authorized reusable destination. The balance experiment below removed no redirects. |
| mobile-rtt | Probe latency adds to an 8 s payload floor. The probe precedes admission, storage and duplicate decisions. Requesting a larger body speculatively could spend metered data on paused or queued jobs. |

## Experiments and rejection criteria

[First pilot](pilots/pilot.jsonl) used seed 9349, five rounds and the previous build, candidate and aria2-next on seven workloads. The two Maglev builds ran recover-limit separately. The 115 outputs verified. Staggered fell from 4.038 to 3.768 s, 23 to 18 requests. Single fell from 3.067 to 3.055 s. Sequential dropped from two requests to one. Adversarial review led to replacing the last-lane rate estimate with the aggregate rate since startup. The final code also excludes one-byte responses, drops retained bodies before conflicting file comparisons and exits on stale ownership.

[Delayed-wave pilot](pilots/wave.jsonl) used seed 9451, five rounds and both Maglev builds. The 60 outputs verified. It shifted up to a third of the second wave's original byte count from later lanes to earlier ones after slow headers. Distance fell from 1.090 to 1.043 s and edge-redirect from 1.027 to 0.991 s, but shared mobile RTT rose from 8.442 to 8.529 s. Rejected because setup delay alone could not establish an advantage on a shared link. Neither pilot enters the confirmation score.

The whole-response path accepts only classified, unencoded, non-multipart 200 responses longer than one byte without Content-Range. A queued, paused or conflicting transfer discards the response. The worker still owns the file turn and uses the normal validation, pacing, retry and publication code. Tests exercise exact data, truncation, a contradictory one-byte 200, a user pause and an occupied queue. The contradictory response must fail the existing changed-file check. The compact suffix model checked 51,156 states. It checks layout and queue invariants after admission, not the accuracy of timing predictions.
