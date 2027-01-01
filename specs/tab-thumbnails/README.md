# Tab thumbnails

The tab overview shows a small picture of each page in a normal tab, also when the tab is no longer loaded. The picture is whatever the tab last showed. Private tabs show pictures only within the current private session. Sign-in tabs never show pictures. Turning off history hides normal pictures. Hide website content in tab previews stops capture and display in both modes.

Android pauses a hidden WebView, so it can't be drawn later. Maglev draws a tab while it is in front and keeps the picture in memory. The model checks that a kept picture always belongs to the page the tab is on.

| Action | Code | Rule |
|---|---|---|
| Ask, Frame | MaglevBrowserView.requestThumbnail, PageThumbnail.request | The overview asks only the tab in front. `picturePage` copies it from the screen as the overview opens, which includes a playing video. Otherwise it waits for WebView's next frame. A frame that comes after the page changed is ignored. |
| Leave | MaglevBrowserView.pauseNow, PageThumbnail.leave | A tab is drawn, then paused, in one step on the UI thread. A picture the open overview already has stays, because the page was covered since. |
| Settle | MaglevBrowserView.requestThumbnail | A page that came after its tab was hidden is drawn once it shows. |
| Navigate | PageThumbnail.discard | A new page drops the picture of the last one. It can be drawn as soon as it shows, also while it still loads. |
| Sleep, Wake | TabPictures.find | An unloaded tab keeps its picture and finds it by its address. It loads its page again when it wakes. |
| Close | TabPictures.retain | A closed tab's picture goes. |
| EndSession | TabPictures.endSession | Drop private pictures and reject late frames from the ended session. |
| Clear | MaglevBrowserView.hideThumbnails | Clearing history or site data, or a shortage of memory, drops every picture. |

At most 4 MB is kept, about twenty pictures. The tab seen longest ago goes first. Nothing is written to disk or sent to JS. The model follows one tab; `TabPicturesTest` covers the size limit. On Android check a video page, a group, more tabs than stay loaded, a private tab, closing with Undo, clearing history, and Site icons on and off.
