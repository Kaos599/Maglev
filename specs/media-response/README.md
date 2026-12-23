# Media responses

MediaMime starts after the status and any requested range have been checked.
It considers one segment, one byte range or one whole DASH track. An HTML
or XHTML response must leave the previously written bytes intact.

| Action or property | Production code | Evidence |
|---|---|---|
| Init | A validated response in `stream/fetch.rs` or `driver/stream_run.rs` | Whole-track tests exercise both HTTP 200 and whole-body 206. |
| Check | `fetch_vec_in` and the whole-track branch of `run_track` call `is_page_response` before reading bytes. | `media_mime_segment`, `media_mime_range` and both `media_mime_whole_` cases reject labelled pages. |
| Write | The ordered segment writer or whole-track stream writes the accepted body to disk. | `media_mime_keeps_binary_starting_with_tags` checks exact output bytes. |
| NoPageWritten | Refusal ends the track before the offending bytes reach disk. | MediaUnchecked violates the invariant in two steps. `media_mime_ordered_failure_keeps_only_prefix` checks the retained file even when a later response was sent. |
| AcceptMedia, Settles | An accepted body proceeds to the writer. A rejected body ends the attempt. | The positive and negative cases in `driver/link_refused_tests.rs` check transfer state and file contents. |

Progress assumes the response arrives, writes succeed and the enabled step
runs. These checks cover a single parsed media type. They do not model
concurrent requests, mobile fallback, or a server mislabelling a page as
binary. Playlist text goes to the parser separately. The HLS child and DASH
manifest tests cover playable manifests labelled as HTML.
