//! The options a link download is added with (headers, cookies, hash, audio conversion).

use super::*;

// ---- options ------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct HeaderOptions {
    /// Not an option: what the site asked for when these headers went out (`asked_password`).
    #[serde(skip)]
    pub asked_password: AskedPassword,
    #[serde(rename = "Cookie", alias = "cookie")]
    pub cookie: Option<String>,
    #[serde(rename = "Referer", alias = "referer")]
    pub referer: Option<String>,
    #[serde(rename = "User-Agent", alias = "user-agent", alias = "user_agent", alias = "userAgent")]
    pub user_agent: Option<String>,
    /// The page's `Origin` (scheme and host). Streams send it on every request.
    #[serde(rename = "Origin", alias = "origin")]
    pub origin: Option<String>,
    /// The page's `Origin`, handed over for a direct file only: it is never sent on the first request (a browser's
    /// own file request carries none), and is added once when the server refuses with 400, 401 or 403.
    #[serde(rename = "RetryOrigin", alias = "retryOrigin")]
    pub retry_origin: Option<String>,
    /// Cookies the app read from the WebView jar, each with its scope. Every request gets the ones that belong to it.
    #[serde(rename = "Cookies", alias = "cookies")]
    pub cookies: Vec<HostCookie>,
}

impl HeaderOptions {
    /// The browser's cookies that name a host and hold something.
    pub fn host_cookies(&self) -> Vec<HostCookie> {
        self.cookies.iter().filter(|c| !c.host.is_empty() && !c.cookie.is_empty()).cloned().collect()
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct ExpectedHash {
    pub alg: String,
    pub hex: String,
}

/// `options` of `nativeAddDownload` / `nativeProbeUrl` / `nativeRefreshDownloadUrl`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct DownloadOptions {
    pub duplicate_action: Option<String>,
    pub restore_from_backup: bool,
    pub skip_waiting_link_refresh: bool,
    pub duplicate_plan: Option<String>,
    pub duplicate_tree: Option<String>,
    pub duplicate_ticket: Option<String>,
    pub duplicate_mime: Option<String>,
    /// The size the app showed before the add. Taken as any JSON value: a bad one is ignored (`shown_before`) and never
    /// refuses the add.
    pub seen_size: Option<Value>,
    pub duplicate_staged: bool,
    pub name: Option<String>,
    pub folder: Option<String>,
    pub paused: bool,
    /// The add was Add to queue (always with `paused`). Kept as `queued` on the record until the download is started.
    pub queued: bool,
    pub segments: Option<u32>,
    pub headers: Option<HeaderOptions>,
    pub expected_hash: Option<ExpectedHash>,
    pub down_limit_bps: Option<u64>,
    /// Allow the typed host to resolve onto the local network (after `LAN_ADDRESS`).
    pub allow_lan: bool,
    /// Only the interactive quality sheet can offer another advertised rendition.
    pub list_stream_qualities: bool,
    /// The page the link was found on (in-app browser). Kept as `page_url` on the record.
    pub page_url: Option<String>,
    /// A mark the caller wants kept with the download and handed back in the list, so it can find its own add again after
    /// Android closed the app mid-add. Opaque to the engine; trimmed and cut to a short length.
    pub origin: Option<String>,
    /// Save an HLS or DASH stream: which variant and audio track.
    pub stream: Option<StreamSpec>,
    /// An explicit picker assertion on refresh, distinct from adding the download again.
    #[serde(alias = "confirmedStream")]
    pub confirmed_stream: Option<StreamSpec>,
    /// Save a video and an audio file from a video site and join them. Not with `stream`.
    pub parts: Option<PartsSpec>,
    /// How many stream chunks (segments, or ranges of a joined pair) are fetched at once, 1 to 12. Left out: 6.
    pub stream_chunks: Option<u32>,
    /// `nativeRefreshDownloadUrl` only: "Start over with this link" on a paused download. The old bytes are deleted
    /// and the download starts from 0 on the new link, whatever file it points at.
    pub restart: bool,
    /// `nativeRefreshDownloadUrl` only, set by Kotlin alone: the link was added again as a plain download
    /// (`giveWaitingLink`), which is you starting it. A download you had paused before the restart that lost its link
    /// (`resume_paused`) then runs instead of pausing again. The app's own page read and a pasted link leave it out.
    pub start: bool,
    /// Download a single file, or one HLS/DASH track, and keep it in `verifying` with `mux_needed` so Kotlin copies its audio track out. Not with `parts`.
    pub extract_audio: bool,
    /// Language of the selected site format, independent of the video title or display label.
    #[serde(alias = "audioLanguage")]
    pub audio_language: Option<String>,
    /// The link is a secret handed out by a debrid service. It lives in memory only: the saved record keeps the host
    /// only, never the path or query, and after a restart the download waits for a fresh link.
    pub secret_link: bool,
    /// The debrid job that started this download, and the file it is for.
    pub debrid_job_id: Option<String>,
    pub file_key: Option<String>,
    /// Relative torrent directory for staged copies and Open folder.
    pub debrid_subfolder: Option<String>,
    /// `"mp3"`: decode the downloaded sound and encode it as MP3 into `<name>` (a post-step like `extract_audio`, which it
    /// implies). `"opus"`: rewrap the downloaded Opus sound into an Ogg Opus file, without re-encoding (the same kind of
    /// post-step). `"m4a"`: keep the site's AAC sound and write the title, artist, album, track number and cover into
    /// the M4A as MP4 tags (a post-step too; the sound of a stream or a video is copied out first). None: keep the
    /// site's sound as it is. Not with `parts`.
    pub audio_format: Option<String>,
    /// The download was started from a video-site read (Download options, Add a link, the Quick card, a playlist queue).
    /// Kept as `from_read` on the record. Ignored by `refreshDownloadUrl`: the mark never changes after the add.
    pub from_read: bool,
    /// Started from a private tab. Kept on the record.
    pub private_tab: bool,
    /// `nativeRefreshDownloadUrl` only: ask the download's own link again with the browser's session in `headers`. The
    /// link argument is ignored.
    pub session: bool,
    /// With `session`: which open of the site's page asks. Another one than last time is you coming back to the page, and
    /// allows one more ask.
    pub session_open: Option<String>,
    /// With `session`: you tapped Try the download again. Asks once whether anything changed or not, and a no isn't counted.
    pub session_tap: bool,
    /// Only the post queue's generated photo extension may be corrected at the first probe.
    pub photo_suffix: bool,
    /// Kotlin gives back a link the phone's encrypted store kept (`KeptLinkStore`) to a download a restart left waiting
    /// for it, once the store opens again. `refreshDownloadUrl` then takes it only for that wait, and only for the
    /// saved scheme, host and path; anything else is refused and changes nothing.
    pub kept_link: bool,
    /// The download saves sound only (an audio file as it comes, or an extraction or conversion). Kept as `sound` on the
    /// record, so a later save of the same page's video isn't taken for a duplicate because of the file's extension.
    /// Absent means the add did not say, and the record stays unmarked.
    pub sound: Option<bool>,
    /// For MP3: 0 / none is Variable (about 190 kbps on music); 96, 128, 192, 256 or 320 is that constant bit rate.
    pub mp3_bitrate: Option<u32>,
    /// Written into the MP3, Opus or M4A file as its title and artist, when not empty.
    pub audio_title: Option<String>,
    pub audio_artist: Option<String>,
    /// A picture file in the app's own storage (the thumbnail as JPEG) to embed as the cover. Kotlin shrinks it to fit.
    pub audio_cover_path: Option<String>,
    /// A folder named for the playlist or album this file is part of. It goes inside the type folder when the download is
    /// sorted by type (`Videos/<name>`), else inside the download folder. Cleaned like a type folder's name; a name
    /// that cleans to nothing means no folder.
    pub subfolder: Option<String>,
    /// Written into the MP3, Opus or M4A file as its album and track number: the song's place on its album (the read's
    /// own), or its place in the playlist it was picked from.
    pub audio_album: Option<String>,
    pub audio_track: Option<u32>,
    /// How many songs that album or playlist holds. Kept only with `audio_track`.
    pub audio_track_total: Option<u32>,
    /// Set by `parse_options` for `audio_format: "m4a"` on a plain file that is already the sound (no stream, no
    /// `extract_audio`): a tag write that fails then keeps the downloaded file as it is. Never read from JSON.
    #[serde(skip)]
    pub audio_as_is: bool,
    /// Override sort-by-type for this download. Absent follows `NativeConfig.sort_by_type.enabled`.
    pub sort: Option<bool>,
    /// Optional category id or cleaned folder name captured from the add preview.
    pub category: Option<String>,
    /// Where the add came from, for the Stats screen. Saved with the record and shown in the download JSON as it is.
    pub stats: Option<StatsTag>,
    /// Which video this add is (a video-site read): its origin, quality, length and height.
    pub video: Option<crate::http_dl::existing::VideoMark>,
}

impl DownloadOptions {
    /// `seen_size` when it can be a file's size: a whole number above 0 that JavaScript can hold exactly. A stream or a
    /// joined pair has an estimate of its own.
    pub(super) fn shown_before(&self) -> Option<u64> {
        if self.stream.is_some() || self.parts.is_some() {
            return None;
        }
        self.seen_size.as_ref().and_then(Value::as_u64).filter(|n| (1..=1 << 53).contains(n))
    }
}

/// What the post-step makes of the sound. Saved with the record, so a restart converts the same way.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AudioConvert {
    pub format: String,
    /// MP3 only: 0 is Variable, otherwise a constant bit rate in kbps. Always 0 for Opus, which is not re-encoded.
    pub kbps: u32,
    pub title: String,
    pub artist: String,
    pub cover_path: String,
    /// Records saved by earlier builds have none.
    #[serde(default)]
    pub album: String,
    /// The track number, 0 for none.
    #[serde(default)]
    pub track: u32,
    /// How many songs the album or playlist holds, 0 for unknown (always 0 without a track).
    #[serde(default)]
    pub track_total: u32,
    /// M4A only: the downloaded file is the sound itself, not a stream or a video, so a tag write that fails keeps it
    /// as it is instead of failing the download.
    #[serde(default)]
    pub as_is: bool,
}
