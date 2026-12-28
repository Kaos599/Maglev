# Homepage screenshots

The phone gallery wraps in both directions. After a swipe, Enter must open
the screenshot that matches the current caption.

Run `node scripts/check-models.js specs/site-gallery`. Four slides cover both
ends and interior slides. The browser check uses the generated pages and
all their screenshots, including right-to-left layouts.

- `Move` models arrow buttons, a feature shortcut or the nearest visible
  image changing during a swipe. The active index wraps at either end.
  `highlight` moves keyboard focus only when the old link owned it.
- `Settle` models the scroll callback after snapping. `center` rotates
  existing nodes about the current selection. Under weak fairness a
  pending swipe settles, even if replaced by another pending swipe.
- `StaleFocus` leaves the former picture focused. `StaleCenter` settles
  at the old index. Each must break its corresponding invariant.

The model assumes the browser eventually snaps. The touch test in
`site/build/verify.mjs --mobile` checks geometry, focus and the two seams.
It also checks that resizing keeps the download button reachable.

The caption identifies `current`. The focused image opens `destination`
on Enter. `StaleLink` moves to a new caption but keeps the previous URL.
The browser check verifies the link activated by a keyboard after a
touch gesture. Outside the phone layout the gallery is removed, and
the resize regression checks focus separately on the desktop page.
