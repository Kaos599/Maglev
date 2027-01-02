# HLS track selection across master reads

The parser and selection code implement the identity design for newly probed HLS tracks.

An inspection chooses one video and one audio rendition. The master may reorder or remove either before the first start or a later resume. An identity-bearing selection resolves only to that same identity; an absent or ambiguous match fails instead of choosing a positional replacement. `Positional.cfg` retains the rejected index-based design; `AudioFallback.cfg` retains the rejected default-audio fallback.

`Change` stands for a new master read; `Attempt` is the selection in `http_dl/stream/plan.rs` called by `stream::resolve` for a download or resume. `Stop` stands for interruption before another resolve. The model abstracts identities as unique values: it does not establish that a server keeps content unchanged at a reused URI, nor model network, credentials, sidecar writes, or whether a refreshed signed URI identifies the same content.

`DefaultSelection` additionally records the automatic audio identity and held bytes across a reread and stop. A removed or ambiguous automatic track is refused without dropping saved bytes; `DefaultFallback.cfg` rejects silently switching to another track. Legacy positional IDs cannot establish a master identity and are refused on resolve. The UI recovery action is outside the model.

`SiteAudioGuard` models starting a video-site row when the reader identifies different audio languages for the same HLS master at the target height. The selected variant must advertise separate audio and scope the unique exact match for the selected language. `SiteAudioGuardIgnored.cfg` rejects ignoring the language conflict. `SiteAudioGuardGlobal.cfg` rejects choosing from all probe tracks. The model takes normalized language tags and master identity as inputs. Its ordinary result delegates to existing selection rules.

### Signed track renewal

`SignedRenewal` models the decision to append to a retained renewable HLS download. Each track may be unchanged or carry a new signature on a unique stable ID within the same presentation and child resource. Unscoped rotation, duplicated IDs, and different programs or paths stop the download. The prefix represents the result of comparing previously written bytes. The negative bandwidth model accepts a substitution with the same advertised bitrate. Rust tests cover the concrete URI comparisons, uniqueness before filtering and prefix checks.
