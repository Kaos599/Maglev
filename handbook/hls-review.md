# HLS checks for 1.9

[Emulator ledger](hls-emulator.csv) · [Track selection model](../specs/hls-track-selection/README.md) · [Engine contract](engine-boundary.md)

The 178 scenario IDs below are component checks on an Android 36 ARM64 emulator. Each ledger row retains its planned dimensions, observations and outstanding checks. A partial row can contain a correct refusal, a successful component test or an unresolved operation. None certifies the full app flow.

| Area | Rows | Observed | Remaining |
|---|---:|---|---|
| Discovery | 60 | WebView 133 ran the page scripts. Targeted repeats confirmed DASH response handling on extensionless paths in cases 32 and 49. | Integrated browser bridge, profile behavior and final response validation |
| Playback | 33 | 27 reached the end with default Media3. Six HEVC transport streams stalled on Goldfish. Those six reached the end with the revised renderer selection. | Full activity, audio and picture inspection, lifecycle timing and requested older or physical devices |
| Downloads | 59 | Rust download driver on Android, each repeated with an unchanged selection. All 51 planned fault injections fired in at least one run, 30 in the original and 21 only in the control. | Android finishing, independent decode, low space, storage picker and process death |
| Live | 26 | Preview policy and Media3 parser processed full and delta playlists, missing history, gaps, moved windows and discontinuities. | Continuous playback, reconnect timing, automatic failover and recording |

## What the checks establish

The 720-case selection comparison rejected all 615 cases requiring reselection and all 30 unproven host moves. It accepted 27 unchanged selections. The remaining 48 synthetic query changes lack stable IDs and are deliberately refused. Separate tests exercise permitted signing changes with unique stable IDs and matching presentation, path and metadata. If either track cannot be verified, ask the user to select again. An origin can still replace bytes at an unchanged address. Equal-length changes without a validator cannot always be detected.

The eight no-fault download rows include four intended refusals for a new host, different child path, changed audio and a duplicated variant. All four stopped before writing media. The other four reached completion or the Android finishing boundary. The driver harness records verifying when a Kotlin finish step remains. For single TS files it exercises the existing fallback when rewrapping is unavailable. It uses synthetic silent media and app-independent temporary storage. A timeout in the ledger is the harness deadline. A recording request exercised the parser only.

The review added checks for duplicate IDs before filtering, a non-first default audio track, retained bytes after interruption, invalid ranges, missing initialization maps, incomplete manifests, shifted timestamps and sparse video. On the emulator 117 browser, 24 preview and 39 export unit tests passed. The focused host Rust run passed 215 tests. The Android Rust run passed 137 tests including the instrumentation that records observations. These totals overlap in scope and should be reported separately.

A checkpoint records whether any track used byte ranges. On HLS resume, Maglev compares the committed prefix when either plan uses ranges, when the old checkpoint lacks that flag, or when the selection allows signed renewal. This can cost one extra download of every saved segment per attempt. Ordinary whole-segment checkpoints without renewal skip that comparison. The range validator ignores URL fragments and rejects weak ETags.

## Release checks still open

- Run the full browser → quality sheet → save → reopen path on the final APK, including private session teardown and both response types on the same path.
- Compare decoded sample timelines and language after interruption, process restart and storage failure. Check both fallback TS and remuxed MP4.
- Repeat device-specific codec cases on the requested hardware. The workaround changes only the relative priority of a known emulator decoder when its software alternative is eligible.
- Keep unfinished playlists out of VOD exports. A recording feature needs separate lifecycle, progress, recovery and duplicate prevention checks before sign-off.
