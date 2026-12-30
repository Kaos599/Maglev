# Stream preview

Tap a stream to preview it without saving. Leaving the screen must stop playback.

```sh
node scripts/check-models.js specs/stream-preview
```

## States

```mermaid
stateDiagram-v2
  [*] --> Sheet
  Sheet --> Opening: tap preview
  Opening --> Preview: consume current token on a resumed screen
  Opening --> Expired: dismiss while pending
  Expired --> Sheet: late launch ignored
  Opening --> Error: rejected
  Preview --> Error: playback fails
  Preview --> Sheet: leave
  Opening --> Sheet: leave
  Error --> Sheet: dismiss
```

## Rules

| Rule | In plain words |
|---|---|
| TypeOK | Only the screens above and Boolean flags exist. |
| ExplicitOnly | A player requires a tap. |
| Released | Only a visible preview owns a player. |

## Designs tried

StreamPreview.cfg checks a foreground player that closes on stop.

## Actions and the code they stand for

| Action | Code |
|---|---|
| Tap | MaglevEngineModule.previewStream |
| Dismiss | MaglevEngineModule.streamPreviewToken retires the pending tap |
| Launch | StreamPreviewActivity.open consumes a token before starting the player |
| Fail | Bridge rejection or StreamPreviewActivity.showError |
| Leave | Back, Android stopping the activity, or process death |

## What the model leaves out

Buffering, pausing, resuming and reaching the end all keep one player on screen. The model covers ownership. Kotlin tests check URL and proxy policy separately.
