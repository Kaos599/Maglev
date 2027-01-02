//! One download as the list stores and reports it.

use super::*;

// ---- records ------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DlErrInfo {
    pub code: String,
    pub message: String,
    pub http_status: Option<u16>,
}

/// A checkpointed move of a legacy inode into a private recovery directory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(super) struct LegacyRecovery {
    pub row_id: String,
    pub name: String,
    pub folder: String,
    pub directory: String,
    pub directory_identity: (u64, u64),
    pub original_identity: (u64, u64),
    pub copy_identity: (u64, u64),
}

/// What survives a restart. Credentials and request headers are runtime only (see `Live`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct DlRecord {
    pub id: String,
    pub transfer_instance: Option<String>,
    /// Only a paused backup addition can authorize a group release.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub backup_start_armed: bool,
    /// Identifies the newly inserted record even before its first durable save.
    #[serde(skip)]
    pub instance_candidate: Option<String>,
    /// The link without user name, password, or fragment.
    pub url: String,
    pub final_url: Option<String>,
    /// The effective request URI may include a signed query. Keep only its digest in private state.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) validator_target: Option<[u8; 32]>,
    /// The saved date is at least a minute older than the answer that named it, so it can't stand for two versions of one
    /// second. False for records of older versions, which start over as they did.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(super) date_strong: bool,
    /// Empty until the probe has run.
    pub name: String,
    pub requested_name: Option<String>,
    /// Keep both must reserve fresh paths again after an offline wait or restart, until its first writer.
    pub keep_pending: bool,
    /// The numbered copy still needs its own checkpoint on later writer admissions.
    pub keep_started: bool,
    /// Starting the same row over retires all checkpoints for its previous bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keep_generation: Option<u64>,
    /// Identity of the opened part file. Missing identities cannot authorize writes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part_identity: Option<(u64, u64)>,
    /// A sum of the finished file's last bytes, for when a card gives it another number.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) legacy_recovery: Option<LegacyRecovery>,
    /// Maglev made the part: this version by exclusive creation, or an older one by the proof in `publication::look`. Only
    /// that grants permission to delete it on reset.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub part_created: bool,
    /// An exclusively created copy of a legacy part, retained on reset.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub part_migrated: bool,
    /// When this version first read the row, in Unix seconds, for a row that a version up to 1.7 saved. It marks every row
    /// of its own with nothing here (`parse_store`). Gone once the row starts over under names of its own.
    pub from_older: Option<i64>,
    /// How many bytes that version had counted, when it had begun the transfer on a server that can't go on from the
    /// middle: it made the part and kept no record of it. `held` goes back to 0 before the part is opened again, and
    /// where the blank end of the part begins must still be known then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub older_held: Option<u64>,
    pub folder: String,
    pub state: State,
    pub paused_tag: Option<String>,
    pub size: Option<u64>,
    /// The size the app showed before the add, for the list to show until the server first answers this download. It is
    /// kept apart from `size` because nothing has checked it: no decision about the file, its bytes or the free space may
    /// read it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seen_size: Option<u64>,
    pub held: u64,
    pub validator: Option<String>,
    pub resumable: bool,
    pub added_at: i64,
    pub down_limit_bps: u64,
    /// Zero keeps the experimental automatic connection mode across restarts.
    pub segments: u32,
    /// The probe answered `Range: bytes=0-0` with 206 and the server says `Accept-Ranges: bytes`.
    pub parts_ok: bool,
    /// A segment was refused or the file drifted: this download stays on one connection for good.
    pub split_off: bool,
    /// Mobile data refused this download (the server answered a mobile part differently): Boost never tries it again.
    pub boost_off: bool,
    pub start_paused: bool,
    /// Added with Add to queue and not started since. Android keeps the Not started mark itself, a moment after the add,
    /// and can close Maglev before it is on disk. This is saved with the row, so the next start puts the mark back.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub queued: bool,
    pub status: Option<u16>,
    pub error: Option<DlErrInfo>,
    pub notice: Option<String>,
    /// The link needs something that is never saved: a user name and password, a cookie, or a signed query.
    /// The flag is saved, the secret is not. After a restart the download waits for a new link (`AUTH_REQUIRED` without a
    /// status), unless it already waited for its sign-in with a whole link.
    pub needs_login: bool,
    /// The link itself carried a user name and password. Only then is a 403 a sign-in problem (`AUTH_REQUIRED`);
    /// cookies from the in-app browser never set this. Not a secret.
    pub link_login: bool,
    /// The user allowed the typed host to be on the local network. Not a secret.
    pub allow_lan: bool,
    /// The addresses of that host when it was allowed; its lookups may only return these.
    pub lan_pinned: Vec<String>,
    /// The page a browser download was found on, so the app can load it again when the link expires. In memory it is
    /// whole; on disk a secret-looking query is cut off (`persisted`). Records from before this field load as None.
    #[serde(default)]
    pub page_url: Option<String>,
    /// Evidence that the page supplied at add is still whole. Older records cannot establish this.
    pub backup_page_whole: bool,
    /// Started from a video-site read, so the app may read `page_url` again for a fresh link on any site, not only a
    /// listed one. Downloads the browser found, plain links and records from before this field are false.
    #[serde(default)]
    pub from_read: bool,
    /// Only the post queue's generated photo extension may be corrected at the first probe.
    pub photo_suffix: bool,
    /// The caller's mark from the add (`origin` option). Records from before this field load as None.
    #[serde(default)]
    pub origin: Option<String>,
    /// Saves sound only. `None` for records from before this field and for adds that did not say: the app then tells
    /// sound by the extension. `Some(false)` would claim the record is not sound, which an old record can't know.
    #[serde(default)]
    pub sound: Option<bool>,
    /// The Stats tag the app gave with the add. Records from before this field load as None.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stats: Option<StatsTag>,
    /// Set for an HLS or DASH download: ids and counts, nothing secret.
    pub stream: Option<StreamRec>,
    /// Old HLS order numbers do not bind the bytes to a rendition. Compare the
    /// recovered parts with the playlist at every start, also after a restart,
    /// until a checkpoint of this transfer names the parts and the link.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub verify_stream_prefix: bool,
    /// The writer saw clear media beyond the init map on every track.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub clear_stream_media: bool,
    /// Private proof of the old checkpoint accepted before a playlist URL changed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) relinked_checkpoint: Option<[u8; 32]>,
    /// Older sidecars have no part identities. Only a full prefix verification
    /// can establish which files belong to that transfer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) verified_stream_parts: Vec<(String, (u64, u64))>,
    /// All bytes of a stream with separate video and audio parts (or a single file waiting for audio extraction or an
    /// MP4 rewrap) are in.
    pub mux_needed: bool,
    /// Kept with the downloaded tracks so a process restart or a failed join needs no new playlist.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mux_language: Option<String>,
    /// An HLS stream of one MPEG-TS track: once its bytes are in, Kotlin rewraps `<name>.part` into the MP4 `<name>`
    /// (no re-encoding). When that can't be done the bytes are kept and the download finishes as a `.ts` file instead
    /// (`finish_mux`). Set once, when the first probe picks the name; records from before this field load as false
    /// and keep finishing as `.ts`. Never set for an audio save.
    #[serde(default)]
    pub remux_to_mp4: bool,
    /// A fragmented MP4 stays MP4 when the device cannot flatten it.
    #[serde(default)]
    pub fragmented_input: bool,
    /// The original container name a failed rewrap finishes under. Saved before `<name>.part` is renamed to it, so a restart in
    /// between finds the renamed file (`keep_as_ts`). None until a rewrap fails.
    #[serde(default)]
    pub ts_fallback: Option<String>,
    /// Proves which file was published if a late collision changed the fallback name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ts_fallback_identity: Option<(u64, u64)>,
    /// Download a single video file, then extract its audio track into `<name>` during `Verifying`.
    pub extract_audio: bool,
    /// An audio-only stream that needs the extraction step to save its language. Distinguishes it from an explicit audio request.
    #[serde(default)]
    pub auto_extract_audio: bool,
    /// Set when the extracted sound is converted (MP3). `None` keeps the site's sound as it is.
    pub audio_convert: Option<AudioConvert>,
    /// How far the conversion has come, in thousandths. Not saved: a restart starts the conversion over. `None` = unknown.
    #[serde(skip)]
    pub mux_progress: Option<u16>,
    /// "Resume anyway": the exemptable rule tags do not pause this download.
    /// Cleared when it finishes or the user pauses it. Saved, so it survives a restart.
    pub allowed_anyway: bool,
    /// Active time, finish time, bytes by network. Records from before 0.26 load with zeros.
    pub timing: Timing,
    /// The link came from a debrid service and is a secret: saved without its query, never logged.
    pub secret_link: bool,
    /// The debrid job that owns this download, and the file of the torrent it holds.
    pub debrid_job_id: Option<String>,
    /// Retained for recovering a child whose job had not yet saved its admission receipt.
    pub debrid_owner_instance: Option<String>,
    /// After pruning, keep only the destination identity. Never use it to request links.
    pub debrid_batch_id: Option<String>,
    pub file_key: Option<String>,
    /// Relative torrent directory for staged copies and Open folder.
    pub debrid_subfolder: Option<String>,
    /// The user had paused this download (by hand, or with Stop Maglev) when the app stopped, and the restart lost its
    /// link. It waits for a fresh link like any other, then goes back to paused instead of starting by itself. Saved,
    /// so a second restart before the link comes keeps it; cleared when the download leaves the wait any other way.
    pub resume_paused: bool,
    /// Unsorted root folder captured when sort-by-type is waiting on first probe (or sorted).
    pub base_folder: Option<String>,
    /// True while type-folder classification is deferred until the first server probe.
    pub sort_pending: bool,
    /// Opaque Android preference key captured before a guarded staged add. Never a provider URI.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delivery_tree: Option<String>,
    /// Chosen type folder name, or None when unsorted.
    pub sorted_into: Option<String>,
    /// True when creating/writing the type folder failed (non-ENOSPC) and we fell back to root.
    pub sort_fallback: bool,
    /// The playlist folder kept while the type folder waits for the first probe; it goes inside the type folder. Once the
    /// folder is fixed it is part of `folder` and `sorted_into`, and this is no longer read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subfolder: Option<String>,
    /// Explicit category hint captured at Add while type-folder resolution waits for first probe.
    #[serde(default)]
    pub sort_category: Option<String>,
    /// Type folder names as they were at Add, used when the type is known later. Absent in older
    /// records, which then read the current names.
    #[serde(default)]
    pub sort_folders: Option<crate::config::SortByTypeFolders>,
    /// The video this download is, when it came from a site read: used to recognise Maglev's own earlier files of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<crate::http_dl::existing::VideoMark>,
    /// A file already in the folder waits for the user's answer; the download stays paused until it comes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub existing: Option<crate::http_dl::existing::Existing>,
    /// This download continues Maglev's own part files of the same video: before a stream track goes on, its last
    /// whole segment is fetched again and compared. Cleared once checked.
    #[serde(default)]
    pub adopted: bool,
    /// The file was already in the folder before this add: a finished file kept as it is, or an earlier part this
    /// download carried on from. Removing the download "with its files" from a list's Undo must leave such a file
    /// alone, since the add didn't make it on its own.
    #[serde(default)]
    pub kept_existing: bool,
    /// The link answered a resume with a web page (or anything but the file) while bytes were held, so the download
    /// waits for a new link as an expired link, not as a sign in. Not saved: on a restart the saved `LINK_EXPIRED`
    /// error keeps it. Cleared when the download starts again.
    #[serde(skip)]
    pub page_on_resume: bool,
    /// The resume that sent the download to wait for a new link got what looks like the whole file (file bytes as a
    /// 200) with nothing to prove it is the same file. The same link would answer the same way every time, so
    /// pasting it again starts over from 0 instead of waiting again. Saved, since the same paste after a restart
    /// would loop too; cleared when the download starts again.
    #[serde(default)]
    pub unproven_whole: bool,
    /// What the site sent when it stopped the download for you; cleared when it leaves the wait.
    #[serde(default)]
    pub wait_for: Option<session::WaitFor>,
    /// The site asks for a name and password itself (HTTP Basic or Digest), which no session of the browser answers. Saved,
    /// or a restart would offer one again; cleared when it leaves the wait. A list from before this was noted says false:
    /// the first try then finds it out.
    #[serde(default)]
    pub asks_password: bool,
    /// The site's noes to a session of the browser, and how much was saved at the last one (more since starts the count
    /// again).
    #[serde(default)]
    pub session_tries: u8,
    #[serde(default)]
    pub session_held: u64,
    /// Started from a private tab: never asked with the normal session.
    #[serde(default)]
    pub private_tab: bool,
    /// The list saved the link without its query, so after a restart it is no longer the whole link. A list from before
    /// this was noted can't say so, nor whether the download came from a private tab, so its links count as cut until
    /// they are whole again: the browser's session never goes with them.
    #[serde(default = "cut_unless_noted")]
    pub link_cut: bool,
    /// You gave this link while the site asked for a sign-in, and only the file can tell whether it is the download's own
    /// (`given_link`). It comes off once an ETag, a date or the bytes on disk have shown that it is (`bytes_prove`). When it
    /// turns out to be another one, the download waits on with its bytes: Start over would drop them for that other file.
    #[serde(default)]
    pub link_unproven: bool,
    /// The link's only secret is its query (a TorBox direct link with `?token=`, a signed CDN link): no user name and
    /// password, no cookie, not a debrid job's link, not a video-site read, not a stream. The list still saves it
    /// without the query; Kotlin keeps the whole link in the phone's encrypted store and hands it back before the next
    /// start (`nativeSetKeptLinks`), so the restart doesn't lose it. Saved; not a secret.
    #[serde(default)]
    pub keep_link: bool,
}

