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

## Find media other than a plain video element

These pages cover what a page says or loads without a video element Maglev can
read. Run them on one current WebView and one without isolated script injection.
The server below answers byte ranges and sends the types the pages need.
Python's own file server does neither. The files are over 1 MB so that Hide
small files keeps them. Stop the other server first, keep the port mapping,
and restore the mapping if you removed it.

```sh
ffmpeg -v error -f lavfi -i sine=frequency=330:duration=100 -b:a 128k "$work/web/song.mp3"
ffmpeg -v error -f lavfi -i sine=frequency=550:duration=900 -b:a 128k "$work/web/long.mp3"
ffmpeg -v error -f lavfi -i testsrc2=size=1280x720:rate=30:duration=6 -c:v libx264 -qp 18 -movflags +faststart "$work/web/clip.mp4"
ffmpeg -v error -i "$work/source.mp4" -c copy -f dash -single_file 1 "$work/web/list.mpd"
cat > "$work/serve.py" <<'PY'
import http.server, os, re, sys
WEB = sys.argv[1]
# Addresses with no ending, so only the type or the content can say what they are.
FILES = {'/song': ('song.mp3', 'audio/mpeg'), '/long': ('long.mp3', 'audio/mpeg'),
         '/clip': ('clip.mp4', 'video/mp4'), '/list': ('list.mpd', 'application/dash+xml'),
         '/named': ('index.m3u8', 'application/vnd.apple.mpegurl')}
FEED = b'<?xml version="1.0"?><rss version="2.0"><channel><title>News</title></channel></rss>'
TYPES = {'.html': 'text/html', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4'}
class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def do_HEAD(self): self.do_GET()
    def do_GET(self):
        path = self.path.split('?')[0]
        if path.startswith('/feed'):
            body, kind = FEED, 'application/xml'
        else:
            name, kind = FILES.get(path, (path.lstrip('/'), TYPES.get(os.path.splitext(path)[1], 'application/octet-stream')))
            try: body = open(os.path.join(WEB, name), 'rb').read()
            except OSError: return self.send_error(404)
        asked = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
        start, end = (int(asked[1]), min(int(asked[2] or len(body)), len(body) - 1)) if asked else (0, len(body) - 1)
        self.send_response(206 if asked else 200)
        self.send_header('Content-Type', kind)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1))
        if asked: self.send_header('Content-Range', f'bytes {start}-{end}/{len(body)}')
        self.end_headers()
        if self.command == 'GET': self.wfile.write(body[start:end + 1])
http.server.ThreadingHTTPServer(('127.0.0.1', 18873), Handler).serve_forever()
PY
page() { printf '<!doctype html><meta name="viewport" content="width=device-width"><title>%s</title>\n' "$1"; cat; }
page Song > "$work/web/song.html" <<'HTML'
<button onclick="window.player = new Audio('/song'); player.play()">Play</button>
<button onclick="window.player = new Audio('/long'); player.play()">Play long</button>
<button onclick="player.src = '/song'; player.play()">Next</button>
HTML
page Component > "$work/web/component.html" <<'HTML'
<div id="host"></div>
<script>host.attachShadow({ mode: 'closed' }).innerHTML = '<video muted controls width="300" src="/clip"></video>'</script>
HTML
python3 - > "$work/web/script.html" <<'PY'
print('<!doctype html><meta name="viewport" content="width=device-width"><title>Script</title>')
print('<script type="application/json">{"words":"' + 'word ' * 20000
      + r'","video":"http:\u002F\u002F127.0.0.1:18873\/index.m3u8?a=1\u0026b=2"}</script>')
PY
page Settings > "$work/web/settings.html" <<'HTML'
<video controls width="300" data-setup='{"sources":[{"src":"/named","type":"application/x-mpegURL"}]}'></video>
<a href="/other"><div data-video-url="/preview.mp4">Another page</div></a>
HTML
page Embeds > "$work/web/embeds.html" <<'HTML'
<iframe width="300" height="170" title="First" src="https://www.dailymotion.com/embed/video/x8j3n0a"></iframe>
<div title="Second" data-src="https://www.youtube.com/embed/aqz-KE-bpKQ">Tap to load</div>
HTML
page Dash > "$work/web/dash.html" <<'HTML'
<video muted width="300"></video><button onclick="play()">Play</button>
<script>
async function play() {
  if (new URLSearchParams(location.search).has('feeds')) for (let i = 0; i < 20; i++) await fetch('/feed' + i);
  else await fetch('/list');
  const video = document.querySelector('video');
  video.src = URL.createObjectURL(new MediaSource());
  video.play().catch(() => {});
}
</script>
HTML
python3 "$work/serve.py" "$work/web"
```

Scan again after each page. Expect these rows in Files and no others.

| Page and action | Row |
| --- | --- |
| `song.html`, tap Play and wait two seconds | One audio row, “song”. Save it and compare it with `song.mp3` using `cmp` |
| `song.html` reloaded, tap Play long | No row while it streams, which is a known limit. Tap Next: rows for “long” and “song” appear |
| `component.html` | One video row, “clip”. Save it and compare it with `clip.mp4` |
| `script.html`, before play | One HLS row. Its address ends in `?a=1&b=2` |
| `settings.html`, before play | One HLS row that opens the quality sheet and saves. No “preview.mp4” |
| `embeds.html`, before a tap | Two rows, “First” and “Second”. “First” opens Add a link with the video's page filled in |
| `embeds.html` after Add list address with an HTTPS list that holds `||dailymotion.com^` | “Second” only. Turn blocking off for this site and reload: both rows are back |
| `song.html` in a private tab, tap Play | The same audio row, and nothing in History |

If `song.html` lists nothing, this WebView does not show Maglev the Range
header of a media request. Record its version: no row is the safe result, but
the audio is not found there.

The DASH check reads only HTTPS addresses on an ordinary host name, so
`dash.html` cannot pass on 127.0.0.1. Run `serve.py` behind HTTPS on a
test host you control, so the types above still apply, and open the page there. With `dash.html` tap Play and
expect one DASH row, on a WebView from Chrome 159 too, where the page is told
the type is plain XML. A private tab makes no such check, so there it may stay
empty. With `dash.html?feeds` tap Play and expect no row, and exactly
two requests that carry `Range: bytes=0-4095`, on a WebView that reports
response types to the page. No such request means no feed was read.
