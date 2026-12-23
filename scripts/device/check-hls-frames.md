# Check a saved playlist from an idle player

Use a disposable Android emulator with the Maglev PR build. Record the build
revision, Android version and WebView version. Older WebViews without isolated
script injection exercise the legacy path. Keep private browsing off for this test.

## Make a short source and a segmented copy

Run from the repository root with ffmpeg, ffprobe and Python 3 available.
Only the test pages and playlist files belong in the served directory.

```sh
work=$(mktemp -d)
mkdir "$work/web"
ffmpeg -v error -f lavfi -i testsrc2=size=640x360:rate=24:duration=6 \
  -f lavfi -i sine=frequency=440:sample_rate=44100:duration=6 \
  -c:v libx264 -g 48 -keyint_min 48 -sc_threshold 0 -bf 0 -c:a aac "$work/source.mp4"
ffmpeg -v error -i "$work/source.mp4" -c copy -hls_time 2 -hls_playlist_type vod "$work/web/index.m3u8"
cat > "$work/web/index.html" <<'HTML'
<!doctype html><meta name="viewport" content="width=device-width">
<title>Library</title>
<iframe width="300" height="200" src="player.html"></iframe>
<button onclick="document.querySelector('iframe').remove()">Remove player</button>
HTML
cat > "$work/web/player.html" <<'HTML'
<!doctype html><title>Video Player</title>
<video muted controls preload="none" title="Episode 2">
  <source src="index.m3u8" type="application/vnd.apple.mpegurl">
</video>
HTML
```

## Exercise the PR build

Choose the disposable emulator serial from `adb devices`. Check that port 18873
is free on both ends. Keep this shell open for the final comparison.

```sh
adb -s "$serial" reverse tcp:18873 tcp:18873
python3 -m http.server 18873 --bind 127.0.0.1 --directory "$work/web"
```

1. Type `http://127.0.0.1:18873/` in the PR browser. Leave playback idle.
   On a legacy WebView open Files and scan again. Expect one playlist and no
   playlist or segment requests in the terminal before selecting it.
2. Close Files and remove the player. The unconfirmed row should disappear.
   Reload the page and select the playlist. Check the suggested name for
   “Episode 2” and save the file. Record the actual path from Transfers.
3. Stop the server with Ctrl+C. Set `saved` to the path on the emulator.
   Pull the resulting MP4 and verify the decoded frames and copied AAC.

```sh
adb -s "$serial" reverse --remove tcp:18873
adb -s "$serial" pull "$saved" "$work/saved.mp4"
python3 scripts/device/check-hls-frames.py "$work/source.mp4" "$work/web/index.m3u8" "$work/saved.mp4"
```

This source should generate 144 frames over six seconds. The verifier uses the actual
source frame count for comparison. It also checks the last frame,
one sample per picture, the track duration and the exact AAC payload.

## Repeat with a late title in a cross-origin frame

Use the same media with these two extra pages. Serve them from the same
directory and restore the port mapping above. Open
`http://127.0.0.1:18873/late.html` with page-based naming enabled. The
player uses `localhost` so its origin differs from the outer page.

```sh
cat > "$work/web/late.html" <<'HTML'
<!doctype html><meta name="viewport" content="width=device-width">
<title>Archive</title>
<iframe width="300" height="220" src="http://localhost:18873/child.html"></iframe>
<button onclick="document.querySelector('iframe').contentWindow.postMessage('title','http://localhost:18873')">Update title</button>
HTML
cat > "$work/web/child.html" <<'HTML'
<!doctype html><title>Video Player</title>
<video muted controls preload="none" title="Video Player">
  <source src="index.m3u8" type="application/vnd.apple.mpegurl">
</video>
<p>Video Player</p>
<script>
onmessage = event => {
  if (event.origin !== 'http://127.0.0.1:18873' || event.data !== 'title') return;
  document.querySelector('video').title = 'Orchard at Sunrise';
  document.querySelector('p').textContent = document.querySelector('video').title;
};
</script>
HTML
```

1. Open Files and wait for one result. Close Files, tap Update title and
   wait a second after the player caption changes. Keep playback idle.
2. Reopen Files. Expect one row named “Orchard at Sunrise”. Open it and
   check that the suggested name uses the same title. Save without editing.
3. Check the filename in Transfers. Pull this new file to a separate path
   and repeat the frame and audio check above. A correct filename alone
   cannot establish that the saved video decodes.
