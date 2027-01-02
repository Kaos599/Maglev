# Stream preview

Tap a stream to preview it without saving. A live HLS result uses Play live. A finite result can also be saved separately. Leaving the screen must stop playback.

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
  Error --> Sheet: dismiss or stop
```

## Rules

| Rule | In plain words |
|---|---|
| TypeOK | The screen and ownership flags are well formed. |
| NoLiveSave | Only a finite playlist can enter the download flow. |
| NoBlockedLaunch | A blocked source cannot own a player. |
| ExplicitOnly | A player requires a tap. |
| Released | Only a visible preview owns a player. |

## Designs tried

StreamPreview.cfg checks a foreground player that closes on stop.

## Actions and the code they stand for

| Action | Code |
|---|---|
| Choose | The picker associates a probe result with the current selection |
| Save | A separate action on a finite result in StreamSheet |
| Tap | MaglevEngineModule.previewStream |
| Dismiss | MaglevEngineModule.streamPreviewToken retires the pending tap |
| Launch | StreamPreviewActivity.open consumes a token before starting the player |
| Fail | Bridge rejection or StreamPreviewActivity.showError |
| Leave | Back, Android stopping the activity, or process death |

## What the model leaves out

Buffering, pausing, resuming and reaching the end all keep one player on screen. An error owns at most one dialog. Leaving the activity releases that dialog before the Android window goes away. A playable live stream offers Play live as its primary action and never offers Save. The model covers ownership. Kotlin tests check URL and proxy policy separately.

## Redirects

PreviewRedirects.cfg follows one manifest or media request. Check covers the source, direct route and proxy decision. Receive hands a final response to Media3 or holds a redirect. Redirect closes the intermediate response, discards sensitive headers and either stops or sends a fresh target through Check. Invalid locations and loops take the refusal branch. The Kotlin tests cover URL resolution and concrete header values. The model checks the hop limit and response ownership.
