# Answers to a video segment

A video stream comes in many small segments. A server can send nothing, a web page or a refusal in place of one, and the links can run out midway. The model checks that the saved video never gets a hole or something that is no video, and that the playlist is read again only once.

Check it:

```bash
node scripts/check-models.js specs/stream-answers
```

## States

```mermaid
stateDiagram-v2
  state "Asking for the segment" as Asking
  state "Reading the playlist once more" as Reading
  state "Waiting for a new link" as NeedsLink
  [*] --> Asking
  Asking --> Asking: nothing, a page or a refusal, up to 3 times
  Asking --> Saved: the video comes, or the last segment stays empty
  Asking --> Reading: refused after the tries
  Reading --> Asking: same order, count and saved bytes
  Reading --> NeedsLink: anything else
  Asking --> NeedsLink: refused again, or a page after the tries
  Asking --> Paused: you pause it, or the tries of the download are over
  Reading --> Paused: you pause it
  Paused --> Asking: you resume it
```

## Rules

| Rule | In plain words |
|---|---|
| `OnlyVideo` | The file never gets a hole, a page, or a piece of another list. |
| `NoSilentHole` | A segment without bytes counts only at the end of the stream, after the tries. |
| `ReadsOnce` | One run reads the playlist again once at most. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `StreamAnswers.cfg` | Three tries, then the playlist once more, compared with what is saved. | All rules hold. |
| `TakesNothing.cfg` | Took an empty answer as the segment. | `OnlyVideo` breaks: the video has a hole. |
| `TrustsTheLabel.cfg` | Looked only at the label of the answer. | `OnlyVideo` breaks: a page is in the video. |
| `TrustsTheList.cfg` | Went on with new links without comparing. | `OnlyVideo` breaks: a piece of another list is in the video. |
| `ReadsEveryTime.cfg` | Read the playlist again each time. | `ReadsOnce` breaks: a server that refuses everything is asked without end. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `VideoComes`, `NothingComes`, `PageComes` | `native/maglev-core/src/http_dl/stream/fetch.rs` `fetch_vec_in`; `native/maglev-core/src/http_dl/driver/stream_run.rs` `Window::retry_failed`, `run_track` |
| `Refused` | `stream_run.rs` `Window::ease_off`, `Window::retry_failed`, `stream_attempt` |
| `PlaylistRead` | `stream_run.rs` `same_playlist`, `same_order`; `native/maglev-core/src/http_dl/driver/stream_run/recovery.rs` `holds` |
| `YouPause`, `YouResume` | `stream_run.rs` `stream_attempt` |
