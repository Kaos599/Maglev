# Bounded HLS child probing

[VariantProbe.tla](VariantProbe.tla) starts after one valid master has been read for a public, authorized stream. [VariantProbe.cfg](VariantProbe.cfg) checks one probe round. The master, request context and access policy stay fixed.

## Probe contract

Start with the best advertised variant. On a child HTTP 403, 404 or 410, exclude that resolved URI and every row naming it from further attempts. Try the best remaining URI until one succeeds, no distinct URI remains, or three child attempts have been made. An attempt counts when selected, including the first.

Return the first child error if every attempted child failed with an eligible status. On any other failure, immediately return that failure even after an earlier eligible error. This includes 401, 429, network failure, a policy rejection, malformed or unsupported media, live or encrypted content and all other errors. A policy rejection ends probing before any disallowed request. No alternate credentials, headers, guessed URIs or master refresh are part of this rule.

On the first usable media playlist, stop probing. Use its duration and offer every original row except those whose URI failed. Preserve the original variant IDs, including gaps, and keep untried rows available. A listed but untried quality has no guarantee of playability.

Apply the saved quality setting to the remaining rows. For sized variants choose the tallest within the cap, or the shortest if all exceed it. Ask leaves selection empty. Starting a download uses only the explicitly selected original ID. Even a later 403 for that selection must surface as an error without switching to the probe winner.

## Mapping and examples

| Model | Implementation responsibility |
| --- | --- |
| Init, Fail | The HLS master branch of stream/mod.rs probe, child fetch and error classification. The first choice follows plan.rs best_hls_variant. |
| Success | Filter master variants before plan.rs probe_hls_master exposes IDs derived from the original indices. |
| Preferred | streamChoice.ts pickStreamVariant applied by StreamSheet.tsx. |
| Select, Resolve | Pass the selected ID through buildSelection and resolve it through select_hls. |

Four masters use prefixes of this table with two through five rows. The URI names represent equality after resolution. They are never fetched.

| Original ID | Height | URI |
| --- | ---: | --- |
| v0 | 900 | high |
| v1 | 1080 | high |
| v2 | 480 | small |
| v3 | 720 | medium |
| v4 | 360 | low |

On the full master, v1 returning 403 and v3 succeeding leaves v2, v3 and v4. A 480 preference selects v2. An explicit v4 selection stays v4. If v1, v3 and v2 return 403, 404 and 410, return the first 403 without trying v4. A 429 from v3 instead ends the round with 429.

## Rejected designs

Each suffix identifies a VariantProbe configuration. TLC checks the same invariants for every design.

| Suffix | Rule | Counterexample |
| --- | --- | --- |
| First | BestFirst | The first listed row wins over the taller second row. |
| Fourth | Bounded | Three eligible failures lead to a fourth URI. |
| Duplicate | Distinct | An alias of the refused child is tried again. |
| Quit | Exhausted | Probing stops while another URI and an attempt remain. |
| 401, 429, Network, Policy, Malformed, Live, Encrypted, Other | ChildOnly | The indicated terminal failure triggers another attempt. |
| Last | Original | A later eligible failure replaces the original error. |
| Mask | Terminal | The first error hides a terminal failure. |
| Alias | NoAliases | The failed row disappears but its alias remains. |
| WinnerOnly | Complete | Success drops other available rows. |
| Dense | StableIds | Filtering renumbers surviving rows. |
| Preference | Quality | The probe winner overrides a quality cap. |
| Ask | Quality | Ask silently preselects a row. |
| Switch | Explicit | A failed explicit download tries the probe winner. |

## Proof limits

TLC 2.19 with one worker generated 2,289 states and explored 1,385 distinct states with none left in the safe design. Terminal states explicitly stutter. Each child attempt nondeterministically succeeds or returns an error class. The model assumes each attempt returns and does not prove network timeouts.

The model uses unique known heights, fixed URI equality, stable master contents and error identity represented by the original row and class. It excludes bandwidth ties, unsized or audio-only variants, redirects, URI normalization, parsing, duration arithmetic, policy enforcement and changes to the master between probe and download. The bound covers child candidates within one probe. It does not cover transport retries, outer sheet retries, or other requests during download. All 20 rejected configurations violated their expected invariant. Implementation conformance requires separate tests.