fn cut_unless_noted() -> bool {
    true
}

impl Default for DlRecord {
    fn default() -> Self {
        DlRecord {
            id: String::new(),
            transfer_instance: None,
            backup_start_armed: false,
            instance_candidate: None,
            url: String::new(),
            final_url: None,
            validator_target: None,
            date_strong: false,
            name: String::new(),
            requested_name: None,
            keep_pending: false,
            keep_started: false,
            keep_generation: None,
            part_identity: None,
            tail: None,
            legacy_recovery: None,
            part_created: false,
            part_migrated: false,
            from_older: None,
            older_held: None,
            folder: String::new(),
            state: State::Resolving,
            paused_tag: None,
            size: None,
            seen_size: None,
            held: 0,
            validator: None,
            resumable: false,
            added_at: 0,
            down_limit_bps: 0,
            segments: 1,
            parts_ok: false,
            split_off: false,
            boost_off: false,
            start_paused: false,
            queued: false,
            status: None,
            error: None,
            notice: None,
            needs_login: false,
            link_login: false,
            allow_lan: false,
            lan_pinned: Vec::new(),
            page_url: None,
            backup_page_whole: false,
            from_read: false,
            photo_suffix: false,
            origin: None,
            sound: None,
            stats: None,
            stream: None,
            verify_stream_prefix: false,
            clear_stream_media: false,
            relinked_checkpoint: None,
            verified_stream_parts: Vec::new(),
            mux_needed: false,
            mux_language: None,
            remux_to_mp4: false,
            fragmented_input: false,
            ts_fallback: None,
            ts_fallback_identity: None,
            extract_audio: false,
            auto_extract_audio: false,
            audio_convert: None,
            mux_progress: None,
            allowed_anyway: false,
            // Not `Timing::new()`: a record read from an old file must stay untracked (no made-up finish time).
            timing: Timing::default(),
            secret_link: false,
            debrid_job_id: None,
            debrid_owner_instance: None,
            debrid_batch_id: None,
            file_key: None,
            debrid_subfolder: None,
            resume_paused: false,
            base_folder: None,
            sort_pending: false,
            delivery_tree: None,
            sorted_into: None,
            sort_fallback: false,
            subfolder: None,
            sort_category: None,
            sort_folders: None,
            video: None,
            existing: None,
            adopted: false,
            kept_existing: false,
            page_on_resume: false,
            unproven_whole: false,
            wait_for: None,
            asks_password: false,
            session_tries: 0,
            session_held: 0,
            private_tab: false,
            link_cut: false,
            link_unproven: false,
            keep_link: false,
        }
    }
}
