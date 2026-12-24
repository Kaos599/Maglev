# Media responses

MediaMime starts after the status and any requested range have been checked.
It considers one key, one segment, one byte range or one whole DASH track. A web
page must leave the previously written bytes intact. PHP labels keys and segments
as HTML by default, so for those a page is a reply that is labelled as one and
also opens like one. MediaLabelOnly rejects trusting the label alone.

| Action or property | Production code | Evidence |
|---|---|---|
| Init | A validated response in `stream/fetch.rs` or `driver/stream_run.rs` | Whole-track tests exercise both HTTP 200 and whole-body 206. |
| Check | `fetch_vec_in` reads a key or segment into memory, then calls `is_page_response` and `is_document`. The whole-track branch of `run_track` goes by `is_page_response` before reading bytes, because it writes as it reads. | `media_mime_segment`, `media_mime_range` and both `media_mime_whole_` cases reject labelled pages. |
| KeepsMedia | A key or segment that does not open like a page is kept whatever its label. | `media_mime_keeps_a_key_and_segments_labelled_as_a_page` decrypts a stream served entirely as HTML. |
| Write | The ordered segment writer or whole-track stream writes the accepted body to disk. | `media_mime_keeps_binary_starting_with_tags` checks exact output bytes. |
| NoPageWritten | Refusal ends the track before the offending bytes reach disk. | MediaUnchecked violates the invariant in two steps. `media_mime_ordered_failure_keeps_only_prefix` checks the retained file even when a later response was sent. |
| AcceptMedia, Settles | An accepted body proceeds to the writer. A rejected body ends the attempt. | The positive and negative cases in `driver/link_refused_tests.rs` check transfer state and file contents. |

Progress assumes the response arrives, writes succeed and the enabled step
runs. A whole DASH track labelled as HTML is refused even when it is media. These
checks cover a single parsed media type. They do not model
concurrent requests, mobile fallback, or a server mislabelling a page as
binary. Playlist text goes to the parser separately. The HLS child and DASH
manifest tests cover playable manifests labelled as HTML.
