# Check a download the page interrupts

Some file hosts close their menu by going back one history entry just after the tap. That cancels the file request
before the server answers. `interrupted-download-server.js` serves a page that does the same, with a cookie set by
script and a file that takes 900 ms to answer.

Use a disposable Android emulator with the Maglev PR build. Record the build revision, Android version and WebView
version.

The page needs a public-looking name, because Maglev never offers Retry for an address on the local network.
`files.localtest.me` and `cdn.localtest.me` are public names that lead to 127.0.0.1, so `adb reverse` reaches this
computer. If your DNS refuses them, use another name that leads to 127.0.0.1.

```sh
adb -s "$serial" reverse tcp:18879 tcp:18879
adb -s "$serial" logcat -c
node scripts/device/interrupted-download-server.js     # prints the file size and SHA-256, then one line per request
adb -s "$serial" logcat -s MaglevHandoff               # in a second terminal
```

Type `http://files.localtest.me:18879/` in the PR browser, tap a file, then tap **Download**.

| Do this | Expect in Maglev | Expect from the server |
|---|---|---|
| `film.mp4` | "The page interrupted the download." with **Retry**. Log: ARMED, FILTERED, MATCHED, OFFERED | `cancelled before the answer`, `cookie: true` |
| Tap **Retry** | The save sheet for `film.mp4` | A second request, `cookie: true`, the page's Referer |
| The same for `[Group] show - 01.mkv`, `app.apk`, `disc.iso`, `paper.pdf`, `bundle.zip`, `split.7z.001` | The same | The same |
| `article.html` | No notice, no sheet, nothing in the log | `cancelled before the answer` |
| Any file, then wait for the notice to go | No sheet and no download | No second request |
| `film.mp4` from `/?back=0` | The save sheet at once, with no Retry | `sent` or `cut` |
| `/?auto=1`, with no tap after the page opens | No notice, no sheet, nothing in the log | `cancelled before the answer` |

Then save one file for real. Tap **Save** on the sheet after a Retry. These names lead to a local address, so Maglev
asks first: choose **Allow this device**. When it finishes, compare the saved file with the size and SHA-256 the
server printed.

```sh
adb -s "$serial" pull "$saved" /tmp/film.mp4 && shasum -a 256 /tmp/film.mp4
adb -s "$serial" reverse --remove tcp:18879
```
