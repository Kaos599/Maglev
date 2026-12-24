# Interactive stream choices

[VariantChoice.tla](VariantChoice.tla) checks which probes explicitly request quality discovery and which original IDs the sheet can submit. [VariantChoice.cfg](VariantChoice.cfg) selects the safe design.

## Caller boundary

The caller sets `listStreamQualities: true` only for interactive quality discovery. Flag models the value supplied on each call. ExplicitOpt checks each interactive entry point and SheetOnly rejects opt-in elsewhere.

| Entry point | Explicit opt-in | Result |
| --- | --- | --- |
| Browser stream sheet | Yes | Show the available qualities. |
| Add a Link stream sheet | Yes | Show the available qualities in the shared StreamSheet. |
| Typed .m3u8 or .mpd eligibility preflight in Add a Link | Yes, separately for each extension | Determine whether to open the sheet. |
| Size estimation and other noninteractive probes | No | Stop at the first failure. No selection or submission. |
| Preselected site, preselected video and download | No | Stop at the first failure and keep the supplied variant ID. |

OpenSheet represents a typed link qualifying for the sheet. It starts a fresh Add a Link probe with its own explicit opt-in, empty list and unused fallback. The preflight cannot submit a selection. Direct entry to the Add a Link sheet covers a stream identified without a typed extension.

Failure represents an eligible HLS child failure. One transition into fallback stands for the bounded search in [VariantProbe.tla](VariantProbe.tla). The next outcome represents that search's final result. A typed extension identifies the caller before content detection. Both extensions request discovery. The HLS example applies only when the content is an HLS master. This model defines no DASH retry behavior.

## Audio and submission

The master uses sparse original IDs. Its HLS variant links model the per-variant `audioTrackIds` returned by the probe. Track labels can repeat across groups. In particular, a1 and a5 have the same language.

| Variant IDs | Available audio IDs | Initial choice |
| --- | --- | --- |
| v1, v3 | a1, a4 | a1 |
| v4, v9 | a5, a8 | a5 |
| v6 | a9 | a9 |
| v7 | None | Omit the audio ID |

A successful sheet fallback removes v9. Choose represents a preference or a tap in StreamSheet. It derives the menu from the selected variant. Pick records the user's track. Moving from v1 to v3 keeps a4. Moving from v3 to v4 resets a4 to a5 and updates the visible selection in the same transition. Selecting v7 clears both the ID and its indicator.

Submit represents the sheet's selection passed to startDownload. It checks the current variant, the selected track and membership in the current menu. TLC considers every modeled variant and track, an absent track and an unknown track. A stale callback cannot submit an old ID even if the two variants share a group or the old audio is still available. Resolve preserves the submitted variant when the request fails.

## Verification

TLC 2.19 with one worker generated 604 states and explored 256 distinct states with none left. Terminal states stutter explicitly. Available and Ready check that valid choices and submission are enabled. CanDiscover checks that an eligible first failure can actually enter discovery.

| Rejected configuration suffix | Rule | Witness |
| --- | --- | --- |
| Implicit | OptIn | Size estimation falls back without opt-in. |
| Caller | SheetOnly | A noninteractive caller sets the discovery flag. |
| Browser, Add | ExplicitOpt | The browser or Add a Link sheet omits its flag. |
| M3u8, Mpd | ExplicitOpt | A typed-link eligibility preflight omits its flag. |
| Carry | FreshProbe | The sheet inherits a preflight fallback after an eligible failure. |
| AudioIds | OriginalGroups | Group-local numbering replaces original IDs. |
| Language | OriginalGroups | The same-language a1 replaces a5 across groups. |
| Global | LocalMenu | The sheet offers tracks from every group. |
| Keep | Compatible | A quality change retains an unavailable track. |
| Silent | Visible | The selected track resets while the old indicator remains. |
| Forget | Preserve | Switching quality within a group loses a compatible choice. |
| Unchecked | Submitted | A callback submits an unavailable audio ID. |
| OldAudio | Exact | A callback submits an available but unselected track. |
| OldQuality | Exact | A callback submits another quality sharing the same menu. |
| Dense | Stable | The download uses a renumbered variant. |
| Downgrade | Fixed | A failed preselected v9 download tries v1. |

## Limits

The audio and selection checks assume a stable valid HLS master, complete per-variant track IDs, a trusted caller classification and atomic sheet transitions. It abstracts the visible selection as a marker including the single-track and no-track cases. It does not verify URL classification, eligibility response codes, actual flag forwarding, rendering, React scheduling, bridge serialization, native resolution of foreign audio IDs outside the sheet, missing metadata on older engines, changes between master reads, DASH or network behavior.
