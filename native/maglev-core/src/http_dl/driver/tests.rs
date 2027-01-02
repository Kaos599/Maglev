use super::*;

mod adoption;

fn info(size: Option<u64>, validator: Option<&str>) -> ProbeInfo {
    ProbeInfo { size, validator: validator.map(str::to_string), resumable: true, probe_was_206: true }
}

#[test]
fn display_url_drops_credentials_query_and_fragment() {
    assert_eq!(
        display_url("https://user:secret@files.example.com:8443/a/b%20c.zip?token=abc#frag"),
        "https://files.example.com:8443/a/b%20c.zip"
    );
    assert_eq!(display_url("not a url"), "");
}

#[test]
fn credentials_are_split_from_the_stored_link() {
    let (u, auth) = parse_http_url("https://me:p%40ss@x.test/f.bin#top").unwrap();
    assert_eq!(u.as_str(), "https://x.test/f.bin");
    assert_eq!(auth, Some(("me".to_string(), "p@ss".to_string())));
    let (u, auth) = parse_http_url("http://x.test/f.bin?a=1").unwrap();
    assert_eq!(u.as_str(), "http://x.test/f.bin?a=1");
    assert_eq!(auth, None);
}

#[test]
fn other_schemes_are_rejected_as_invalid_source() {
    for bad in ["ftp://x.test/a", "magnet:?xt=urn:btih:abc", "file:///etc/passwd", "javascript:alert(1)", "nope", ""] {
        let e = parse_http_url(bad).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidSource, "{bad}");
    }
}

#[test]
fn governance_tags_map_to_pause_reasons() {
    assert_eq!(reason_for_tag("wifi_only"), PauseReason::Network);
    assert_eq!(reason_for_tag("vpn_required"), PauseReason::Network);
    assert_eq!(reason_for_tag("battery"), PauseReason::Battery);
    assert_eq!(reason_for_tag("charging_only"), PauseReason::Battery);
    assert_eq!(reason_for_tag("schedule"), PauseReason::Schedule);
    assert_eq!(reason_for_tag("storage_full"), PauseReason::Storage);
    assert_eq!(reason_for_tag("offline"), PauseReason::Offline);
}

fn tags(t: &[&str]) -> Vec<String> {
    t.iter().map(|s| s.to_string()).collect()
}

#[test]
fn offline_pauses_working_and_waiting_downloads_with_its_own_reason() {
    let b = tags(&["offline"]);
    for st in [State::Downloading, State::Queued, State::Resolving] {
        assert_eq!(
            gov_event(st, &b),
            Some((Event::GovBlock(PauseReason::Offline), "offline".to_string())),
            "{st:?}"
        );
    }
    assert_eq!(gov_event(State::Finished, &b), None);
    assert_eq!(gov_event(State::Paused(PauseReason::User), &b), None);
    assert_eq!(gov_event(State::Downloading, &tags(&[])), None);
}

#[test]
fn every_tag_now_pauses_a_queued_or_probing_download() {
    let b = tags(&["wifi_only"]);
    for st in [State::Downloading, State::Queued, State::Resolving] {
        assert_eq!(
            gov_event(st, &b),
            Some((Event::GovBlock(PauseReason::Network), "wifi_only".to_string())),
            "{st:?}"
        );
    }
}

#[test]
fn the_most_actionable_tag_wins() {
    let top = |t: &[&str]| gov_event(State::Queued, &tags(t)).map(|(_, tag)| tag);
    assert_eq!(top(&["offline", "wifi_only"]).as_deref(), Some("wifi_only"));
    assert_eq!(top(&["wifi_only", "offline"]).as_deref(), Some("wifi_only"));
    assert_eq!(top(&["schedule", "battery"]).as_deref(), Some("battery"));
    assert_eq!(top(&["offline", "schedule"]).as_deref(), Some("schedule"));
    assert_eq!(top(&["battery", "wifi_only"]).as_deref(), Some("wifi_only"));
    assert_eq!(top(&["wifi_only", "storage_full"]).as_deref(), Some("storage_full"));
    assert_eq!(top(&["storage_full", "storage_unavailable", "offline"]).as_deref(), Some("storage_unavailable"));
    assert_eq!(top(&[]), None);
}

#[test]
fn a_storage_pause_keeps_its_real_tag() {
    assert_eq!(storage_pause_tag(Some("storage_unavailable"), None), "storage_unavailable");
    assert_eq!(storage_pause_tag(Some("storage_full"), Some("storage_unavailable")), "storage_full");
    assert_eq!(storage_pause_tag(None, Some("storage_unavailable")), "storage_unavailable");
    assert_eq!(storage_pause_tag(None, None), "storage_full");
    assert_eq!(storage_pause_tag(Some("wifi_only"), Some("offline")), "storage_full");
}

#[test]
fn wifi_and_vpn_tags_block_the_network_but_offline_does_not() {
    assert!(blocks_network(&tags(&["wifi_only"])));
    assert!(blocks_network(&tags(&["offline", "vpn_required"])));
    assert!(!blocks_network(&tags(&["offline"])));
    assert!(!blocks_network(&tags(&["battery", "schedule", "storage_full"])));
    assert!(!blocks_network(&tags(&[])));
}

#[test]
fn the_redirect_refusal_is_found_in_an_error_chain() {
    let inner = io::Error::new(io::ErrorKind::Other, LOCAL_REDIRECT_MSG);
    assert!(chain_contains(&inner, LOCAL_REDIRECT_MSG));
    let other = io::Error::new(io::ErrorKind::Other, "timed out");
    assert!(!chain_contains(&other, LOCAL_REDIRECT_MSG));
}

#[cfg(unix)]
#[test]
fn free_space_reads_the_nearest_existing_folder() {
    let d = std::env::temp_dir();
    assert!(free_space(&d).is_some());
    assert!(free_space(&d.join("maglev-not-created-yet").join("sub")).is_some());
}

#[test]
fn state_names_match_the_snapshot_contract() {
    assert_eq!(state_name(State::Resolving), "resolving");
    assert_eq!(state_name(State::Paused(PauseReason::User)), "paused");
    assert_eq!(state_name(State::NeedsLink), "needs_link");
    assert_eq!(state_name(State::Error(DlError::Network)), "error");
    assert_eq!(state_name(State::Finished), "finished");
}

#[test]
fn a_new_link_must_match_size_and_validator() {
    assert!(link_matches(Some(100), Some("\"a\""), &info(Some(100), Some("\"a\""))));
    assert!(!link_matches(Some(100), Some("\"a\""), &info(Some(101), Some("\"a\""))));
    assert!(!link_matches(Some(100), Some("\"a\""), &info(Some(100), Some("\"b\""))));
    // The stored validator cannot be proven by the new link.
    assert!(!link_matches(Some(100), Some("\"a\""), &info(Some(100), None)));
    // Nothing stored to compare.
    assert!(link_matches(None, None, &info(Some(100), Some("\"a\""))));
    assert!(!link_matches(Some(100), None, &info(None, None)));
}

#[test]
fn options_accept_the_contract_shape() {
    let o = parse_options(
        r#"{"name":"a.zip","folder":"/x","paused":true,"segments":4,
                "headers":{"Cookie":"a=b","Referer":"https://r.test","User-Agent":"UA"},"down_limit_bps":1000}"#,
    )
    .unwrap();
    assert_eq!(o.name.as_deref(), Some("a.zip"));
    assert!(o.paused);
    assert_eq!(o.segments, Some(4));
    let h = o.headers.unwrap();
    assert_eq!(h.cookie.as_deref(), Some("a=b"));
    assert_eq!(h.user_agent.as_deref(), Some("UA"));
    assert_eq!(o.down_limit_bps, Some(1000));
    assert!(parse_options("").unwrap().name.is_none());
    assert!(parse_options("null").is_ok());
}

#[test]
fn options_accept_video_site_parts() {
    let o = parse_options(
        r#"{"parts":{"video":{"url":"https://v.test/v","size":1000,"headers":{"User-Agent":"UA"}},"audio":{"url":"https://a.test/a"}},
                "headers":{"User-Agent":"UA"}}"#,
    )
    .unwrap();
    let p = o.parts.unwrap();
    assert_eq!(p.video.size, Some(1000));
    assert_eq!(p.audio.url, "https://a.test/a");
    assert!(parse_options("{}").unwrap().parts.is_none());
    assert_eq!(parse_options(r#"{"parts":{"video":{"url":"https://v.test/v"}}}"#).unwrap_err().code, ErrorCode::InvalidArgument);
}

#[test]
fn options_reject_bad_segments_and_unsupported_hash() {
    assert_eq!(parse_options("{}").unwrap().segments, None);
    assert_eq!(parse_options(r#"{"segments":0}"#).unwrap().segments, Some(0));
    assert_eq!(parse_options(r#"{"segments":-1}"#).unwrap_err().code, ErrorCode::InvalidArgument);
    assert_eq!(parse_options(r#"{"segments":257}"#).unwrap_err().code, ErrorCode::InvalidArgument);
    assert_eq!(parse_options(r#"{"segments":256}"#).unwrap().segments, Some(256));
    assert_eq!(parse_options(r#"{"segments":17}"#).unwrap().segments, Some(17));
    // The stream chunk count is pulled into 1 to 12, never refused.
    assert_eq!(parse_options("{}").unwrap().stream_chunks, None);
    assert_eq!(parse_options(r#"{"stream_chunks":9}"#).unwrap().stream_chunks, Some(9));
    assert_eq!(parse_options(r#"{"stream_chunks":0}"#).unwrap().stream_chunks, Some(1));
    assert_eq!(parse_options(r#"{"stream_chunks":40}"#).unwrap().stream_chunks, Some(12));
    assert_eq!(
        parse_options(r#"{"expected_hash":{"alg":"sha256","hex":"ab"}}"#).unwrap_err().code,
        ErrorCode::Unsupported
    );
    assert_eq!(parse_options("{bad").unwrap_err().code, ErrorCode::InvalidArgument);
}

#[test]
fn io_errors_map_to_events() {
    assert_eq!(io_event(&io::Error::from_raw_os_error(28), 3), Event::Enospc);
    assert_eq!(io_event(&io::Error::from_raw_os_error(13), 3), Event::Eacces);
    assert_eq!(io_event(&io::Error::new(io::ErrorKind::PermissionDenied, "x"), 3), Event::Eacces);
    assert_eq!(io_event(&io::Error::new(io::ErrorKind::Other, "x"), 3), Event::Transient { attempts: 3 });
    // Read-only storage and a full quota.
    assert_eq!(io_event(&io::Error::from_raw_os_error(30), 0), Event::Eacces);
    assert_eq!(io_event(&io::Error::from_raw_os_error(122), 0), Event::Enospc);
}

#[test]
fn storage_faults_do_not_become_network_errors() {
    // ENOENT, EIO, ENXIO, ENODEV, ENOTDIR, ESTALE: the folder or the card is gone.
    for code in [2, 5, 6, 19, 20, 116] {
        assert_eq!(io_event(&io::Error::from_raw_os_error(code), 4), Event::StorageGone, "{code}");
    }
    assert_eq!(io_event(&io::Error::new(io::ErrorKind::NotFound, "x"), 4), Event::StorageGone);
    // EFBIG: FAT32 4 GB limit.
    assert_eq!(io_event(&io::Error::from_raw_os_error(27), 4), Event::FileTooLarge);
}

#[test]
fn new_error_copy_is_plain_english() {
    assert_eq!(
        error_message(DlError::StorageUnavailable, None),
        "Maglev couldn't save to this folder. Try again. If it's on an SD card, check that the card is in."
    );
    assert_eq!(
        error_message(DlError::FileTooLarge, None),
        "This file is bigger than the card's format allows (4 GB). Use phone storage."
    );
    assert_eq!(
        error_message(DlError::LocalRedirect, None),
        "A redirect tried to send Maglev to a device on your network, so it stopped."
    );
    assert_eq!(error_message(DlError::LanAddress, None), "This address points to a device on your network.");
}

#[test]
fn finishing_renames_to_a_free_name_and_drops_the_sidecar() {
    let d = std::env::temp_dir().join(format!("maglev-dl-finish-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    std::fs::write(d.join("a.bin.part"), b"12345").unwrap();
    std::fs::write(d.join("a.bin.maglev-dl.json"), b"{}").unwrap();
    std::fs::write(d.join("a.bin"), b"other").unwrap();
    let mut rec = DlRecord {
        name: "a.bin".into(),
        folder: d.to_string_lossy().into_owned(),
        size: Some(5),
        ..DlRecord::default()
    };
    finish_files(&mut rec).unwrap();
    assert_eq!(rec.name, "a (1).bin");
    assert_eq!(std::fs::read(d.join("a (1).bin")).unwrap(), b"12345");
    assert_eq!(std::fs::read(d.join("a.bin")).unwrap(), b"other");
    assert!(!d.join("a.bin.part").exists());
    assert!(!d.join("a.bin.maglev-dl.json").exists());
    let _ = std::fs::remove_dir_all(&d);
}

fn finish_dir(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn finish_with(d: &Path, name: &str, bytes: &[u8]) -> String {
    std::fs::write(part_path(d, name), bytes).unwrap();
    let mut rec = DlRecord { name: name.into(), folder: d.to_string_lossy().into_owned(), size: Some(bytes.len() as u64), ..DlRecord::default() };
    finish_files(&mut rec).unwrap();
    rec.name
}

#[test]
fn finishing_gives_a_bare_name_the_extension_of_its_bytes() {
    let d = finish_dir("finish-sniff");
    let mut ts = vec![0u8; 400];
    for i in [0, 188, 376] {
        ts[i] = 0x47;
    }
    let mut mp4 = vec![0, 0, 0, 0x18];
    mp4.extend_from_slice(b"ftypisom");
    let mut m4a = vec![0, 0, 0, 0x18];
    m4a.extend_from_slice(b"ftypM4A ");
    let mut webm = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F];
    webm.extend_from_slice(b"webm");
    let cases: Vec<(&str, Vec<u8>, &str)> = vec![
        ("video", mp4, "video.mp4"),
        ("песня", m4a, "песня.m4a"),
        ("動画", ts, "動画.ts"),
        ("a", b"ID3\x04\0\0\0".to_vec(), "a.mp3"),
        ("b", vec![0xFF, 0xF1, 0x50, 0x80], "b.aac"),
        ("c", webm, "c.webm"),
        ("d", b"OggS\0\x02".to_vec(), "d.ogg"),
        ("e", b"fLaC\0".to_vec(), "e.flac"),
        ("f", vec![0xFF, 0xD8, 0xFF, 0xE0], "f.jpg"),
        ("g", vec![0x89, b'P', b'N', b'G'], "g.png"),
        ("h", b"GIF89a".to_vec(), "h.gif"),
        ("i", b"RIFF\x24\0\0\0WEBPVP8 ".to_vec(), "i.webp"),
        ("j", b"%PDF-1.4".to_vec(), "j.pdf"),
        ("k", vec![b'P', b'K', 3, 4], "k.zip"),
    ];
    for (name, bytes, want) in cases {
        assert_eq!(finish_with(&d, name, &bytes), want);
        assert!(final_path(&d, want).is_file());
        assert!(!part_path(&d, name).exists());
    }
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn finishing_never_renames_a_name_that_has_an_extension_or_an_unknown_start() {
    let d = finish_dir("finish-keep");
    assert_eq!(finish_with(&d, "clip.bin", b"%PDF-1.4"), "clip.bin");
    assert_eq!(finish_with(&d, "movie.mkv", &[0xFF, 0xD8, 0xFF]), "movie.mkv");
    assert_eq!(finish_with(&d, "notes", b"just text"), "notes");
    // A taken name gets a number before the new extension, never a second extension.
    std::fs::write(final_path(&d, "video.mp4"), b"x").unwrap();
    let mut mp4 = vec![0, 0, 0, 0x18];
    mp4.extend_from_slice(b"ftypisom");
    assert_eq!(finish_with(&d, "video", &mp4), "video (1).mp4");
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn a_stop_while_the_new_name_is_stored_leaves_a_part_file_under_the_stored_name() {
    let d = finish_dir("finish-stage");
    std::fs::write(part_path(&d, "clip"), b"abc").unwrap();
    let mut side = Sidecar::new("https://e.test/clip", "clip", Some(3), None);
    side.save(&sidecar_path(&d, "clip")).unwrap();
    let leftovers = stage_name(&d, "clip", "clip.mp4").unwrap();
    // Stopped before the record was saved: the old name is still whole.
    assert_eq!(std::fs::read(part_path(&d, "clip")).unwrap(), b"abc");
    assert!(sidecar_path(&d, "clip").exists());
    // Stopped after the save, before the old names went: the new name is whole too.
    assert_eq!(std::fs::read(part_path(&d, "clip.mp4")).unwrap(), b"abc");
    assert_eq!(Sidecar::load(&sidecar_path(&d, "clip.mp4")).unwrap().name, "clip.mp4");
    for f in leftovers {
        let _ = std::fs::remove_file(f);
    }
    assert!(!part_path(&d, "clip").exists());
    assert_eq!(std::fs::read(part_path(&d, "clip.mp4")).unwrap(), b"abc");
    assert!(stage_name(&d, "missing", "missing.mp4").is_none());
    // A link that can't be made changes nothing: the old name stays whole and no half-made new name is left.
    std::fs::write(part_path(&d, "talk"), b"xyz").unwrap();
    side.name = "talk".into();
    side.save(&sidecar_path(&d, "talk")).unwrap();
    std::fs::write(sidecar_path(&d, "talk.mp3"), b"other").unwrap();
    assert!(stage_name(&d, "talk", "talk.mp3").is_none());
    assert_eq!(std::fs::read(part_path(&d, "talk")).unwrap(), b"xyz");
    assert!(sidecar_path(&d, "talk").exists());
    assert!(!part_path(&d, "talk.mp3").exists());
    std::fs::write(part_path(&d, "talk.ogg"), b"other").unwrap();
    assert!(stage_name(&d, "talk", "talk.ogg").is_none());
    assert_eq!(std::fs::read(part_path(&d, "talk")).unwrap(), b"xyz");
    assert_eq!(std::fs::read(part_path(&d, "talk.ogg")).unwrap(), b"other");
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn remove_keeps_or_deletes_the_files() {
    let d = std::env::temp_dir().join(format!("maglev-dl-remove-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    let mut rec = DlRecord { name: "a.bin".into(), folder: d.to_string_lossy().into_owned(), ..DlRecord::default() };
    std::fs::write(d.join("a.bin.part"), b"1").unwrap();
    rec.part_identity = publication::identity(&std::fs::File::open(d.join("a.bin.part")).unwrap()).ok();
    rec.part_created = true;
    let mut side = Sidecar::new(&rec.url, &rec.name, rec.size, None);
    side.set_single_pos(1);
    side.save(&d.join("a.bin.maglev-dl.json")).unwrap();
    delete_files(&rec, false, false);
    assert!(d.join("a.bin.part").exists());
    assert!(d.join("a.bin.maglev-dl.json").exists(), "a kept part keeps its resume record");
    delete_files(&rec, true, false);
    assert!(!d.join("a.bin.part").exists());
    assert!(!d.join("a.bin.maglev-dl.json").exists());
    std::fs::write(d.join("a.bin"), b"done").unwrap();
    rec.part_identity = publication::identity(&std::fs::File::open(d.join("a.bin")).unwrap()).ok();
    rec.state = State::Finished;
    delete_files(&rec, false, true);
    assert!(d.join("a.bin").exists());
    delete_files(&rec, true, true);
    assert!(!d.join("a.bin").exists());
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn error_copy_is_plain_english() {
    assert_eq!(error_message(DlError::NotAFile, None), "This link opens a web page, not a file.");
    assert_eq!(error_message(DlError::FileChanged, None), "That link points to a different file");
    assert_eq!(error_message(DlError::HttpStatus, Some(404)), "The file isn't there anymore (404).");
    assert_eq!(error_message(DlError::HttpStatus, Some(500)), "The server returned an error (500).");
}

// ---- second hardening round ----

fn rec_json(id: &str, url: &str) -> serde_json::Value {
    serde_json::to_value(DlRecord { id: id.into(), url: url.into(), ..DlRecord::default() }).unwrap()
}

#[test]
fn one_bad_saved_entry_keeps_the_good_ones() {
    let file = json!({
        "version": 1,
        "downloads": [
            rec_json("dl_a", "https://x.test/a.bin"),
            { "id": "dl_bad", "state": "NotAState", "url": "https://secret.example/?token=1" },
            { "id": "dl_worse", "size": "huge" },
            rec_json("dl_b", "https://x.test/b.bin"),
            { "url": "https://x.test/noid.bin" },
        ],
    });
    let p = parse_store(file.to_string().as_bytes());
    assert!(!p.unreadable);
    assert_eq!(p.records.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), vec!["dl_a", "dl_b"]);
    assert_eq!(p.skipped, 3);
}

#[test]
fn a_clean_saved_list_skips_nothing_and_old_files_still_load() {
    // An entry written before `needs_login` and `stalled` existed.
    let old = r#"{"version":1,"downloads":[{"id":"dl_old","url":"https://x.test/a.bin","state":"Queued","held":5}]}"#;
    let p = parse_store(old.as_bytes());
    assert!(!p.unreadable);
    assert_eq!(p.skipped, 0);
    assert_eq!(p.records.len(), 1);
    assert_eq!(p.records[0].held, 5);
    assert!(!p.records[0].needs_login);
}

#[test]
fn a_broken_file_is_unreadable_not_empty() {
    for bad in ["", "{", "not json", "[]", r#"{"version":1}"#, r#"{"downloads":3}"#] {
        let p = parse_store(bad.as_bytes());
        assert!(p.unreadable, "{bad}");
        assert!(p.records.is_empty());
    }
}

#[test]
fn the_backup_name_carries_the_time() {
    assert_eq!(corrupt_backup_name(1700000000), "maglev-downloads.corrupt-1700000000.json");
}

#[test]
fn saved_copies_never_hold_a_signed_query_or_the_final_query() {
    let rec = DlRecord {
        id: "dl_a".into(),
        url: "https://cdn.test/f.zip?X-Amz-Signature=abc&id=1".into(),
        final_url: Some("https://edge.test/f.zip?token=zzz".into()),
        ..DlRecord::default()
    };
    let p = persisted(&rec);
    assert_eq!(p.url, "https://cdn.test/f.zip");
    assert_eq!(p.final_url.as_deref(), Some("https://edge.test/f.zip"));
    assert!(p.needs_login);
    let text = serde_json::to_string(&p).unwrap();
    assert!(!text.contains("abc") && !text.contains("zzz"));
    // The copy in memory keeps what it needs to go on.
    assert!(rec.url.contains("X-Amz-Signature"));
}

// A debrid link is a secret even when its query looks harmless: the saved copy keeps only host and path.
#[test]
fn a_secret_link_is_saved_without_its_query_and_waits_for_a_fresh_one() {
    let rec = DlRecord {
        id: "dl_a".into(),
        url: "https://cdn.test/dl/abc123?id=1".into(),
        secret_link: true,
        debrid_job_id: Some("dj_1".into()),
        file_key: Some("a.mkv".into()),
        ..DlRecord::default()
    };
    let p = persisted(&rec);
    assert_eq!(p.url, "https://cdn.test/");
    assert!(p.needs_login && p.secret_link);
    assert_eq!(p.debrid_job_id.as_deref(), Some("dj_1"));
    let text = serde_json::to_string(&p).unwrap();
    assert!(!text.contains("id=1") && !text.contains("abc123"));
}

#[test]
fn a_plain_query_is_saved_as_it_is() {
    let rec = DlRecord {
        id: "dl_a".into(),
        url: "https://x.test/get?file=a.zip".into(),
        final_url: Some("https://x.test/get?file=a.zip".into()),
        ..DlRecord::default()
    };
    let p = persisted(&rec);
    assert_eq!(p.url, "https://x.test/get?file=a.zip");
    assert!(!p.needs_login);
    assert_eq!(p.final_url.as_deref(), Some("https://x.test/get"));
}

#[test]
fn a_clean_page_url_is_saved_as_it_is() {
    let rec = DlRecord {
        id: "dl_a".into(),
        page_url: Some("https://site.test/watch?v=42&t=10#c".into()),
        ..DlRecord::default()
    };
    assert_eq!(persisted(&rec).page_url.as_deref(), Some("https://site.test/watch?v=42&t=10#c"));
    assert_eq!(persisted(&DlRecord::default()).page_url, None);
}

#[test]
fn a_secret_looking_page_query_is_cut_off_before_saving() {
    for u in [
        "https://site.test/watch?v=42&token=abc",
        "https://site.test/watch?X-Amz-Signature=abc",
        "https://site.test/watch?session=abc#x",
        "https://user:pw@site.test/watch?v=42",
    ] {
        let rec = DlRecord { id: "dl_a".into(), page_url: Some(u.into()), ..DlRecord::default() };
        let p = persisted(&rec);
        let text = serde_json::to_string(&p).unwrap();
        assert_eq!(p.page_url.as_deref().map(|s| s.starts_with("https://site.test/watch")), Some(true), "{u}");
        assert!(!text.contains("abc") && !text.contains("pw@"), "{u}: {text}");
        // The copy in memory keeps the whole page address.
        assert_eq!(rec.page_url.as_deref(), Some(u));
    }
    assert_eq!(persisted_page_url(""), None);
    assert_eq!(persisted_page_url("   "), None);
    // Only the secret keys go: the key that names the video stays, so the saved page still tells videos apart.
    assert_eq!(persisted_page_url("https://site.test/watch?v=42&token=abc").as_deref(), Some("https://site.test/watch?v=42"));
    assert_eq!(persisted_page_url("https://user:pw@site.test/watch?v=42").as_deref(), Some("https://site.test/watch?v=42"));
    assert_eq!(persisted_page_url("https://site.test/watch?session=abc#x").as_deref(), Some("https://site.test/watch"));
}

#[test]
fn the_page_url_option_is_taken_when_it_is_a_web_page_and_ignored_otherwise() {
    let o = parse_options(r#"{"page_url":"https://site.test/p?x=1"}"#).unwrap();
    assert_eq!(clean_page_url(o.page_url.as_deref()).as_deref(), Some("https://site.test/p?x=1"));
    assert_eq!(clean_page_url(Some("  https://site.test/p  ")).as_deref(), Some("https://site.test/p"));
    assert_eq!(clean_page_url(Some("")), None);
    assert_eq!(clean_page_url(Some("file:///etc/passwd")), None);
    assert_eq!(clean_page_url(Some("javascript:alert(1)")), None);
    assert_eq!(clean_page_url(None), None);
    assert_eq!(parse_options("{}").unwrap().page_url, None);
}

#[test]
fn the_page_url_survives_the_store_and_shows_in_the_download_json() {
    let rec = DlRecord { id: "dl_a".into(), page_url: Some("https://site.test/p".into()), ..DlRecord::default() };
    let file = json!({ "version": 1, "downloads": [serde_json::to_value(persisted(&rec)).unwrap()] });
    let back = parse_store(file.to_string().as_bytes());
    assert_eq!(back.records[0].page_url.as_deref(), Some("https://site.test/p"));
    // A record saved before the field existed loads with none.
    let old = parse_store(json!({ "downloads": [ { "id": "dl_old" } ] }).to_string().as_bytes());
    assert_eq!(old.records[0].page_url, None);
}

#[test]
fn the_read_mark_survives_the_store_and_defaults_to_false() {
    let rec = DlRecord { id: "dl_a".into(), page_url: Some("https://site.test/p".into()), from_read: true, ..DlRecord::default() };
    let file = json!({ "version": 1, "downloads": [serde_json::to_value(persisted(&rec)).unwrap()] });
    assert!(parse_store(file.to_string().as_bytes()).records[0].from_read);
    // A record saved before the field existed loads as not marked.
    let old = parse_store(json!({ "downloads": [ { "id": "dl_old", "page_url": "https://site.test/p" } ] }).to_string().as_bytes());
    assert!(!old.records[0].from_read);
    // A newer record read by an older build: the field is simply unknown there (no deny_unknown_fields).
    assert!(!DlRecord::default().from_read);
    assert!(!parse_options("{}").unwrap().from_read);
    assert!(parse_options(r#"{"from_read":true}"#).unwrap().from_read);
    // The sound mark rides the same way: stored, listed, and false for old records and plain adds.
    // Unknown, not false: an old record has no mark, so the app must fall back to the extension instead of
    // trusting a false that nobody wrote.
    assert!(old.records[0].sound.is_none() && DlRecord::default().sound.is_none() && parse_options("{}").unwrap().sound.is_none());
    assert_eq!(parse_options(r#"{"sound":true}"#).unwrap().sound, Some(true));
    assert_eq!(parse_options(r#"{"sound":false}"#).unwrap().sound, Some(false));
    let rec = DlRecord { id: "dl_s".into(), sound: Some(true), ..DlRecord::default() };
    let file = json!({ "version": 1, "downloads": [serde_json::to_value(persisted(&rec)).unwrap()] });
    assert_eq!(parse_store(file.to_string().as_bytes()).records[0].sound, Some(true));
    // The listing carries null for an unmarked record, which the app reads as unknown.
    assert!(serde_json::to_value(&old.records[0].sound).unwrap().is_null());
}

#[tokio::test]
async fn the_mark_is_set_only_with_a_page_and_shows_in_the_download_json() {
    let dir = std::env::temp_dir().join(format!("maglev-dl-fromread-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add("http://127.0.0.1:9/a.bin", r#"{"paused":true,"page_url":"https://site.test/p","from_read":true}"#).unwrap();
    d.add("http://127.0.0.1:9/b.bin", r#"{"paused":true,"from_read":true}"#).unwrap();
    d.add("http://127.0.0.1:9/c.bin", r#"{"paused":true,"page_url":"https://site.test/p"}"#).unwrap();
    let snap = d.snapshots();
    let by = |n: &str| snap.iter().find(|s| s["url_display"].as_str().is_some_and(|u| u.ends_with(n))).unwrap().clone();
    assert_eq!(by("a.bin")["from_read"], true);
    assert_eq!(by("b.bin")["from_read"], false);
    assert_eq!(by("c.bin")["from_read"], false);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn the_origin_mark_survives_the_store_and_shows_in_the_download_json() {
    let rec = DlRecord { id: "dl_a".into(), origin: Some("batch-1:e3".into()), ..DlRecord::default() };
    let file = json!({ "version": 1, "downloads": [serde_json::to_value(persisted(&rec)).unwrap()] });
    assert_eq!(parse_store(file.to_string().as_bytes()).records[0].origin.as_deref(), Some("batch-1:e3"));
    // A record saved before the field existed loads with none.
    let old = parse_store(json!({ "downloads": [ { "id": "dl_old" } ] }).to_string().as_bytes());
    assert_eq!(old.records[0].origin, None);
    assert_eq!(parse_options(r#"{"origin":"b:e1"}"#).unwrap().origin.as_deref(), Some("b:e1"));

    let dir = std::env::temp_dir().join(format!("maglev-dl-origin-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    d.add("http://127.0.0.1:9/a.bin", r#"{"paused":true,"origin":" batch-1:e3 "}"#).unwrap();
    d.add("http://127.0.0.1:9/b.bin", r#"{"paused":true,"origin":"  "}"#).unwrap();
    d.add("http://127.0.0.1:9/c.bin", r#"{"paused":true}"#).unwrap();
    let snap = d.snapshots();
    let by = |n: &str| snap.iter().find(|s| s["url_display"].as_str().is_some_and(|u| u.ends_with(n))).unwrap().clone();
    assert_eq!(by("a.bin")["origin"], "batch-1:e3");
    assert!(by("b.bin")["origin"].is_null());
    assert!(by("c.bin")["origin"].is_null());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn the_download_json_carries_the_page_url() {
    let dir = std::env::temp_dir().join(format!("maglev-dl-pageurl-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    // Paused, so nothing reaches the network.
    let tag = r#""stats":{"via":"video","format":"1080p","duration_sec":212,"batch":"0123456789ab","site":"site.test","no_site":true,"account":true}"#;
    d.add("http://127.0.0.1:9/a.bin", &format!(r#"{{"paused":true,"page_url":"https://site.test/p?token=zz",{tag}}}"#)).unwrap();
    let snap = d.snapshots();
    assert_eq!(snap[0]["page_url"], "https://site.test/p?token=zz");
    // The Stats tag comes back as it went in, and survives a save and a reload.
    let want = json!({ "via": "video", "format": "1080p", "duration_sec": 212, "batch": "0123456789ab", "site": "site.test", "no_site": true, "account": true });
    assert_eq!(snap[0]["stats"], want);
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap_or_default();
    assert_eq!(parse_store(saved.as_bytes()).records[0].stats.as_ref().map(|t| serde_json::to_value(t).unwrap()), Some(want));
    // A tag with a long value or a bad length keeps only the good fields; no tag shows null.
    d.add("http://127.0.0.1:9/b.bin", r#"{"paused":true,"stats":{"via":"a-very-long-source-name-here","duration_sec":999999,"format":"mp3"}}"#).unwrap();
    d.add("http://127.0.0.1:9/c.bin", r#"{"paused":true}"#).unwrap();
    let snap = d.snapshots();
    let by = |n: &str| snap.iter().find(|s| s["name"] == n).unwrap().clone();
    assert_eq!(by("b.bin")["stats"], json!({ "format": "mp3" }));
    // A fractional length is rounded, and a negative or non-numeric one is dropped; none of them fails the add.
    d.add("http://127.0.0.1:9/d.bin", r#"{"paused":true,"stats":{"via":"video","duration_sec":212.7}}"#).unwrap();
    d.add("http://127.0.0.1:9/e.bin", r#"{"paused":true,"stats":{"via":"video","duration_sec":-5}}"#).unwrap();
    d.add("http://127.0.0.1:9/f.bin", r#"{"paused":true,"stats":{"via":"video","duration_sec":"long"}}"#).unwrap();
    let snap = d.snapshots();
    let by = |n: &str| snap.iter().find(|s| s["name"] == n).unwrap().clone();
    assert_eq!(by("d.bin")["stats"], json!({ "via": "video", "duration_sec": 213 }));
    assert_eq!(by("e.bin")["stats"], json!({ "via": "video" }));
    assert_eq!(by("f.bin")["stats"], json!({ "via": "video" }));
    assert!(by("c.bin")["stats"].is_null());
    // The saved list never holds the secret query.
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap_or_default();
    assert!(!saved.contains("token=zz"), "{saved}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_lost_login_asks_to_sign_in_again() {
    let e = needs_link_info(None, true, false, false, false);
    assert_eq!(e.code, "AUTH_REQUIRED");
    assert_eq!(e.message, "Sign in again: paste the link again.");
    assert_eq!(needs_link_info(Some(401), false, false, false, false).code, "AUTH_REQUIRED");
    let gone = needs_link_info(Some(410), true, false, false, false);
    assert_eq!(gone.code, "LINK_EXPIRED");
    assert_eq!(gone.http_status, Some(410));
    assert_eq!(needs_link_info(None, false, false, false, false).code, "LINK_EXPIRED");
    // A resume that got a web page back: the link expired, even one that carried a cookie or a signed query.
    let page = needs_link_info(None, true, false, false, true);
    assert_eq!(page.code, "LINK_EXPIRED");
    assert_eq!(page.message, needs_link_info(Some(410), true, false, false, false).message);
}

#[test]
fn a_video_site_link_lost_on_restart_has_expired_not_asked_for_a_sign_in() {
    // Its signed query and the read's cookies were in memory only: the app reads the page again for a fresh link.
    let e = needs_link_info(None, true, false, true, false);
    assert_eq!(e.code, "LINK_EXPIRED");
    assert_eq!(e.message, "This link expired. It needs a fresh one to continue.");
    assert_eq!(needs_link_info(Some(410), true, false, true, false).message, "This link expired. It needs a fresh one to continue.");
    // A refusal stays a refusal, and a 401 still asks for a sign in.
    assert_eq!(needs_link_info(Some(403), true, false, true, false).code, "LINK_REFUSED");
    assert_eq!(needs_link_info(Some(401), true, false, true, false).code, "AUTH_REQUIRED");
}

#[test]
fn a_403_is_a_refused_link_unless_the_link_carried_a_login() {
    // No sign-in details: the site refused the link.
    let e = needs_link_info(Some(403), false, false, false, false);
    assert_eq!(e.code, "LINK_REFUSED");
    assert_eq!(e.message, "The site refused this link. Open its page again, then retry.");
    assert_eq!(e.http_status, Some(403));
    // Browser cookies set `needs_login` but never `link_login`: still a refused link.
    assert_eq!(needs_link_info(Some(403), true, false, false, false).code, "LINK_REFUSED");
    // A user name and password in the link: a sign in.
    assert_eq!(needs_link_info(Some(403), true, true, false, false).code, "AUTH_REQUIRED");
    assert_eq!(needs_link_info(Some(401), false, false, false, false).code, "AUTH_REQUIRED");
}

#[test]
fn the_stalled_error_has_plain_copy() {
    assert_eq!(error_message(DlError::Stalled, None), "The server stopped sending data. Try again later.");
}

#[tokio::test]
async fn a_lookup_that_leads_to_the_home_network_is_refused() {
    // An IP literal resolves to itself: stands in for a public name that answers a private address.
    let public = LanScope::Public;
    let e = guarded_lookup("127.0.0.1".to_string(), &public).await.unwrap_err();
    assert!(e.to_string().contains(LOCAL_REDIRECT_MSG));
    assert!(e.to_string().contains("(host: 127.0.0.1)"));
    let e = guarded_lookup("192.168.1.1".to_string(), &public).await.unwrap_err();
    assert!(e.to_string().contains(LOCAL_REDIRECT_MSG));
    assert!(!guarded_lookup("8.8.8.8".to_string(), &public).await.unwrap().is_empty());
}

#[tokio::test]
async fn a_local_origin_may_resolve_locally_and_an_allowed_host_only_to_its_pinned_addresses() {
    let a = guarded_lookup("127.0.0.1".to_string(), &LanScope::LanOrigin).await.unwrap();
    assert_eq!(a.len(), 1);
    assert!(a[0].ip().is_loopback());
    let allow = LanScope::Allow { host: "127.0.0.1".into(), pinned: vec!["127.0.0.1".parse().unwrap()] };
    assert_eq!(guarded_lookup("127.0.0.1".to_string(), &allow).await.unwrap().len(), 1);
    let other = LanScope::Allow { host: "127.0.0.1".into(), pinned: vec!["10.0.0.1".parse().unwrap()] };
    assert!(guarded_lookup("127.0.0.1".to_string(), &other).await.is_err());
}

#[test]
fn the_typed_host_is_a_lan_address_and_a_redirect_is_a_redirect() {
    let typed = std::io::Error::new(io::ErrorKind::Other, format!("{LOCAL_REDIRECT_MSG} (host: Files.Example.com)"));
    assert_eq!(refusal(&typed, "files.example.com"), Some(Refusal::LanAddress));
    let other = std::io::Error::new(io::ErrorKind::Other, format!("{LOCAL_REDIRECT_MSG} (host: router.lan)"));
    assert_eq!(refusal(&other, "files.example.com"), Some(Refusal::Redirect));
    let policy = std::io::Error::new(io::ErrorKind::Other, LOCAL_REDIRECT_MSG);
    assert_eq!(refusal(&policy, "files.example.com"), Some(Refusal::Redirect));
    let unrelated = std::io::Error::new(io::ErrorKind::Other, "timed out");
    assert_eq!(refusal(&unrelated, "files.example.com"), None);
    assert_eq!(refusal_event(Refusal::LanAddress), Event::LanAddress);
    assert_eq!(refusal_event(Refusal::Redirect), Event::LocalRedirect);
}

#[test]
fn failed_photo_collides_only_with_the_same_rendition_url_in_its_folder() {
    let cdn = "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/A";
    let blob = "https://pds.example/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aabc&cid=A";
    for (prior, changed) in [(cdn, blob), (blob, cdn)] {
        let failed = DlRecord {
            state: State::Error(DlError::Network),
            folder: "/photos".into(),
            url: prior.into(),
            from_read: true,
            ..DlRecord::default()
        };
        assert!(same_link(&failed, prior, "/photos"));
        assert!(!same_link(&failed, changed, "/photos"));
        assert!(!same_link(&failed, prior, "/other"));
    }
}

#[test]
fn a_pasted_signed_link_matches_the_download_that_lost_its_query() {
    let rec = DlRecord {
        id: "dl_a".into(),
        url: "https://cdn.discordapp.com/attachments/1/2/f.zip".into(),
        folder: "/d".into(),
        state: State::NeedsLink,
        needs_login: true,
        ..DlRecord::default()
    };
    let typed = "https://cdn.discordapp.com/attachments/1/2/f.zip?ex=1&is=2&hm=3";
    assert!(same_link(&rec, typed, "/d"));
    assert!(!same_link(&rec, typed, "/other"));
    assert!(!same_link(&rec, "https://cdn.discordapp.com/attachments/9/9/g.zip?hm=3", "/d"));
    // Only while it waits for a link, and only when it was saved stripped.
    let queued = DlRecord { state: State::Queued, ..rec.clone() };
    assert!(!same_link(&queued, typed, "/d"));
    let plain = DlRecord { needs_login: false, ..rec.clone() };
    assert!(!same_link(&plain, typed, "/d"));
    // The exact same link is the same link in any live state.
    assert!(same_link(&queued, "https://cdn.discordapp.com/attachments/1/2/f.zip", "/d"));
    let done = DlRecord { state: State::Finished, ..rec };
    assert!(!same_link(&done, typed, "/d"));
}

#[test]
fn the_refusal_text_survives_an_error_chain() {
    let inner: Box<dyn std::error::Error + Send + Sync> = LOCAL_REDIRECT_MSG.into();
    #[derive(Debug)]
    struct Wrap(Box<dyn std::error::Error + Send + Sync>);
    impl std::fmt::Display for Wrap {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            write!(f, "dns error")
        }
    }
    impl std::error::Error for Wrap {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            Some(&*self.0)
        }
    }
    assert!(chain_contains(&Wrap(inner), LOCAL_REDIRECT_MSG));
}

// ---- the manager itself (no session: `Downloads::build(.., None, ..)`) ----

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-drv-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap()
}

fn manager(rt: &tokio::runtime::Runtime, dir: &Path, blocked: &[&str]) -> Arc<Downloads> {
    Downloads::build(rt.handle().clone(), None, dir, dir, None, tags(blocked))
}

fn put(d: &Arc<Downloads>, id: &str, state: State, f: impl FnOnce(&mut DlRecord)) {
    let mut rec = DlRecord {
        id: id.into(),
        url: "https://x.test/a.bin".into(),
        state,
        folder: d.default_dir.to_string_lossy().into_owned(),
        ..DlRecord::default()
    };
    f(&mut rec);
    let mut inner = d.inner.lock();
    inner.live.insert(id.into(), Live::default());
    inner.records.insert(id.into(), rec);
}

/// The protocols a client offers in its TLS hello (ALPN). The listener never answers: the hello is all it reads.
async fn alpn_offered(client: reqwest::Client) -> Vec<String> {
    use tokio::io::AsyncReadExt;
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    let req = tokio::spawn(async move {
        let _ = client.get(format!("https://127.0.0.1:{port}/seg-1.ts")).send().await;
    });
    let (mut sock, _) = l.accept().await.unwrap();
    let mut buf = Vec::new();
    // One TLS record: type, version (2), length (2), then the handshake message.
    while buf.len() < 5 || buf.len() < 5 + usize::from(u16::from_be_bytes([buf[3], buf[4]])) {
        let mut chunk = [0u8; 4096];
        let n = sock.read(&mut chunk).await.unwrap();
        assert!(n > 0, "the client hung up before its hello");
        buf.extend_from_slice(&chunk[..n]);
    }
    req.abort();
    let be16 = |b: &[u8], i: usize| usize::from(u16::from_be_bytes([b[i], b[i + 1]]));
    assert_eq!((buf[0], buf[5]), (22, 1), "a TLS ClientHello");
    let h = &buf[9..];
    // Version (2) and random (32), then the session id, the cipher suites and the compression methods.
    let mut i = 34;
    i += 1 + usize::from(h[i]);
    i += 2 + be16(h, i);
    i += 1 + usize::from(h[i]);
    let end = i + 2 + be16(h, i);
    i += 2;
    while i + 4 <= end {
        let (kind, len) = (be16(h, i), be16(h, i + 2));
        if kind == 16 {
            // ALPN: a two-byte list length, then each name with a one-byte length.
            let mut out = Vec::new();
            let mut j = i + 6;
            while j < i + 4 + len {
                let n = usize::from(h[j]);
                out.push(String::from_utf8_lossy(&h[j + 1..j + 1 + n]).into_owned());
                j += 1 + n;
            }
            return out;
        }
        i += 4 + len;
    }
    Vec::new()
}

#[test]
fn download_clients_negotiate_https_and_keep_an_http11_fallback() {
    let (rt, dir) = (rt(), tmp("alpn"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_s", State::Downloading, |r| r.url = "https://cdn.test/hls/uwu.m3u8".into());
    let h1 = vec!["http/1.1".to_string()];
    let both = vec!["h2".to_string(), "http/1.1".to_string()];
    for (what, c) in [
        ("the download's client", d.client_for_id("dl_s").unwrap()),
        ("a part's own client", d.own_client("dl_s", false).expect("a part's own client")),
    ] {
        let first = c.first_proto(&reqwest::Url::parse("https://cdn.test/video").unwrap());
        assert_eq!(rt.block_on(alpn_offered(c.of(first).unwrap().clone())), both, "{what}, first try");
        assert_eq!(c.first_proto(&reqwest::Url::parse("http://cdn.test/video").unwrap()), Proto::H1);
        assert_eq!(rt.block_on(alpn_offered(c.of(Proto::H1).unwrap().clone())), h1, "{what}, fallback");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

fn tag_of(d: &Arc<Downloads>, id: &str) -> Option<String> {
    d.inner.lock().records.get(id).and_then(|r| r.paused_tag.clone())
}

#[test]
fn restrictive_rule_holds_links_without_lifting_or_filling_slots() {
    let (rt, dir) = (rt(), tmp("restrict-links"));
    let d = manager(&rt, &dir, &[]);
    d.set_target_free(TARGET_NOT_STAGING);
    put(&d, "dl_blocked", State::Resolving, |_| {});
    put(&d, "dl_queued", State::Queued, |r| r.allowed_anyway = true);
    put(&d, "dl_held", State::Paused(PauseReason::Network), |r| {
        r.allowed_anyway = true;
        r.paused_tag = Some("wifi_only".into());
    });

    // Do not let deliberately queued fake network tasks run after a start.
    let (started, waiting) = std::sync::mpsc::channel();
    let (release, worker) = std::sync::mpsc::channel::<()>();
    rt.spawn(async move {
        started.send(()).unwrap();
        let _ = worker.recv();
    });
    waiting.recv_timeout(Duration::from_secs(5)).unwrap();

    d.enforce_blocks(&tags(&["battery"]));
    assert_eq!(d.state_of("dl_blocked"), Some(State::Paused(PauseReason::Battery)));
    assert_eq!(d.state_of("dl_queued"), Some(State::Queued), "restrictive send filled a free slot");
    assert_eq!(d.state_of("dl_held"), Some(State::Paused(PauseReason::Network)));
    assert_eq!(tag_of(&d, "dl_held").as_deref(), Some("wifi_only"));
    assert!(d.inner.lock().live.values().all(|l| l.task.is_none()));

    d.set_blocked(&tags(&["battery"]));
    assert_eq!(d.state_of("dl_queued"), Some(State::Downloading), "ordinary pump fills the slot");
    d.shutdown();
    drop(release);
    let _ = std::fs::remove_dir_all(&dir);
}

/// Keeps the runtime's one worker busy until the sender is dropped, so a started download never reaches the network.
fn hold_worker(rt: &tokio::runtime::Runtime) -> std::sync::mpsc::Sender<()> {
    let (started, waiting) = std::sync::mpsc::channel();
    let (release, worker) = std::sync::mpsc::channel::<()>();
    rt.spawn(async move {
        started.send(()).unwrap();
        let _ = worker.recv();
    });
    waiting.recv_timeout(Duration::from_secs(5)).unwrap();
    release
}

/// Two running, eight waiting, one added to wait for you and one you paused.
fn put_long_list(rt: &tokio::runtime::Runtime, d: &Arc<Downloads>) {
    for n in 0..10 {
        let id = format!("dl_{n}");
        put(d, &id, if n < 2 { State::Downloading } else { State::Queued }, |r| r.added_at = n);
        if n < 2 {
            d.inner.lock().live.get_mut(&id).unwrap().task = Some(rt.spawn(std::future::pending()));
        }
    }
    put(d, "dl_later", State::Queued, |r| r.start_paused = true);
    put(d, "dl_yours", State::Paused(PauseReason::User), |r| r.paused_tag = Some("user".into()));
    assert!(d.save());
}

fn states(d: &Arc<Downloads>) -> Vec<(String, State, Option<String>)> {
    d.inner.lock().records.values().map(|r| (r.id.clone(), r.state, r.paused_tag.clone())).collect()
}

fn saved_states(dir: &Path) -> Vec<(String, State, Option<String>)> {
    let list = parse_store(&std::fs::read(dir.join(STORE_FILE)).unwrap()).records;
    let mut out: Vec<_> = list.into_iter().map(|r| (r.id, r.state, r.paused_tag)).collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

#[test]
fn a_rule_pass_writes_the_list_once_however_many_downloads_it_moves() {
    let (rt, dir) = (rt(), tmp("pass-writes-once"));
    let d = manager(&rt, &dir, &[]);
    d.set_target_free(TARGET_NOT_STAGING);
    d.max_active.store(2, Ordering::Relaxed);
    let worker = hold_worker(&rt);
    put_long_list(&rt, &d);
    let writes = |what: &str, want: u32| {
        assert_eq!(d.list_writes_test.swap(0, Ordering::Relaxed), want, "{what}");
        assert_eq!(saved_states(&dir), states(&d), "{what}: the list on disk is behind");
    };
    writes("the list itself", 1);

    d.set_blocked(&tags(&["wifi_only"]));
    assert!((0..10).all(|n| d.state_of(&format!("dl_{n}")) == Some(State::Paused(PauseReason::Network))));
    assert_eq!(d.state_of("dl_later"), Some(State::Paused(PauseReason::User)));
    writes("Wi-Fi lost", 1);
    d.set_blocked(&tags(&["wifi_only"]));
    writes("the same rule again", 0);

    d.set_blocked(&[]);
    assert_eq!(states(&d).iter().filter(|(_, s, _)| *s == State::Downloading).count(), 2);
    assert_eq!(states(&d).iter().filter(|(_, s, _)| *s == State::Queued).count(), 8);
    writes("Wi-Fi back: eight wait and two start", 1);

    d.enforce_blocks(&tags(&["battery"]));
    assert!((0..10).all(|n| d.state_of(&format!("dl_{n}")) == Some(State::Paused(PauseReason::Battery))));
    writes("the hold with no starts", 1);
    d.shutdown();
    drop(worker);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_kill_inside_a_rule_pass_ends_where_the_pass_would_have() {
    // Until a pass ends the disk holds the list from before it, so a copy of that list is what a kill leaves behind.
    let hold = crate::engine::STARTUP_HOLD;
    let (rt, dir) = (rt(), tmp("pass-killed"));
    let d = manager(&rt, &dir, &[]);
    d.max_active.store(2, Ordering::Relaxed);
    let worker = hold_worker(&rt);
    put_long_list(&rt, &d);
    for (what, rule) in [("rule-on", &["wifi_only"][..]), ("rule-off", &[][..])] {
        let left = dir.join(what);
        std::fs::create_dir_all(&left).unwrap();
        std::fs::copy(dir.join(STORE_FILE), left.join(STORE_FILE)).unwrap();
        d.set_blocked(&tags(rule));

        let mut held = tags(rule);
        held.push(hold.into());
        let next = Downloads::build(rt.handle().clone(), None, &left, &dir, None, held.clone());
        next.max_active.store(2, Ordering::Relaxed);
        next.set_blocked(&held);
        assert!(next.inner.lock().live.values().all(|l| l.task.is_none()), "{what}: started under the startup hold");
        next.set_blocked(&tags(rule));
        assert_eq!(states(&next), states(&d), "{what}");
        next.shutdown();
    }
    d.shutdown();
    drop(worker);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_cleared_reason_with_another_still_blocking_ends_paused_not_queued() {
    let (rt, dir) = (rt(), tmp("stack"));
    let d = manager(&rt, &dir, &["offline", "wifi_only"]);
    put(&d, "dl_a", State::Paused(PauseReason::Offline), |r| r.paused_tag = Some("offline".into()));
    put(&d, "dl_q", State::Queued, |_| {});
    // Offline clears, Wi-Fi-only stays: the download must say so, not wait in the queue.
    d.set_blocked(&tags(&["wifi_only"]));
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("wifi_only"));
    assert_eq!(d.state_of("dl_q"), Some(State::Paused(PauseReason::Network)));
    // Both at once: the Wi-Fi reason is the one the user can act on.
    d.set_blocked(&tags(&["offline", "wifi_only"]));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("wifi_only"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn network_changed_restarts_working_downloads_without_a_pause_or_an_attempt() {
    let (rt, dir) = (rt(), tmp("netchange"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |_| {});
    put(&d, "dl_p", State::Resolving, |_| {});
    put(&d, "dl_u", State::Paused(PauseReason::User), |r| r.paused_tag = Some("user".into()));
    d.inner.lock().live.get_mut("dl_a").unwrap().attempts = 2;
    // Keep the one worker busy so the restarted tasks cannot run (and fail) before the checks.
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    std::thread::sleep(Duration::from_millis(100));
    d.network_changed();
    assert_eq!(d.state_of("dl_a"), Some(State::Downloading));
    assert_eq!(d.state_of("dl_p"), Some(State::Resolving));
    assert_eq!(d.state_of("dl_u"), Some(State::Paused(PauseReason::User)));
    assert_eq!(tag_of(&d, "dl_a"), None);
    let inner = d.inner.lock();
    assert_eq!(inner.live["dl_a"].attempts, 2);
    assert!(inner.live["dl_a"].task.is_some());
    assert!(inner.live["dl_p"].task.is_some());
    assert!(inner.live["dl_u"].task.is_none());
    drop(inner);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn resume_while_blocked_pauses_again_for_the_block() {
    let (rt, dir) = (rt(), tmp("resume"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| r.paused_tag = Some("user".into()));
    d.resume("dl_a").unwrap();
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("wifi_only"));
    let _ = std::fs::remove_dir_all(&dir);
}

const MIB: u64 = 1024 * 1024;
const GIB: u64 = 1024 * MIB;

#[test]
fn resolving_existing_file_respects_storage_admission() {
    let (rt, dir) = (rt(), tmp("existing_admission"));
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 1536 * MIB, total: 64 * GIB });
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.name = "a.bin".into();
        r.size = Some(GIB);
        r.existing = Some(crate::http_dl::existing::Existing {
            kind: crate::http_dl::existing::Kind::Finished, own: false, checked: false,
            size: Some(GIB), height: None, duration_secs: None, tracks: vec![],
        });
    });
    d.resolve_existing("dl_a", "again").unwrap();
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("storage_full"));
    assert!(d.inner.lock().live.get("dl_a").map(|l| l.task.is_none()).unwrap_or(true));
    assert_eq!(d.update("dl_a", |r, _| (r.existing.is_none(), r.held)), Some((true, 0)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn resolving_existing_skips_sidecars_stream_parts_and_active_names() {
    let (rt, dir) = (rt(), tmp("existing-companions"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.name = "a.bin".into();
        r.existing = Some(crate::http_dl::existing::Existing {
            kind: crate::http_dl::existing::Kind::Finished, own: false, checked: false,
            size: Some(10), height: None, duration_secs: None, tracks: vec![],
        });
    });
    put(&d, "dl_b", State::Queued, |r| r.name = "a (1).bin".into());
    std::fs::write(dir.join("a.bin"), b"old").unwrap();
    std::fs::write(sidecar_path(&dir, "a (2).bin"), b"checkpoint").unwrap();
    std::fs::write(dir.join("a (3).bin.audio.part"), b"audio").unwrap();

    d.resolve_existing("dl_a", "again").unwrap();

    assert_eq!(d.update("dl_a", |r, _| r.name.clone()).as_deref(), Some("a (4).bin"));
    assert_eq!(std::fs::read(sidecar_path(&dir, "a (2).bin")).unwrap(), b"checkpoint");
    assert_eq!(std::fs::read(dir.join("a (3).bin.audio.part")).unwrap(), b"audio");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn finishing_under_a_new_extension_skips_active_names_and_sidecars() {
    let (rt, dir) = (rt(), tmp("final-companions"));
    let d = manager(&rt, &dir, &[]);
    let bytes = b"%PDF-1.5\n";
    put(&d, "dl_a", State::Verifying, |r| {
        r.name = "report".into();
        r.size = Some(bytes.len() as u64);
    });
    put(&d, "dl_b", State::Queued, |r| r.name = "report.pdf".into());
    std::fs::write(part_path(&dir, "report"), bytes).unwrap();
    std::fs::write(sidecar_path(&dir, "report (1).pdf"), b"checkpoint").unwrap();

    d.dispatch("dl_a", Event::HashOk);

    assert_eq!(d.state_of("dl_a"), Some(State::Finished));
    assert_eq!(std::fs::read(dir.join("report (2).pdf")).unwrap(), bytes);
    let reserved = d.reservation_paths("dl_b");
    let paths = &reserved.iter().find(|(id, _)| id == "dl_a").unwrap().1;
    assert_eq!(paths, &vec![dir.join("report (2).pdf")], "finished downloads only need their output");
    assert_eq!(std::fs::read(sidecar_path(&dir, "report (1).pdf")).unwrap(), b"checkpoint");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_resume_in_the_band_under_the_reserve_stays_paused_as_storage_full_and_writes_nothing() {
    let (rt, dir) = (rt(), tmp("resume_band"));
    let d = manager(&rt, &dir, &[]);
    // A 64 GiB volume keeps the 1 GiB cap as its reserve. 1.5 GiB free, 924 MiB still to write: 612 MiB would be left,
    // over the engine's 200 MB floor but under the reserve, where the guard would pause it again within 15 s.
    *d.space_test.lock() = Some(Space { free: 1536 * MIB, total: 64 * GIB });
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.name = "a.bin".into();
        r.size = Some(GIB);
        r.held = 100 * MIB;
    });
    let part = std::fs::File::create(part_path(&dir, "a.bin")).unwrap();
    part.set_len(100 * MIB).unwrap();
    let identity = publication::identity(&part).unwrap();
    let r = d.update("dl_a", |r, _| { r.part_identity = Some(identity); r.part_created = true; r.clone() }).unwrap();
    let mut side = Sidecar::new(&sidecar_url(&r), &r.name, r.size, r.validator.clone());
    side.set_single_pos(100 * MIB);
    side.save(&sidecar_path(&dir, "a.bin")).unwrap();
    assert!(fits(Some(GIB), 100 * MIB, Some(1536 * MIB)), "the floor alone would let it write");
    d.resume("dl_a").unwrap();
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("storage_full"));
    // Nothing started: no task, nothing written, the bytes held are the same.
    assert!(d.inner.lock().live.get("dl_a").map(|l| l.task.is_none()).unwrap_or(true));
    assert_eq!(part.metadata().unwrap().len(), 100 * MIB);
    assert_eq!(d.update("dl_a", |r, _| r.held), Some(100 * MIB));
    // A governance pass leaves it while the room is short.
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    // With the reserve free after it, the storage pause clears (Wi-Fi only holds it here, so nothing downloads).
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    d.set_blocked(&tags(&["wifi_only"]));
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_resume_counts_a_download_that_is_writing_and_is_held_for_it() {
    let (rt, dir) = (rt(), tmp("resume_two"));
    let d = manager(&rt, &dir, &[]);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free: one 1.5 GiB download leaves 1.5 GiB, two leave nothing.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_a", State::Downloading, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_b", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.size = Some(3 * GIB / 2);
    });
    let room = d.resume("dl_b").unwrap();
    assert!(room.held, "the writing download's room is taken");
    assert!(room.for_others, "alone it would fit: the notice says the other downloads are why");
    assert_eq!(d.state_of("dl_b"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_b").as_deref(), Some("storage_full"));
    // Pausing the writer gives its room back, and the governance pass lets the held one go (Wi-Fi only then keeps it
    // from downloading, so the state stays put for the assert).
    d.pause("dl_a").unwrap();
    d.set_blocked(&tags(&["wifi_only"]));
    assert_eq!(d.state_of("dl_b"), Some(State::Paused(PauseReason::Network)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_download_too_big_on_its_own_is_held_but_not_for_others() {
    let (rt, dir) = (rt(), tmp("resume_alone"));
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_a", State::Downloading, |r| r.size = Some(GIB));
    put(&d, "dl_b", State::Paused(PauseReason::User), |r| r.size = Some(5 * GIB / 2));
    let room = d.resume_admission("dl_b");
    assert!(room.held);
    assert!(!room.for_others, "it doesn't fit even alone: only freeing space helps");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_queued_download_past_the_slots_and_a_rule_held_one_never_hold_a_resume_back() {
    let (rt, dir) = (rt(), tmp("resume_idle"));
    let d = manager(&rt, &dir, &[]);
    d.max_active.store(1, Ordering::Relaxed);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free: the running 1 GiB and the resumed 1 GiB leave exactly the reserve.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_run", State::Downloading, |r| r.size = Some(GIB));
    // Waiting past the one slot, and waiting for Wi-Fi: neither writes now, and either may wait for ever.
    put(&d, "dl_queued", State::Queued, |r| {
        r.size = Some(50 * GIB);
        r.added_at = 1;
    });
    put(&d, "dl_wifi", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(50 * GIB);
    });
    put(&d, "dl_x", State::Paused(PauseReason::User), |r| r.size = Some(GIB));
    assert!(!d.resume_admission("dl_x").held);
    // With a second slot the queued one starts next, so it counts.
    d.max_active.store(2, Ordering::Relaxed);
    let room = d.resume_admission("dl_x");
    assert!(room.held && room.for_others);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn an_error_counts_only_while_a_retry_is_scheduled() {
    let (rt, dir) = (rt(), tmp("resume_retry"));
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_x", State::Paused(PauseReason::User), |r| r.size = Some(GIB));
    put(&d, "dl_e", State::Error(DlError::HttpStatus), |r| {
        r.size = Some(50 * GIB);
        r.status = Some(404);
    });
    d.set_retrying(["dl_e".to_string()]);
    assert!(!d.resume_admission("dl_x").held, "a 404 is never retried by itself");
    for status in super::dispatch::RETRY_STATUSES {
        d.update("dl_e", |r, _| r.status = Some(status));
        assert!(d.resume_admission("dl_x").held, "{status} with a retry scheduled counts");
    }
    // Auto-retry off, or its rounds used up: Kotlin names no retry, and nothing will start it until a tap.
    d.set_retrying(Vec::new());
    assert!(!d.resume_admission("dl_x").held, "no retry is coming, so it holds nothing back");
    d.update("dl_e", |r, _| {
        r.state = State::Error(DlError::Network);
        r.status = None;
    });
    assert!(!d.resume_admission("dl_x").held, "a network error with no retry scheduled holds nothing back");
    d.set_retrying(["dl_e".to_string()]);
    assert!(d.resume_admission("dl_x").held);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_rule_lift_is_admitted_like_a_resume() {
    let (rt, dir) = (rt(), tmp("rule_lift"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free and 1.5 GiB being written: 0.5 GiB of room is left.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_w", State::Resolving, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_big", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB);
        r.added_at = 1;
    });
    put(&d, "dl_small", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB / 4);
        r.added_at = 2;
    });
    put(&d, "dl_small2", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB / 2);
        r.added_at = 3;
    });
    // A download paused by the engine's startup hold was running before: its lift is not an admission, but the checks
    // count it. 0.125 GiB of the room is its.
    put(&d, "dl_boot", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some(crate::engine::STARTUP_HOLD.into());
        r.size = Some(GIB / 8);
        r.added_at = 4;
    });
    // Keep the one worker busy so the downloads let go cannot run (and fail) before the checks.
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_big"), Some(State::Paused(PauseReason::Storage)), "1 GiB doesn't fit next to the writer");
    assert_eq!(tag_of(&d, "dl_big").as_deref(), Some("storage_full"));
    // The small one fits and is let go; the next one would have fit alone, but the pass counts the one it just let go.
    assert!(!matches!(d.state_of("dl_small"), Some(State::Paused(_))));
    assert_eq!(d.state_of("dl_small2"), Some(State::Paused(PauseReason::Storage)));
    assert!(!matches!(d.state_of("dl_boot"), Some(State::Paused(_))));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_rule_held_download_keeps_its_tag_through_the_startup_hold() {
    let (rt, dir) = (rt(), tmp("rule_startup"));
    // A new engine: every restored download waits under the startup hold until Kotlin's first pass.
    let d = manager(&rt, &dir, &[crate::engine::STARTUP_HOLD, "wifi_only"]);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free and 1.5 GiB being written: 0.5 GiB of room is left.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    // The one that was writing when the app closed: the hold pauses it too, and its lift puts it back first.
    put(&d, "dl_w", State::Resolving, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_big", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB);
        r.added_at = 1;
    });
    // Keep the one worker busy so the downloads let go cannot run (and fail) before the checks.
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    // Kotlin's first pass finds Wi-Fi: only the startup hold is left. The download keeps its own tag.
    d.set_blocked(&tags(&[crate::engine::STARTUP_HOLD]));
    assert_eq!(d.state_of("dl_big"), Some(State::Paused(PauseReason::Network)));
    assert_eq!(tag_of(&d, "dl_big").as_deref(), Some("wifi_only"));
    // The hold lifts: that is the Wi-Fi rule's lift, so it is checked, and 1 GiB doesn't fit next to the writer.
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_big"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_big").as_deref(), Some("storage_full"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn the_startup_holds_lift_is_counted_before_an_older_checked_lift() {
    let (rt, dir) = (rt(), tmp("rule_lift_boot_first"));
    let d = manager(&rt, &dir, &[crate::engine::STARTUP_HOLD, "wifi_only"]);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free: 2 GiB of room.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    // Wi-Fi only held it when the app closed; it is older than the one the hold paused.
    put(&d, "dl_big", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB);
        r.added_at = 1;
    });
    // Running when the app closed: the hold's lift puts it back with no check.
    put(&d, "dl_boot", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some(crate::engine::STARTUP_HOLD.into());
        r.size = Some(3 * GIB / 2);
        r.added_at = 2;
    });
    // Keep the one worker busy so the downloads let go cannot run (and fail) before the checks.
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    // Kotlin's first pass finds Wi-Fi and lifts the hold: both lift in one pass. 1 GiB fits alone, not next to 1.5.
    d.set_blocked(&[]);
    assert!(!matches!(d.state_of("dl_boot"), Some(State::Paused(_))));
    assert_eq!(d.state_of("dl_big"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_big").as_deref(), Some("storage_full"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_storage_held_download_keeps_its_hold_through_the_startup_hold() {
    let (rt, dir) = (rt(), tmp("storage_startup"));
    // A new engine: every restored download waits under the startup hold until Kotlin's first pass.
    let d = manager(&rt, &dir, &[crate::engine::STARTUP_HOLD]);
    // Room for it while the hold is on: 10 GiB free on a 64 GiB volume.
    *d.space_test.lock() = Some(Space { free: 10 * GIB, total: 64 * GIB });
    // The one that was writing when the app closed: the hold pauses it too, and its lift puts it back first.
    put(&d, "dl_w", State::Resolving, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_s", State::Paused(PauseReason::Storage), |r| {
        r.paused_tag = Some("storage_full".into());
        r.size = Some(GIB);
        r.added_at = 1;
    });
    // Keep the one worker busy so the downloads let go cannot run (and fail) before the checks.
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    // Kotlin's first pass sends no rule: only the startup hold is left. The hold stays Storage full, not `startup`.
    d.set_blocked(&tags(&[crate::engine::STARTUP_HOLD]));
    assert_eq!(d.state_of("dl_s"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_s").as_deref(), Some("storage_full"));
    // Space went meanwhile: 3 GiB free, 0.5 GiB of room next to the writer. The hold lifts and the clear is checked.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_s"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_s").as_deref(), Some("storage_full"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_download_under_the_startup_hold_counts_as_a_writer() {
    let (rt, dir) = (rt(), tmp("startup_writer"));
    let d = manager(&rt, &dir, &[crate::engine::STARTUP_HOLD]);
    put(&d, "dl_boot", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some(crate::engine::STARTUP_HOLD.into());
        r.size = Some(GIB);
    });
    put(&d, "dl_wifi", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB);
    });
    let need: u64 = d.writer_rows(None).iter().map(|row| row.remaining).sum();
    assert_eq!(need, GIB, "the hold's lift starts it with no check; a rule's lift is checked itself");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_lift_that_another_rule_still_holds_is_not_checked() {
    let (rt, dir) = (rt(), tmp("rule_lift_held"));
    let d = manager(&rt, &dir, &["wifi_only", "schedule"]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_w", State::Resolving, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_big", State::Paused(PauseReason::Network), |r| {
        r.paused_tag = Some("wifi_only".into());
        r.size = Some(GIB);
    });
    // Wi-Fi is back but the schedule still holds it: it writes nothing, so it is not held as Storage full.
    d.set_blocked(&tags(&["schedule"]));
    assert_eq!(d.state_of("dl_big"), Some(State::Paused(PauseReason::Schedule)));
    assert_eq!(tag_of(&d, "dl_big").as_deref(), Some("schedule"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_lift_into_the_queue_past_the_slots_is_checked_but_not_counted() {
    let (rt, dir) = (rt(), tmp("rule_lift_queue"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    d.max_active.store(1, Ordering::Relaxed);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free and 1 GiB being written in the one slot: 1 GiB of room is left.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_w", State::Downloading, |r| r.size = Some(GIB));
    // A live task, so the pass doesn't take the writer for one that died.
    let task = rt.spawn(async { tokio::time::sleep(Duration::from_secs(60)).await });
    d.inner.lock().live.get_mut("dl_w").unwrap().task = Some(task);
    for (id, size, at) in [("dl_a", 3 * GIB / 4, 1), ("dl_b", 3 * GIB / 4, 2), ("dl_c", 3 * GIB / 2, 3)] {
        put(&d, id, State::Paused(PauseReason::Network), |r| {
            r.paused_tag = Some("wifi_only".into());
            r.size = Some(size);
            r.added_at = at;
        });
    }
    d.set_blocked(&[]);
    // a and b each fit next to the writer and wait past the slot limit, writing nothing, so b doesn't count a.
    assert_eq!(d.state_of("dl_a"), Some(State::Queued));
    assert_eq!(d.state_of("dl_b"), Some(State::Queued));
    // c is checked all the same: it doesn't fit, so it is held.
    assert_eq!(d.state_of("dl_c"), Some(State::Paused(PauseReason::Storage)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_retry_is_admitted_like_a_resume() {
    let (rt, dir) = (rt(), tmp("retry_room"));
    let d = manager(&rt, &dir, &[]);
    // 64 GiB volume: reserve 1 GiB. 3 GiB free and 1.5 GiB being written: 0.5 GiB of room is left.
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_w", State::Downloading, |r| r.size = Some(3 * GIB / 2));
    put(&d, "dl_e", State::Error(DlError::Network), |r| r.size = Some(GIB));
    // The answer says so, and that the download alone would have fit: the app shows why it didn't start.
    assert_eq!(d.retry("dl_e").unwrap(), Admitted { held: true, for_others: true });
    assert_eq!(d.state_of("dl_e"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_e").as_deref(), Some("storage_full"));
    assert!(d.inner.lock().live.get("dl_e").map(|l| l.task.is_none()).unwrap_or(true), "nothing started");
    // With room it goes, as before.
    put(&d, "dl_f", State::Error(DlError::Network), |r| r.size = Some(GIB / 4));
    rt.spawn(async { std::thread::sleep(Duration::from_millis(400)) });
    d.retry("dl_f").unwrap();
    assert_eq!(d.state_of("dl_f"), Some(State::Resolving));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn startup_cannot_release_a_picked_download_onto_a_full_card() {
    let (rt, dir) = (rt(), tmp("picked_start"));
    let d = manager(&rt, &dir, &[crate::engine::STARTUP_HOLD]);
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    let root = dir.join("Staging/.picked/B").to_string_lossy().into_owned();
    put(&d, "dl_boot", State::Paused(PauseReason::Network), |r| {
        r.folder = root.clone();
        r.paused_tag = Some(crate::engine::STARTUP_HOLD.into());
        r.size = Some(GIB);
    });
    d.set_target_spaces((30 * GIB) as i64, HashMap::from([(root, 0)]));
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_boot"), Some(State::Paused(PauseReason::Storage)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn confirmed_link_uses_its_own_capacity_after_settings_changes() {
    let (rt, dir) = (rt(), tmp("confirmed_link_resume"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    let staging = dir.join("Staging");
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    put(&d, "dl_confirmed", State::Paused(PauseReason::User), |r| {
        r.delivery_tree = Some("tree-a".into());
        r.folder = staging.join("sorted").to_string_lossy().into_owned();
        r.size = Some(5 * GIB);
        r.held = 4 * GIB;
    });
    for (a, b, held) in [(1, 8, true), (8, 1, false)] {
        let snapshot = TargetSpaces {
            staging: Some(staging.clone()),
            free: HashMap::from([("download:tree-a".into(), a * GIB as i64)]),
            drives: HashMap::from([("download:tree-a".into(), "a".into()), (String::new(), "b".into())]),
            ..Default::default()
        };
        d.set_target_snapshot(b * GIB as i64, snapshot);
        assert_eq!(d.resume_admission("dl_confirmed"), Admitted { held, for_others: false }, "A={a}, B={b}");
    }
    d.set_target_free(8 * GIB as i64);
    assert!(d.resume_admission("dl_confirmed").held, "a missing binding cannot borrow B's space");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_queue_skips_full_default_and_gives_the_slot_to_a_confirmed_link() {
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let dir = tmp("staged_queue_full_default");
    let d = manager(&rt, &dir, &[]);
    d.max_active.store(1, Ordering::Relaxed);
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    d.set_target_snapshot(0, TargetSpaces {
        staging: Some(dir.clone()),
        free: HashMap::from([("download:tree-a".into(), (8 * GIB) as i64)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into()), (String::new(), "b".into())]),
        ..Default::default()
    });
    put(&d, "dl_default", State::Queued, |r| {
        r.size = Some(GIB);
        r.added_at = 1;
    });
    put(&d, "dl_confirmed", State::Queued, |r| {
        r.delivery_tree = Some("tree-a".into());
        r.size = Some(GIB);
        r.added_at = 2;
    });

    d.pump();

    assert_eq!(d.state_of("dl_default"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(d.state_of("dl_confirmed"), Some(State::Downloading));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn confirmed_link_rechecks_its_destination_on_restart_with_a_direct_default() {
    let (rt, dir) = (rt(), tmp("confirmed_link_restart"));
    let staging = dir.join("Staging");
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_confirmed", State::Downloading, |r| {
        r.delivery_tree = Some("tree-a".into());
        r.folder = staging.to_string_lossy().into_owned();
        r.url = "http://127.0.0.1:1/file".into();
        r.size = Some(5 * GIB);
    });
    assert!(d.save());
    drop(d);

    let d = Downloads::build(rt.handle().clone(), None, &dir, &dir.join("direct"), None, tags(&[crate::engine::STARTUP_HOLD]));
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    let snapshot = TargetSpaces {
        staging: Some(staging),
        free: HashMap::from([("download:tree-a".into(), GIB as i64)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into())]),
        ..Default::default()
    };
    d.set_target_snapshot(TARGET_NOT_STAGING, snapshot);
    assert_eq!(tag_of(&d, "dl_confirmed").as_deref(), Some(crate::engine::STARTUP_HOLD));
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_confirmed"), Some(State::Paused(PauseReason::Storage)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn confirmed_links_charge_active_and_unpublished_copy_debt_to_their_own_drive() {
    let (rt, dir) = (rt(), tmp("confirmed_link_debt"));
    let d = manager(&rt, &dir, &[]);
    let folder = dir.join("Staging");
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    put(&d, "dl_next", State::Paused(PauseReason::User), |r| {
        r.delivery_tree = Some("tree-a".into());
        r.folder = folder.to_string_lossy().into_owned();
        r.size = Some(5 * GIB);
    });
    for (state, tree, published, rejected, held) in [
        (State::Downloading, "tree-a2", false, false, true),
        (State::Downloading, "tree-b", false, false, false),
        (State::Downloading, "missing", false, false, false),
        (State::Finished, "tree-a2", false, false, true),
        (State::Finished, "tree-b", false, false, false),
        (State::Finished, "tree-a", false, true, false),
        (State::Finished, "tree-a", true, false, false),
    ] {
        let mut snapshot = TargetSpaces {
            staging: Some(folder.clone()),
            free: HashMap::from([("download:tree-a".into(), 6 * GIB as i64), ("download:tree-b".into(), 8 * GIB as i64)]),
            drives: HashMap::from([
                ("download:tree-a".into(), "a".into()),
                ("download:tree-a2".into(), "a".into()),
                ("download:tree-b".into(), "b".into()),
                (String::new(), "b".into()),
            ]),
            ..Default::default()
        };
        if published {
            snapshot.published.insert(format!("dl:dl_sibling|{}", folder.display()));
        }
        if rejected {
            snapshot.rejected.insert("dl:dl_sibling|download:tree-a".into());
        }
        d.set_target_snapshot(8 * GIB as i64, snapshot);
        put(&d, "dl_sibling", state, |r| {
            r.delivery_tree = Some(tree.into());
            r.folder = folder.to_string_lossy().into_owned();
            r.size = Some(2 * GIB);
            r.held = 2 * GIB;
        });
        assert_eq!(d.resume_admission("dl_next"), Admitted { held, for_others: held }, "{state:?} {tree} published={published} rejected={rejected}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

// The picked folder is written directly by now, but what was staged before still has to be copied there. Its own Resume has
// to find room for that copy, or it stops at the end with the phone full.
#[test]
fn a_staged_download_needs_room_for_its_copy_once_the_folder_is_written_directly() {
    let (rt, dir) = (rt(), tmp("staged_resume_after_direct"));
    let staging = dir.join("Staging");
    for (free, drive, figure, held) in [
        // On the phone: 1 GiB to download and 3 GiB to copy.
        (3, "internal", 3 * GIB as i64, true),
        (6, "internal", 6 * GIB as i64, false),
        // On a card only the copy counts there.
        (3, "0a1b-2c3d", 2 * GIB as i64, true),
        (3, "0a1b-2c3d", 5 * GIB as i64, false),
        (3, "0a1b-2c3d", TARGET_UNKNOWN, true),
        (3, "", TARGET_NOT_STAGING, false),
    ] {
        // The engine can have started before or after the folder became a direct one.
        for default in [staging.as_path(), Path::new("/storage/emulated/0/Torrents")] {
            let d = Downloads::build(rt.handle().clone(), None, &dir, default, None, tags(&[]));
            *d.space_test.lock() = Some(Space { free: free * GIB, total: 64 * GIB });
            let mut targets = TargetSpaces { staging: Some(staging.clone()), staging_free: Some(figure), ..Default::default() };
            if !drive.is_empty() {
                targets.drives.insert(String::new(), drive.into());
            }
            d.set_target_snapshot(TARGET_NOT_STAGING, targets);
            put(&d, "dl_staged", State::Paused(PauseReason::User), |r| {
                r.folder = staging.join("Films").to_string_lossy().into_owned();
                r.size = Some(3 * GIB);
                r.held = 2 * GIB;
            });
            assert_eq!(d.resume_admission("dl_staged").held, held, "{free} GiB, {drive} {figure}, {default:?}");
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn legacy_staged_writer_owes_a_copy_after_switching_to_direct_on_the_same_drive() {
    let (rt, dir) = (rt(), tmp("legacy_staged_debt"));
    let direct = Path::new("/storage/emulated/0/Download/Maglev");
    let staging = dir.join("Staging");
    let d = Downloads::build(rt.handle().clone(), None, &dir, direct, None, tags(&[]));
    *d.space_test.lock() = Some(Space { free: 7 * GIB, total: 64 * GIB });
    d.set_target_snapshot(TARGET_NOT_STAGING, TargetSpaces {
        staging: Some(staging.clone()),
        drives: HashMap::from([(String::new(), "internal".into())]),
        ..Default::default()
    });
    put(&d, "dl_legacy", State::Downloading, |r| {
        r.folder = staging.join("sorted").to_string_lossy().into_owned();
        r.size = Some(3 * GIB);
        r.held = 2 * GIB;
    });
    put(&d, "dl_direct", State::Paused(PauseReason::User), |r| {
        r.folder = direct.to_string_lossy().into_owned();
        r.size = Some(3 * GIB);
    });
    assert_eq!(d.resume_admission("dl_direct"), Admitted { held: true, for_others: true });
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn refreshed_confirmed_link_cannot_take_a_slot_on_a_full_destination() {
    // Observe synchronous slot admission before the transfer task can try the fixture URL.
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let dir = tmp("refreshed_confirmed_slot");
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    d.set_target_snapshot(8 * GIB as i64, TargetSpaces {
        free: HashMap::from([("download:tree-a".into(), 0)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into()), (String::new(), "b".into())]),
        ..Default::default()
    });
    put(&d, "dl_refreshed", State::NeedsLink, |r| {
        r.delivery_tree = Some("tree-a".into());
        r.size = Some(5 * GIB);
        r.held = 4 * GIB;
    });
    d.dispatch("dl_refreshed", Event::NewLink { matches: true });
    d.pump();
    assert_eq!(d.state_of("dl_refreshed"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(d.inner.lock().records["dl_refreshed"].held, 4 * GIB);
    d.set_blocked(&[crate::scheduler::TAG_STORAGE_FULL.into()]);
    d.set_target_snapshot(0, TargetSpaces {
        free: HashMap::from([("download:tree-a".into(), 8 * GIB as i64)]),
        drives: HashMap::from([("download:tree-a".into(), "a".into()), (String::new(), "b".into())]),
        ..Default::default()
    });
    assert_eq!(d.state_of("dl_refreshed"), Some(State::Paused(PauseReason::Storage)));
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_refreshed"), Some(State::Downloading));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_charges_card_for_complete_file_and_phone_for_remaining_bytes() {
    let (rt, dir) = (rt(), tmp("full_card_debt"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_partial", State::Paused(PauseReason::User), |r| {
        r.size = Some(50 * GIB);
        r.held = 49 * GIB;
        r.paused_tag = Some("user".into());
    });
    d.set_target_free((3 * GIB) as i64);
    assert!(d.resume("dl_partial").unwrap().held);
    d.set_target_free((50 * GIB) as i64);
    assert_eq!(d.state_of("dl_partial"), Some(State::Paused(PauseReason::Storage)));
    d.set_target_free((51 * GIB) as i64);
    assert_eq!(d.state_of("dl_partial"), Some(State::Paused(PauseReason::Network)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_counts_other_selections_only_on_their_card() {
    let (rt, dir) = (rt(), tmp("staged_others"));
    let d = manager(&rt, &dir, &[]);
    let root = dir.join("Staging/.picked/B");
    *d.space_test.lock() = Some(Space { free: 4 * GIB, total: 64 * GIB });
    d.set_target_spaces(-1, HashMap::from([(root.to_string_lossy().into_owned(), (52 * GIB) as i64)]));
    put(&d, "dl_writer", State::Downloading, |r| {
        r.folder = root.join("sorted").to_string_lossy().into_owned();
        r.size = Some(50 * GIB);
        r.held = 49 * GIB;
    });
    put(&d, "dl_other", State::Paused(PauseReason::User), |r| {
        r.folder = root.to_string_lossy().into_owned();
        r.size = Some(2 * GIB);
    });
    assert_eq!(d.resume_admission("dl_other"), Admitted { held: true, for_others: true });
    d.inner.lock().records.get_mut("dl_writer").unwrap().folder =
        dir.join("Staging/.picked/A").to_string_lossy().into_owned();
    assert_eq!(d.resume_admission("dl_other"), Admitted::GO);
    *d.space_test.lock() = Some(Space { free: 4 * GIB - 1, total: 64 * GIB });
    assert!(d.resume_admission("dl_other").for_others);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_shares_card_debt_between_roots_and_default() {
    let (rt, dir) = (rt(), tmp("shared_card"));
    let d = manager(&rt, &dir, &[]);
    let a = dir.join("Staging/.picked/A").to_string_lossy().into_owned();
    let b = dir.join("Staging/.picked/B").to_string_lossy().into_owned();
    *d.space_test.lock() = Some(Space { free: 4 * GIB, total: 64 * GIB });
    let free = (52 * GIB) as i64;
    let c = dir.join("Staging/.picked/C").to_string_lossy().into_owned();
    let snapshot = serde_json::from_value(serde_json::json!({
        "free": { (a.clone()): free, (b.clone()): free, (c.clone()): free },
        "drives": { (a.clone()): "card", (b.clone()): "card", (c.clone()): "other", "": "card" }
    })).unwrap();
    d.set_target_snapshot(free, snapshot);
    put(&d, "dl_first", State::Downloading, |r| {
        r.folder = a.clone();
        r.size = Some(50 * GIB);
        r.held = 49 * GIB;
    });
    put(&d, "dl_second", State::Paused(PauseReason::User), |r| {
        r.folder = b.clone();
        r.size = Some(2 * GIB);
    });
    let blocked = Admitted { held: true, for_others: true };
    assert_eq!(d.resume_admission("dl_second"), blocked);
    d.inner.lock().records.get_mut("dl_first").unwrap().folder = c;
    assert_eq!(d.resume_admission("dl_second"), Admitted::GO);
    d.inner.lock().records.get_mut("dl_first").unwrap().folder = dir.to_string_lossy().into_owned();
    assert_eq!(d.resume_admission("dl_second"), blocked);
    let direct = Writer { pending_drive: None, folder: "/storage/CARD/files".into(), remaining: GIB, total: 50 * GIB };
    assert_eq!(d.writer_debt(Path::new(&b), std::iter::once(&direct)), (0, GIB));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_reserves_unpublished_siblings_until_receipted() {
    let (rt, dir) = (rt(), tmp("pending_card"));
    let d = manager(&rt, &dir, &[]);
    let a = dir.join("Staging/.picked/A").to_string_lossy().into_owned();
    let b = dir.join("Staging/.picked/B").to_string_lossy().into_owned();
    let free = 51 * GIB;
    *d.space_test.lock() = Some(Space { free, total: 64 * GIB });
    put(&d, "dl_first", State::Finished, |r| {
        r.folder = a.clone();
        r.size = Some(2 * GIB);
        r.held = 2 * GIB;
    });
    put(&d, "dl_next", State::Paused(PauseReason::User), |r| r.folder = b.clone());
    for (drive, size) in [("card", 50 * GIB), ("internal", 25 * GIB)] {
        d.inner.lock().records.get_mut("dl_next").unwrap().size = Some(size);
        let check = |other: &str, published: Vec<String>, blocked: bool| {
            let snapshot = serde_json::from_value(serde_json::json!({
                "free": { (a.clone()): free, (b.clone()): free },
                "drives": { (a.clone()): other, (b.clone()): drive },
                "staging": dir.join("Staging"), "published": published
            })).unwrap();
            d.set_target_snapshot(-1, snapshot);
            assert_eq!(d.resume_admission("dl_next"), Admitted { held: blocked, for_others: blocked }, "{drive}");
        };
        check(drive, vec![], true);
        check("unrelated", vec![], false);
        check(drive, vec![format!("dl:dl_first|{b}")], true);
        check(drive, vec![format!("dl:dl_first|{a}")], false);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_reopened_torrent_owes_the_original_drive() {
    let (rt, dir) = (rt(), tmp("pending_torrent"));
    let d = manager(&rt, &dir, &[]);
    let folder = dir.join("Staging/album");
    let key = format!("torrent|{}", folder.display());
    let weak = Arc::downgrade(&d);
    d.set_torrent_writers(Box::new(move || {
        let drive = weak.upgrade().unwrap().pending_copy_drive("torrent", &folder, None);
        drive.into_iter().map(|drive| Writer {
            folder: folder.clone(), remaining: 0, total: 2 * GIB, pending_drive: Some(drive),
        }).collect()
    }));
    for published in [false, true] {
        let mut targets = TargetSpaces { staging: Some(dir.join("Staging")), ..Default::default() };
        targets.drives.insert(String::new(), "internal".into());
        if published {
            targets.published.insert(key.clone());
        } else {
            targets.reopened.insert(key.clone(), "card".into());
        }
        d.set_target_snapshot(-1, targets);
        assert_eq!(d.others_need(Path::new("/storage/CARD/files"), None, None), (if published { 0 } else { 2 * GIB }, 0));
        assert_eq!(d.others_need(Path::new("/data/files"), None, None), (0, 0));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn staged_resume_internal_copy_reserves_remaining_plus_complete_file() {
    let (rt, dir) = (rt(), tmp("same_phone"));
    let d = manager(&rt, &dir, &[]);
    for (gib, held) in [(51, true), (52, false)] {
        *d.space_test.lock() = Some(Space { free: gib * GIB, total: 64 * GIB });
        let drives = HashMap::from([(String::new(), "internal".to_owned())]);
        d.set_target_snapshot((gib * GIB) as i64, TargetSpaces { drives, ..Default::default() });
        assert_eq!(d.resume_at(&dir, Some(50 * GIB), 49 * GIB, (0, 0), false), Admitted { held, for_others: false });
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn picked_resume_uses_the_bound_card_even_outside_the_current_default() {
    let (rt, dir) = (rt(), tmp("picked_resume"));
    let d = Downloads::build(rt.handle().clone(), None, &dir, &dir.join("default"), None, tags(&["wifi_only"]));
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    let root = dir.join("Staging/.picked/B").to_string_lossy().into_owned();
    let nested = Path::new(&root).join("torrent");
    d.set_target_free((20 * GIB) as i64);
    assert_eq!(d.target_bytes(&nested).unwrap(), 0);
    d.set_target_spaces(-1, HashMap::from([(root.clone(), (GIB / 2) as i64)]));
    assert_eq!(d.target_bytes(&nested).unwrap(), GIB / 2);
    put(&d, "dl_card", State::Paused(PauseReason::User), |r| {
        r.folder = root.clone();
        r.paused_tag = Some("user".into());
        r.size = Some(GIB);
    });
    assert!(d.resume("dl_card").unwrap().held);
    d.set_target_spaces(-1, HashMap::from([(root.clone(), (10 * GIB) as i64)]));
    assert_eq!(d.state_of("dl_card"), Some(State::Paused(PauseReason::Network)));
    d.set_target_spaces(-1, HashMap::new());
    assert_eq!(d.target_bytes(&nested).unwrap(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_staging_figure_not_known_yet_holds_a_resume_until_it_comes() {
    let (rt, dir) = (rt(), tmp("target_unknown"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.size = Some(GIB);
    });
    // A new engine doesn't know yet whether Maglev stages: the download folder's own free space may not be the room.
    d.set_target_free(super::TARGET_UNKNOWN);
    assert!(d.resume("dl_a").unwrap().held);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    // Kotlin says it isn't staging: the pass that figure runs lets the held download go (Wi-Fi only then holds it).
    d.set_target_free(super::TARGET_NOT_STAGING);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    // A SAF target with too little room holds it again; one with room lets it go.
    d.pause("dl_a").unwrap();
    d.set_target_free((GIB / 2) as i64);
    assert!(d.resume("dl_a").unwrap().held);
    d.set_target_free((30 * GIB) as i64);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    let _ = std::fs::remove_dir_all(&dir);
}

// The SD card is pulled out: Kotlin can't measure the chosen folder. That is a missing folder, not a full phone, both for
// a download tied to that folder and for one that follows the default.
#[test]
fn a_missing_card_is_never_called_full_storage() {
    for tied in [true, false] {
        let (rt, dir) = (rt(), tmp("card_gone"));
        let d = manager(&rt, &dir, &["wifi_only"]);
        *d.space_test.lock() = Some(Space { free: 30 * GIB, total: 64 * GIB });
        put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
            r.paused_tag = Some("user".into());
            r.size = Some(GIB);
            r.delivery_tree = tied.then(|| "card".into());
        });
        let say = |free: i64| d.set_target_snapshot(if tied { super::TARGET_NOT_STAGING } else { free }, super::TargetSpaces {
            free: if tied && free >= 0 { [("download:card".to_string(), free)].into() } else { Default::default() },
            staging: Some(dir.join("Staging")),
            ..Default::default()
        });
        let tag = || d.update("dl_a", |r, _| r.paused_tag.clone()).flatten();
        say(super::TARGET_UNKNOWN);
        assert!(d.resume("dl_a").unwrap().held);
        assert_eq!(tag().as_deref(), Some("storage_unavailable"), "tied={tied}");
        // The card is back but full, then has room.
        say((GIB / 2) as i64);
        assert_eq!(tag().as_deref(), Some("storage_full"), "tied={tied}");
        say(super::TARGET_UNKNOWN);
        assert_eq!(tag().as_deref(), Some("storage_unavailable"), "tied={tied}");
        say((30 * GIB) as i64);
        assert_eq!(tag().as_deref(), Some("wifi_only"), "tied={tied}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn a_resume_with_the_reserve_left_over_goes_on() {
    let (rt, dir) = (rt(), tmp("resume_room"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.size = Some(GIB);
    });
    d.resume("dl_a").unwrap();
    // Past the space check: only the Wi-Fi rule holds it now.
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Network)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn while_the_guard_holds_a_resume_needs_the_guard_release_level() {
    let (rt, dir) = (rt(), tmp("resume_guard"));
    let d = manager(&rt, &dir, &["storage_full"]);
    // 16 GiB volume: reserve 500 MiB, the guard lets go at 700 MiB. 600 MiB would be left.
    *d.space_test.lock() = Some(Space { free: 1000 * MIB, total: 16 * GIB });
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.size = Some(400 * MIB);
    });
    assert!(d.resume_admission("dl_a").held);
    d.set_blocked(&[]);
    assert!(!d.resume_admission("dl_a").held);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn pause_all_holds_a_probing_download_and_a_governance_paused_one() {
    let (rt, dir) = (rt(), tmp("pauseall"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_probe", State::Resolving, |r| r.start_paused = true);
    put(&d, "dl_gov", State::Paused(PauseReason::Network), |r| r.paused_tag = Some("wifi_only".into()));
    d.pause("dl_probe").unwrap();
    d.pause("dl_gov").unwrap();
    for id in ["dl_probe", "dl_gov"] {
        assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::User)), "{id}");
        assert_eq!(tag_of(&d, id).as_deref(), Some("user"));
    }
    // The block clears: the user pause stays.
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_gov"), Some(State::Paused(PauseReason::User)));
    assert_eq!(d.state_of("dl_probe"), Some(State::Paused(PauseReason::User)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn resume_during_the_first_link_check_takes_the_start_paused_hold_away() {
    let (rt, dir) = (rt(), tmp("resume_probing"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_probe", State::Resolving, |r| r.start_paused = true);
    assert!(d.resume("dl_probe").unwrap().started);
    assert_eq!(d.update("dl_probe", |r, _| r.start_paused), Some(false));
    assert!(!d.resume("dl_probe").unwrap().started);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn resume_reports_only_admission_and_keeps_storage_holds_retryable() {
    let (rt, dir) = (rt(), tmp("resume_receipt"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_failed", State::Error(DlError::Permission), |_| {});
    put(&d, "dl_waiting", State::NeedsLink, |r| r.resume_paused = true);
    put(&d, "dl_finished", State::Finished, |_| {});
    put(&d, "dl_choice", State::Paused(PauseReason::User), |r| {
        r.existing = Some(crate::http_dl::existing::Existing {
            kind: crate::http_dl::existing::Kind::Finished,
            own: false,
            checked: false,
            size: None,
            height: None,
            duration_secs: None,
            tracks: vec![],
        });
    });
    for id in ["dl_failed", "dl_waiting", "dl_finished", "dl_choice"] {
        let receipt = serde_json::to_value(d.resume(id).unwrap()).unwrap();
        assert!(receipt.get("started").is_none(), "{id}");
        assert_eq!(receipt["held"], false, "{id}");
    }
    assert_eq!(d.resume("dl_removed").unwrap_err().code, ErrorCode::NotFound);

    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_held", State::Paused(PauseReason::User), |r| r.size = Some(3 * GIB));
    let receipt = serde_json::to_value(d.resume("dl_held").unwrap()).unwrap();
    assert_eq!(receipt["held"], true);
    assert!(receipt.get("started").is_none());

    *d.space_test.lock() = Some(Space { free: 10 * GIB, total: 64 * GIB });
    put(&d, "dl_paused", State::Paused(PauseReason::User), |_| {});
    let receipt = serde_json::to_value(d.resume("dl_paused").unwrap()).unwrap();
    assert_eq!(receipt["held"], false);
    assert_eq!(receipt["started"], true);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn snapshot_carries_the_download_limit_and_it_survives_a_restart() {
    let (rt, dir) = (rt(), tmp("limit_snap"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Paused(PauseReason::User), |r| r.paused_tag = Some("user".into()));
    put(&d, "dl_b", State::Paused(PauseReason::User), |r| {
        r.paused_tag = Some("user".into());
        r.added_at = 1;
    });
    // No limit is 0, never a made-up value.
    assert_eq!(d.snapshots()[0]["down_limit_bps"], 0);
    d.set_limits("dl_b", r#"{"down_limit_bps":250000}"#).unwrap();
    let snap = d.snapshots();
    let b = snap.iter().find(|s| s["id"] == "dl_b").unwrap();
    assert_eq!(b["down_limit_bps"], 250_000);
    let a = snap.iter().find(|s| s["id"] == "dl_a").unwrap();
    assert_eq!(a["down_limit_bps"], 0);
    // A new manager on the same folder reads the saved list.
    drop(d);
    let d2 = manager(&rt, &dir, &[]);
    let snap = d2.snapshots();
    let b = snap.iter().find(|s| s["id"] == "dl_b").unwrap();
    assert_eq!(b["down_limit_bps"], 250_000);
    let _ = std::fs::remove_dir_all(&dir);
}

// A secret link must reach no file, snapshot or saved list: only its host does.
#[test]
fn a_secret_link_never_reaches_the_sidecar_the_saved_list_or_the_snapshot() {
    let (rt, dir) = (rt(), tmp("secret_sinks"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_s", State::Paused(PauseReason::User), |r| {
        r.url = "https://cdn.test/dl/PATHSECRET/f.bin?k=QUERYSECRET".into();
        r.final_url = Some("https://edge.test/dl/PATHSECRET2/f.bin".into());
        r.secret_link = true;
        r.paused_tag = Some("user".into());
        r.name = "f.bin".into();
        r.resumable = true;
        r.validator = Some("\"v\"".into());
        r.size = Some(1000);
        r.held = 100;
        r.debrid_job_id = Some("dj_1".into());
        r.file_key = Some("f.bin".into());
    });
    let rec = d.inner.lock().records["dl_s"].clone();
    let at = stopped_at(&rec, &Live::default()).unwrap();
    stop_sidecar(&rec, &at, None).unwrap().save(&sidecar_path(&d.default_dir, "f.bin")).unwrap();
    let side = std::fs::read_to_string(sidecar_path(&d.default_dir, "f.bin")).unwrap();
    d.save();
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    let snap = d.snapshots()[0].to_string();
    for (what, text) in [("sidecar", &side), ("saved list", &saved), ("snapshot", &snap)] {
        assert!(!text.contains("PATHSECRET") && !text.contains("QUERYSECRET"), "{what}: {text}");
    }
    assert!(side.contains("https://cdn.test") || side.contains("https://edge.test"));
    assert_eq!(d.snapshots()[0]["url_display"], "https://cdn.test");
    let _ = std::fs::remove_dir_all(&dir);
}

// After a restart a secret download waits for a fresh link, and one the user had paused stays paused.
#[test]
fn a_paused_secret_download_asks_for_a_fresh_link_and_stays_paused_after_a_restart() {
    let (rt, dir) = (rt(), tmp("secret_pause"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_p", State::Paused(PauseReason::User), |r| {
        r.secret_link = true;
        r.paused_tag = Some("user".into());
        r.debrid_job_id = Some("dj_1".into());
    });
    put(&d, "dl_q", State::Queued, |r| {
        r.secret_link = true;
        r.debrid_job_id = Some("dj_1".into());
    });
    // A video-site read's link (signed, with the read's cookies) that Stop Maglev paused: the app reads its page again as
    // soon as it opens, and the fresh link must not start it.
    let video = |r: &mut DlRecord| {
        r.needs_login = true;
        r.from_read = true;
        r.page_url = Some("https://www.youtube.com/watch?v=a".into());
    };
    put(&d, "dl_v", State::Paused(PauseReason::User), |r| {
        video(r);
        r.paused_tag = Some("user".into());
    });
    put(&d, "dl_w", State::Downloading, video);
    put(&d, "dl_x", State::Paused(PauseReason::User), |r| {
        video(r);
        r.paused_tag = Some("user".into());
    });
    d.save();
    drop(d);
    let d1 = manager(&rt, &dir, &[]);
    let mark = |d: &Arc<Downloads>, id: &str| d.inner.lock().records.get(id).unwrap().resume_paused;
    assert!(mark(&d1, "dl_v") && !mark(&d1, "dl_w"));
    // The pause survives a second restart before the link comes.
    drop(d1);
    let d2 = manager(&rt, &dir, &[]);
    for id in ["dl_p", "dl_q", "dl_v", "dl_w", "dl_x"] {
        assert_eq!(d2.state_of(id), Some(State::NeedsLink), "{id}");
    }
    let code = |id: &str| d2.snapshots().into_iter().find(|s| s["id"] == id).unwrap()["error"]["code"].clone();
    assert_eq!(code("dl_v"), "LINK_EXPIRED");
    assert!(mark(&d2, "dl_v"), "the mark is saved");
    assert!(mark(&d2, "dl_p") && mark(&d2, "dl_x") && !mark(&d2, "dl_q"));
    // A pause while it waits (Stop Maglev's pause owed from a stop that couldn't pause) is that same saved mark.
    d2.pause("dl_w").unwrap();
    assert_eq!(d2.state_of("dl_w"), Some(State::NeedsLink));
    drop(d2);
    let d3 = manager(&rt, &dir, &[]);
    assert!(mark(&d3, "dl_w"), "a pause while it waits is saved");
    // Taking the link through `refresh_url`: relink_tests.rs, `a_download_paused_before_the_restart_*`.
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_child_is_found_by_its_debrid_job_id() {
    let (rt, dir) = (rt(), tmp("child_lookup"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_1", State::NeedsLink, |r| {
        r.debrid_job_id = Some("dj_1".into());
        r.file_key = Some("a.mkv".into());
    });
    put(&d, "dl_2", State::Queued, |r| r.debrid_job_id = Some("dj_2".into()));
    put(&d, "dl_3", State::Queued, |_| {});
    let children = d.debrid_children("dj_1");
    assert_eq!(children.len(), 1);
    assert_eq!(children[0].download_id, "dl_1");
    assert_eq!(children[0].file_key, "a.mkv");
    assert!(d.debrid_children("dj_9").is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_child_whose_job_is_gone_becomes_an_ordinary_download() {
    let (rt, dir) = (rt(), tmp("child_release"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_1", State::NeedsLink, |r| {
        r.debrid_job_id = Some("dj_1".into());
        r.file_key = Some("a.mkv".into());
        r.secret_link = true;
    });
    put(&d, "dl_2", State::Queued, |r| r.debrid_job_id = Some("dj_2".into()));
    assert_eq!(d.release_debrid_children(&|j| j == "dj_2"), 1);
    assert!(d.debrid_children("dj_1").is_empty());
    assert_eq!(d.debrid_children("dj_2").len(), 1);
    let rec = d.inner.lock().records.get("dl_1").cloned().unwrap();
    assert!(rec.debrid_job_id.is_none() && rec.file_key.is_none());
    assert!(rec.secret_link, "the link stays secret");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_missing_folder_pauses_with_the_storage_unavailable_tag() {
    let (rt, dir) = (rt(), tmp("storage"));
    let d = manager(&rt, &dir, &["storage_unavailable"]);
    put(&d, "dl_a", State::Queued, |_| {});
    d.govern();
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("storage_unavailable"));
    let snap = d.snapshots();
    assert_eq!(snap[0]["paused_by"], "storage_unavailable");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_brings_back_a_start_paused_download_paused() {
    let (rt, dir) = (rt(), tmp("restore"));
    let mk = |id: &str, state: State, start_paused: bool| DlRecord {
        id: id.into(),
        url: format!("https://x.test/{id}.bin"),
        state,
        start_paused,
        folder: dir.to_string_lossy().into_owned(),
        ..DlRecord::default()
    };
    let file = StoreFile {
        version: 1,
        downloads: vec![
            mk("dl_sp", State::Resolving, true),
            mk("dl_q", State::Queued, false),
            mk("dl_dl", State::Downloading, false),
        ],
    };
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(d.state_of("dl_sp"), Some(State::Paused(PauseReason::User)));
    assert_eq!(tag_of(&d, "dl_sp").as_deref(), Some("user"));
    assert_eq!(d.state_of("dl_q"), Some(State::Queued));
    assert_eq!(d.state_of("dl_dl"), Some(State::Queued));
    // The flag is spent: the next save no longer carries it.
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    assert!(saved.contains("\"start_paused\":false"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_keeps_the_hold_of_an_item_whose_first_check_failed() {
    let (rt, dir) = (rt(), tmp("restore_failed_check"));
    let mk = |id: &str, state: State| DlRecord {
        id: id.into(),
        url: format!("https://x.test/{id}.bin"),
        state,
        start_paused: true,
        folder: dir.to_string_lossy().into_owned(),
        ..DlRecord::default()
    };
    let file = StoreFile {
        version: 1,
        downloads: vec![mk("dl_err", State::Error(DlError::Network)), mk("dl_chk", State::Resolving)],
    };
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
    let d = manager(&rt, &dir, &[]);
    // The check that failed must still end paused when it runs again.
    assert_eq!(d.state_of("dl_err"), Some(State::Error(DlError::Network)));
    assert_eq!(d.update("dl_err", |r, _| r.start_paused), Some(true));
    // One that was still being checked is paused by you, and its hold is spent.
    assert_eq!(d.state_of("dl_chk"), Some(State::Paused(PauseReason::User)));
    assert_eq!(d.update("dl_chk", |r, _| r.start_paused), Some(false));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_download_added_to_the_queue_is_saved_as_queued_until_it_is_started() {
    let (rt, dir) = (rt(), tmp("added_queued"));
    // Wi-Fi only without Wi-Fi: nothing is asked of the network.
    let blocked = ["wifi_only"];
    let d = manager(&rt, &dir, &blocked);
    let queued = d.add("https://x.test/a.bin", r#"{"paused":true,"queued":true}"#).unwrap().id;
    let paused = d.add("https://x.test/b.bin", r#"{"paused":true}"#).unwrap().id;
    let shown = |d: &Arc<Downloads>, id: &str| {
        d.snapshots().into_iter().find(|r| r["id"] == id).map(|r| r["added_queued"] == true)
    };
    drop(d);
    // Maglev was closed right after the add, before Android wrote its own mark.
    let d = manager(&rt, &dir, &blocked);
    assert_eq!(d.state_of(&queued), Some(State::Paused(PauseReason::User)));
    assert_eq!(shown(&d, &queued), Some(true));
    assert_eq!(shown(&d, &paused), Some(false), "a plain paused add is not one");
    d.resume(&queued).unwrap();
    assert_eq!(shown(&d, &queued), Some(false));
    drop(d);
    let d = manager(&rt, &dir, &blocked);
    assert_eq!(shown(&d, &queued), Some(false), "a start by hand is for good");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_rule_during_the_first_check_pauses_by_you_and_drops_the_hold() {
    let (rt, dir) = (rt(), tmp("rule_first_check"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_probe", State::Resolving, |r| r.start_paused = true);
    put(&d, "dl_plain", State::Resolving, |_| {});
    d.govern();
    assert_eq!(d.state_of("dl_probe"), Some(State::Paused(PauseReason::User)));
    assert_eq!(tag_of(&d, "dl_probe").as_deref(), Some("user"));
    assert_eq!(d.update("dl_probe", |r, _| r.start_paused), Some(false));
    // An item nobody asked to wait is paused for the rule as before.
    assert_eq!(d.state_of("dl_plain"), Some(State::Paused(PauseReason::Network)));
    // The rule clears: only the plain one goes on.
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_probe"), Some(State::Paused(PauseReason::User)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_retry_held_by_a_rule_or_by_room_pauses_by_you_and_drops_the_hold() {
    let (rt, dir) = (rt(), tmp("retry_held"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_rule", State::Error(DlError::Network), |r| r.start_paused = true);
    put(&d, "dl_plain", State::Error(DlError::Network), |_| {});
    d.retry("dl_rule").unwrap();
    d.retry("dl_plain").unwrap();
    assert_eq!(d.state_of("dl_rule"), Some(State::Paused(PauseReason::User)));
    assert_eq!(tag_of(&d, "dl_rule").as_deref(), Some("user"));
    assert_eq!(d.update("dl_rule", |r, _| r.start_paused), Some(false));
    assert_eq!(d.state_of("dl_plain"), Some(State::Paused(PauseReason::Network)));
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_rule"), Some(State::Paused(PauseReason::User)));

    // No room: the same, for the storage hold.
    drop(d);
    let dir = tmp("retry_room_hold");
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
    put(&d, "dl_room", State::Error(DlError::Network), |r| {
        r.start_paused = true;
        r.size = Some(3 * GIB);
    });
    put(&d, "dl_room_auto", State::Error(DlError::Network), |r| {
        r.start_paused = true;
        r.size = Some(3 * GIB);
    });
    // Maglev's own retry: nobody asked this one to start, so it stays paused by you.
    d.retry_auto("dl_room_auto").unwrap();
    assert_eq!(d.state_of("dl_room_auto"), Some(State::Paused(PauseReason::User)));
    assert_eq!(d.update("dl_room_auto", |r, _| r.start_paused), Some(false));
    // A tap on Try again is the person's own start: held as Storage full, so it starts once the room is back, and the
    // answer says held because Kotlin won't resume it a second time.
    assert!(d.retry("dl_room").unwrap().held);
    assert_eq!(d.state_of("dl_room"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(tag_of(&d, "dl_room").as_deref(), Some("storage_full"));
    assert_eq!(d.update("dl_room", |r, _| r.start_paused), Some(false));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_pause_drops_the_hold_in_the_same_step() {
    let (rt, dir) = (rt(), tmp("pause_hold"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_probe", State::Resolving, |r| r.start_paused = true);
    d.pause("dl_probe").unwrap();
    assert_eq!(d.state_of("dl_probe"), Some(State::Paused(PauseReason::User)));
    assert_eq!(d.update("dl_probe", |r, _| r.start_paused), Some(false));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_keeps_good_entries_and_a_copy_of_a_damaged_file() {
    let (rt, dir) = (rt(), tmp("damaged"));
    let good = serde_json::to_value(DlRecord { id: "dl_ok".into(), state: State::Queued, ..DlRecord::default() }).unwrap();
    let file = json!({ "version": 1, "downloads": [ good, { "id": "dl_bad", "state": "Nope" } ] });
    std::fs::write(dir.join(STORE_FILE), file.to_string()).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(d.state_of("dl_ok"), Some(State::Queued));
    assert_eq!(d.state_of("dl_bad"), None);
    let copies: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("maglev-downloads.corrupt-"))
        .collect();
    assert_eq!(copies.len(), 1);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_sends_a_download_that_needs_a_login_to_needs_link() {
    let (rt, dir) = (rt(), tmp("login"));
    let rec = DlRecord { id: "dl_a".into(), state: State::Downloading, needs_login: true, ..DlRecord::default() };
    // Already waiting because a resume got a web page back: it stays an expired link.
    let expired = DlRecord {
        id: "dl_b".into(),
        state: State::NeedsLink,
        needs_login: true,
        error: Some(needs_link_info(None, true, false, false, true)),
        ..DlRecord::default()
    };
    std::fs::write(
        dir.join(STORE_FILE),
        serde_json::to_vec(&StoreFile { version: 1, downloads: vec![rec, expired] }).unwrap(),
    )
    .unwrap();
    let d = manager(&rt, &dir, &[]);
    assert_eq!(d.state_of("dl_a"), Some(State::NeedsLink));
    assert_eq!(d.state_of("dl_b"), Some(State::NeedsLink));
    let snap = d.snapshots();
    let code = |id: &str| snap.iter().find(|s| s["id"] == id).unwrap()["error"]["code"].clone();
    assert_eq!(code("dl_a"), "AUTH_REQUIRED");
    assert_eq!(code("dl_b"), "LINK_EXPIRED");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_gives_a_kept_link_back_and_waits_for_one_it_cannot_give() {
    // A TorBox direct link: the token is the only secret, so the phone's encrypted store keeps the whole link and Kotlin
    // hands it back before the start. The list on disk holds the path only.
    let (rt, dir) = (rt(), tmp("kept-links"));
    let rec = |id: &str, url: &str, state| DlRecord {
        id: id.into(),
        url: url.into(),
        state,
        needs_login: true,
        keep_link: true,
        ..DlRecord::default()
    };
    let downloads = vec![
        // Paused by you, link kept: it comes back paused on its whole link.
        rec("dl_k1", "https://cdn.test/a.bin", State::Paused(PauseReason::User)),
        // Running, no link in the store (Maglev closed before Kotlin wrote it, or the Keystore key is gone).
        rec("dl_k2", "https://cdn.test/b.bin", State::Downloading),
        // The store holds a link to another path (one this download had before): never taken.
        rec("dl_k3", "https://cdn.test/c.bin", State::Downloading),
        // A link with a cookie is never kept, whatever the store holds.
        DlRecord { keep_link: false, ..rec("dl_k4", "https://cdn.test/d.bin", State::Downloading) },
    ];
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&StoreFile { version: 1, downloads }).unwrap()).unwrap();
    let links: HashMap<String, String> = [
        ("dl_k1", "https://cdn.test/a.bin?token=SECRET1"),
        ("dl_k3", "https://cdn.test/other.bin?token=SECRET3"),
        ("dl_k4", "https://cdn.test/d.bin?token=SECRET4"),
        ("dl_gone", "https://cdn.test/e.bin?token=SECRET5"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .collect();
    set_kept_links(&dir, links);
    let d = manager(&rt, &dir, &[]);
    assert_eq!(d.state_of("dl_k1"), Some(State::Paused(PauseReason::User)));
    let snap = d.snapshots();
    let row = |id: &str| snap.iter().find(|s| s["id"] == id).unwrap().clone();
    assert!(row("dl_k1")["error"].is_null());
    assert_eq!(row("dl_k1")["link_not_kept"], false);
    for id in ["dl_k2", "dl_k3"] {
        assert_eq!(d.state_of(id), Some(State::NeedsLink), "{id}");
        assert_eq!(row(id)["error"]["code"], "LINK_EXPIRED", "{id}");
        assert_eq!(row(id)["error"]["message"], "Paste the link again to continue.", "{id}");
        assert_eq!(row(id)["link_not_kept"], true, "{id}");
    }
    assert_eq!(row("dl_k4")["error"]["code"], "AUTH_REQUIRED");
    assert_eq!(row("dl_k4")["link_not_kept"], false);
    // Kotlin's next read: only the link that came back, for the store to keep; nothing left over for the others.
    let first = d.kept_links_since(-1);
    assert_eq!(first["links"], json!({ "dl_k1": "https://cdn.test/a.bin?token=SECRET1" }));
    assert!(d.kept_links_since(first["gen"].as_i64().unwrap()).get("links").is_none(), "unchanged: no links sent");
    // The two that wait: Kotlin keeps what it holds for them (a link the Keystore failed to open for a moment).
    assert_eq!(first["waiting"], json!(["dl_k2", "dl_k3"]));
    // Given back later, a kept link fits only its own wait and its own path; anything else changes nothing.
    let kept = r#"{"kept_link":true}"#;
    for (id, url) in [("dl_k3", "https://cdn.test/other.bin?token=SECRET3"), ("dl_k1", "https://cdn.test/a.bin?token=SECRET1")] {
        let e = rt.block_on(d.refresh_url(id, url, kept)).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidState, "{id}");
    }
    assert_eq!(d.state_of("dl_k3"), Some(State::NeedsLink));
    // The list never holds a token; the restore took every handed link out of memory.
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    assert!(!saved.contains("SECRET") && !saved.contains("token="), "{saved}");
    assert!(super::manager::take_kept_links(&dir).is_empty());
    // Removing it changes the set Kotlin reads next: the store then drops the link.
    d.remove("dl_k1", false).unwrap();
    let after = d.kept_links_since(first["gen"].as_i64().unwrap());
    assert_eq!(after["links"], json!({}));
    // Which links the phone may keep whole: the query is the only secret.
    let plain = |url: &str| DlRecord { url: url.into(), ..DlRecord::default() };
    assert!(keeps_whole_link(&plain("https://torbox.test/dl/1?token=abc"), false));
    assert!(!keeps_whole_link(&plain("https://torbox.test/dl/1?token=abc"), true), "a cookie or a sign-in");
    assert!(!keeps_whole_link(&plain("https://torbox.test/dl/1"), false), "no secret to keep");
    assert!(!keeps_whole_link(&DlRecord { secret_link: true, ..plain("https://torbox.test/dl/1?token=abc") }, false));
    assert!(!keeps_whole_link(&DlRecord { from_read: true, ..plain("https://v.test/x?sig=1") }, false));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn restore_sends_a_video_site_download_to_needs_link_as_an_expired_link() {
    // A TikTok link: signed, and fetched with the read's cookies, which a restart loses. Also a record an older build
    // saved as "Needs sign-in" while it waited: it loads as an expired link the app refreshes from its page.
    let (rt, dir) = (rt(), tmp("read-login"));
    // A joined pair (video and sound, `mux_needed`) still downloading lost the same secrets and waits the same way; one
    // whose parts are all on disk only waits for the join, which fetches nothing.
    let rec = |id: &str, state, mux_needed| DlRecord {
        id: id.into(),
        state,
        needs_login: true,
        from_read: true,
        mux_needed,
        page_url: Some("https://www.tiktok.com/@a/video/1".into()),
        ..DlRecord::default()
    };
    let downloads = vec![
        rec("dl_a", State::Downloading, false),
        rec("dl_b", State::NeedsLink, false),
        rec("dl_c", State::Downloading, true),
        rec("dl_d", State::Verifying, true),
    ];
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&StoreFile { version: 1, downloads }).unwrap()).unwrap();
    let d = manager(&rt, &dir, &[]);
    for id in ["dl_a", "dl_b", "dl_c"] {
        assert_eq!(d.state_of(id), Some(State::NeedsLink), "{id}");
        let snap = d.snapshots();
        let s = snap.iter().find(|s| s["id"] == id).unwrap();
        assert_eq!(s["error"]["code"], "LINK_EXPIRED", "{id}");
        assert_eq!(s["error"]["message"], "This link expired. It needs a fresh one to continue.", "{id}");
    }
    assert_eq!(d.state_of("dl_d"), Some(State::Verifying));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_late_flush_cannot_bring_back_a_removed_sidecar() {
    let dir = tmp("flush");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, tags(&["wifi_only"]));
    std::fs::write(dir.join("a.bin.part"), b"downloaded").unwrap();
    let file = File::open(dir.join("a.bin.part")).unwrap();
    // The row that made the part: Remove deletes only a file the row can show is its own.
    let identity = publication::identity(&file).unwrap();
    let own = |r: &mut DlRecord| {
        r.name = "a.bin".into();
        r.size = Some(10);
        r.validator = Some("\"e\"".into());
        r.part_identity = Some(identity);
        r.part_created = true;
    };
    put(&d, "dl_a", State::Paused(PauseReason::User), own);
    let side_path = sidecar_path(&dir, "a.bin");
    let mut sc = Sidecar::new("https://x.test/a.bin", "a.bin", Some(10), Some("\"e\"".into()));
    // Present: written.
    d.flush_side("dl_a", &mut sc, &side_path, &file, 5, true);
    assert!(side_path.exists());
    // Removed with the file kept: the record stays beside the part, so adding the link again can continue.
    d.remove("dl_a", false).unwrap();
    assert!(side_path.exists());
    // Removed with the file (the sidecar goes with it), then a late flush: nothing comes back.
    put(&d, "dl_a", State::Paused(PauseReason::User), own);
    d.remove("dl_a", true).unwrap();
    assert!(!dir.join("a.bin.part").exists());
    assert!(!side_path.exists());
    d.flush_side("dl_a", &mut sc, &side_path, &file, 7, true);
    assert!(!side_path.exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn cancel_from_a_notice_keeps_a_finished_file_and_removes_an_unfinished_one() {
    let dir = tmp("cancel");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, tags(&[]));
    put(&d, "dl_done", State::Finished, |r| r.name = "done.bin".into());
    put(&d, "dl_part", State::Paused(PauseReason::User), |r| r.name = "part.bin".into());
    let err = d.cancel_unfinished("dl_done").unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidState);
    assert_eq!(d.state_of("dl_done"), Some(State::Finished));
    d.cancel_unfinished("dl_part").unwrap();
    assert_eq!(d.state_of("dl_part"), None);
    assert_eq!(d.cancel_unfinished("dl_gone").unwrap_err().code, ErrorCode::NotFound);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_new_download_pauses_for_the_top_tag_not_the_first() {
    let (rt, dir) = (rt(), tmp("addtop"));
    let d = manager(&rt, &dir, &["offline", "wifi_only"]);
    let added = d.add("https://x.test/a.bin", "").unwrap();
    assert_eq!(d.state_of(&added.id), Some(State::Paused(PauseReason::Network)));
    assert_eq!(tag_of(&d, &added.id).as_deref(), Some("wifi_only"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn retry_pauses_for_the_top_tag() {
    let (rt, dir) = (rt(), tmp("retrytop"));
    let d = manager(&rt, &dir, &["schedule", "battery"]);
    put(&d, "dl_a", State::Error(DlError::Network), |_| {});
    d.retry("dl_a").unwrap();
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::Battery)));
    assert_eq!(tag_of(&d, "dl_a").as_deref(), Some("battery"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn an_unreadable_list_is_backed_up_once() {
    let (rt, dir) = (rt(), tmp("once"));
    std::fs::write(dir.join(STORE_FILE), b"{ not json").unwrap();
    let count = |dir: &Path| {
        std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("maglev-downloads.corrupt-"))
            .count()
    };
    let _d = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(count(&dir), 1);
    // Moved, not copied: the damaged file is gone and the next start finds nothing to back up.
    assert!(!dir.join(STORE_FILE).exists());
    let _d2 = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(count(&dir), 1);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn only_three_backups_are_kept() {
    let (rt, dir) = (rt(), tmp("prune"));
    for t in [100, 200, 300, 400, 500] {
        std::fs::write(dir.join(corrupt_backup_name(t)), b"x").unwrap();
    }
    std::fs::write(dir.join(STORE_FILE), b"nope").unwrap();
    let _d = manager(&rt, &dir, &["wifi_only"]);
    let left: Vec<String> = std::fs::read_dir(&dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("maglev-downloads.corrupt-"))
        .collect();
    assert_eq!(left.len(), 3, "{left:?}");
    assert!(!left.contains(&corrupt_backup_name(100)));
    assert!(!left.contains(&corrupt_backup_name(200)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_numeric_host_is_pinned_in_the_first_save_only_when_allowed() {
    let dir = tmp("pin-at-add");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, tags(&["wifi_only"]));
    let added = d.add("http://127.0.0.1/allowed.bin", r#"{"allow_lan":true}"#).unwrap();
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    assert!(saved.contains(r#""lan_pinned":["127.0.0.1"]"#));
    let writes = d.list_writes_test.load(Ordering::Relaxed);
    d.pin_lan_host(&added.id).await.unwrap();
    assert_eq!(d.list_writes_test.load(Ordering::Relaxed), writes);

    let ordinary = d.add("http://127.0.0.1/other.bin", "{}").unwrap();
    let named = d.add("https://example.test/named.bin", r#"{"allow_lan":true}"#).unwrap();
    for id in [ordinary.id, named.id] {
        assert!(d.update(&id, |r, _| r.lan_pinned.is_empty()).unwrap());
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_probe_reserves_only_names_in_the_chosen_folder() {
    let (rt, dir) = (rt(), tmp("probe-names"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Resolving, |_| {});
    put(&d, "dl_b", State::Queued, |r| r.name = "taken.bin".into());
    put(&d, "dl_c", State::Finished, |r| {
        r.folder = dir.join("elsewhere").to_string_lossy().into_owned();
        r.name = "available.bin".into();
    });
    let names = d.reserved_names(&d.inner.lock(), &dir, Some("dl_a"));
    assert!(duplicates::reserved_name(&names, "taken.bin"));
    assert!(duplicates::reserved_name(&names, "TAKEN.BIN"));
    assert!(!duplicates::reserved_name(&names, "available.bin"));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn allowing_a_lan_host_pins_its_addresses_and_needs_the_lan_error() {
    let dir = tmp("allow");
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, tags(&["wifi_only"]));
    put(&d, "dl_a", State::Error(DlError::LanAddress), |r| r.url = "https://localhost/a.bin".into());
    put(&d, "dl_b", State::Queued, |_| {});
    assert_eq!(d.allow_lan_host("dl_b").await.unwrap_err().code, ErrorCode::InvalidState);
    assert_eq!(d.allow_lan_host("dl_zz").await.unwrap_err().code, ErrorCode::NotFound);
    d.allow_lan_host("dl_a").await.unwrap();
    let (allow, pinned) = d.update("dl_a", |r, _| (r.allow_lan, r.lan_pinned.clone())).unwrap();
    assert!(allow);
    assert!(!pinned.is_empty());
    // Saved, and not a secret.
    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    assert!(saved.contains("\"allow_lan\":true"));
    let _ = std::fs::remove_dir_all(&dir);
}


// ---- one video, however its page is spelled --------------------------------------------------------------------

fn same(a: &str, b: &str) -> bool {
    PageKey::of(a).unwrap().same_page(&PageKey::of(b).unwrap())
}

#[test]
fn one_page_spelled_another_way_is_the_same_page() {
    // YouTube's short and share forms are its watch page.
    assert!(same("https://www.youtube.com/watch?v=abc&list=x", "https://youtu.be/abc?si=share"));
    assert!(same("https://m.youtube.com/shorts/abc", "https://www.youtube.com/watch?v=abc&feature=share&pp=1"));
    // A share or tracking query, a host with www. or m., a trailing slash.
    assert!(same("https://www.tiktok.com/@a/video/1", "https://tiktok.com/@a/video/1/?_r=1&is_from_webapp=1&utm_source=x"));
    assert!(same("https://m.facebook.com/watch?v=7", "https://www.facebook.com/watch/?v=7&mibextid=z"));
    // The saved page lost its query to the secret rule: the pasted one with its query is still that page.
    assert!(same("https://cdn.page.test/watch", "https://cdn.page.test/watch?id=2&token=t"));
}

#[test]
fn another_video_is_another_page() {
    assert!(!same("https://www.youtube.com/watch?v=abc", "https://youtu.be/def"));
    assert!(!same("https://www.tiktok.com/@a/video/1", "https://www.tiktok.com/@a/video/2"));
    assert!(!same("https://www.facebook.com/watch?v=7", "https://www.facebook.com/watch?v=8"));
    assert!(!same("https://page.test/video/1", "https://other.test/video/1"));
}

#[test]
fn the_read_ids_settle_which_video_a_link_is() {
    use crate::http_dl::existing::VideoMark;
    let mark = |o: &str| Some(VideoMark { origin: o.into(), ..VideoMark::default() });
    let rec = DlRecord { page_url: Some("https://www.tiktok.com/@a/video/1".into()), video: mark("TikTok:1"), ..DlRecord::default() };
    // The TikTok app's short link names no video in its spelling; the read's id does.
    let short = DownloadOptions { page_url: Some("https://vm.tiktok.com/ZMabc/".into()), video: mark("TikTok:1"), ..DownloadOptions::default() };
    assert!(!another_video(&rec, &short));
    let other = DownloadOptions { page_url: Some("https://www.tiktok.com/@a/video/1".into()), video: mark("TikTok:2"), ..DownloadOptions::default() };
    assert!(another_video(&rec, &other));
    // Without an id on one side the pages decide, and an unknown page is not another video.
    let page_only = DownloadOptions { page_url: Some("https://www.tiktok.com/@a/video/2".into()), ..DownloadOptions::default() };
    assert!(another_video(&rec, &page_only));
    assert!(!another_video(&rec, &DownloadOptions::default()));
    // A taken link's id becomes the download's.
    let mut r = rec.clone();
    take_video(&mut r, &other);
    assert_eq!(r.video.as_ref().map(|v| v.origin.as_str()), Some("TikTok:2"));
}

#[test]
fn a_record_with_no_id_takes_a_short_link_of_its_own_site_and_learns_the_id() {
    use crate::http_dl::existing::VideoMark;
    // A record from an older build names no video, and the TikTok app shares a vm. link whose path names none either.
    let mut rec = DlRecord { page_url: Some("https://www.tiktok.com/@a/video/1".into()), ..DlRecord::default() };
    let short = DownloadOptions {
        page_url: Some("https://vm.tiktok.com/x".into()),
        video: Some(VideoMark { origin: "TikTok:1".into(), ..VideoMark::default() }),
        ..DownloadOptions::default()
    };
    assert!(!another_video(&rec, &short));
    take_video(&mut rec, &short);
    assert_eq!(rec.video.as_ref().map(|v| v.origin.as_str()), Some("TikTok:1"));
    // Another site is still another video.
    let elsewhere = DownloadOptions { page_url: Some("https://vimeo.com/1".into()), ..DownloadOptions::default() };
    assert!(another_video(&DlRecord { video: None, ..rec.clone() }, &elsewhere));
    assert_eq!(site_of("vm.tiktok.com"), "tiktok.com");
    assert_eq!(site_of("www.bbc.co.uk"), "bbc.co.uk");
}

// A transfer's sidecar write is flushed to the disk with the list unlocked, and put in place only when nothing wrote or
// deleted the sidecar since it read its ticket: the sidecar a pause or the shutdown wrote meanwhile, or the one a
// removal deleted, is never undone by the older snapshot. No temp file is left behind either way.
#[test]
fn a_sidecar_write_from_before_a_pause_a_removal_or_the_shutdown_never_lands() {
    let (rt, dir) = (rt(), tmp("side_ticket"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |r| {
        r.name = "a.bin".into();
        r.resumable = true;
        r.validator = Some("\"v\"".into());
        r.size = Some(1000);
        r.held = 600;
    });
    std::fs::write(part_path(&d.default_dir, "a.bin"), [0u8; 1000]).unwrap();
    let path = sidecar_path(&d.default_dir, "a.bin");
    let at = |pos| {
        let mut s = Sidecar::new("https://x.test/a.bin", "a.bin", Some(1000), Some("\"v\"".into()));
        s.set_single_pos(pos);
        s
    };
    // Nothing in between: the write lands.
    let (t, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    assert!(d.save_side("dl_a", t, &at(100), &path));
    assert_eq!(Sidecar::load(&path).unwrap().resume_offset(), 100);
    // The shutdown writes what the download holds (it stays downloading on disk); the older write is dropped.
    let (t, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    d.shutdown();
    assert!(!d.save_side("dl_a", t, &at(50), &path));
    assert_eq!(Sidecar::load(&path).unwrap().resume_offset(), 600);
    // A pause after the ticket writes what the download holds; the older write is dropped.
    d.update("dl_a", |r, _| r.held = 650);
    let (t, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    d.pause("dl_a").unwrap();
    assert!(!d.save_side("dl_a", t, &at(50), &path));
    stop_saved(&d, "dl_a");
    assert_eq!(Sidecar::load(&path).unwrap().resume_offset(), 650);
    // A removal after the ticket deletes the sidecar, and the older write does not bring it back.
    let (t, ()) = d.side_ticket("dl_a", |_| ()).unwrap();
    d.remove("dl_a", true).unwrap();
    assert!(d.side_ticket("dl_a", |_| ()).is_none());
    assert!(!d.save_side("dl_a", t, &at(700), &path));
    assert!(!path.exists());
    assert_eq!(temp_files(&d.default_dir), Vec::<String>::new());
    let _ = std::fs::remove_dir_all(&dir);
}

/// Waits until the place a pause stopped at is in the sidecar: the part file is synced first, off the list's lock.
pub(super) fn stop_saved(d: &Arc<Downloads>, id: &str) {
    let t0 = Instant::now();
    while d.update(id, |_, live| live.stopped.is_some()) == Some(true) {
        assert!(t0.elapsed() < Duration::from_secs(5), "the stop was never saved");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// The `.tmp` files in `dir`.
pub(super) fn temp_files(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".tmp"))
        .collect()
}

/// The steps that write or delete a running download's sidecar under the list lock while a periodic write is between
/// its flush and its rename.
pub(super) const GAP_EVENTS: [&str; 3] = ["pause", "remove", "shutdown"];

/// The link the older, periodic write records, so the test can tell it from what the event wrote.
pub(super) const STALE_URL: &str = "https://stale.test/a.bin";

/// A manager on a one-worker runtime with `dl_a` (`a.bin`, 1000 bytes, 600 held) downloading, and its part file.
pub(super) fn gap_download(tag: &str) -> (tokio::runtime::Runtime, PathBuf, Arc<Downloads>, File) {
    let (rt, dir) = (rt(), tmp(tag));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |r| {
        r.name = "a.bin".into();
        r.resumable = true;
        r.validator = Some("\"v\"".into());
        r.size = Some(1000);
        r.held = 600;
    });
    let file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(part_path(&dir, "a.bin")).unwrap();
    file.set_len(1000).unwrap();
    // Its own part, as `open_download_part` leaves it.
    let own = publication::identity(&file).unwrap();
    d.update("dl_a", |r, _| (r.part_identity, r.part_created) = (Some(own), true));
    (rt, dir, d, file)
}

/// Steps `event` on `dl_a` in the gap of the next periodic sidecar write, runs `flush` (a flusher that writes
/// `STALE_URL`) on a runtime worker, since the flushers use `block_in_place`, and checks that the older write never
/// landed: the sidecar is the one a pause or the shutdown wrote from the record, there is none after a removal, and no
/// temp file is left.
pub(super) fn flush_across_gap(rt: &tokio::runtime::Runtime, dir: &Path, d: &Arc<Downloads>, event: &'static str, flush: impl FnOnce() + Send + 'static) {
    let d2 = d.clone();
    d.in_side_gap(move || match event {
        "pause" => d2.pause("dl_a").unwrap(),
        "remove" => d2.remove("dl_a", true).unwrap(),
        _ => d2.shutdown(),
    });
    rt.block_on(rt.spawn(async move { flush() })).unwrap();
    assert!(d.side_gap_test.lock().is_none(), "{event}: the flush never reached its rename");
    stop_saved(d, "dl_a");
    let side = Sidecar::load(&sidecar_path(dir, "a.bin"));
    match event {
        "remove" => assert!(side.is_none(), "a removed download's sidecar came back"),
        _ => {
            let side = side.unwrap_or_else(|| panic!("{event}: no sidecar"));
            assert_eq!(side.url, "https://x.test/a.bin", "{event}: the older write landed over the event's");
            assert!(side.stream.is_none() && side.segments.len() == 1, "{event}: {side:?}");
        }
    }
    assert_eq!(temp_files(dir), Vec::<String>::new(), "{event}");
}

#[test]
fn a_single_connection_flush_never_lands_over_what_an_event_wrote_in_its_gap() {
    for event in GAP_EVENTS {
        let (rt, dir, d, file) = gap_download("gap_single");
        let path = sidecar_path(&dir, "a.bin");
        let d2 = d.clone();
        flush_across_gap(&rt, &dir, &d, event, move || {
            let mut side = Sidecar::new(STALE_URL, "a.bin", Some(1000), Some("\"v\"".into()));
            d2.flush_side("dl_a", &mut side, &path, &file, 50, true);
        });
        let _ = std::fs::remove_dir_all(&dir);
    }
}

// A kill between a sidecar's flush and its rename leaves its temp file in the user's download folder. The next start
// deletes the old ones there and in every folder a download uses, and nothing else.
#[test]
fn the_start_sweeps_stale_sidecar_temp_files_from_download_folders() {
    let (rt, dir) = (rt(), tmp("start_sweep"));
    let other = dir.join("Films");
    std::fs::create_dir_all(&other).unwrap();
    let rec = DlRecord {
        id: "dl_f".into(),
        url: "https://x.test/f.mkv".into(),
        name: "f.mkv".into(),
        folder: other.to_string_lossy().into_owned(),
        state: State::Paused(PauseReason::User),
        ..DlRecord::default()
    };
    let file = StoreFile { version: 1, downloads: vec![rec] };
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
    let ago = |p: &Path, secs: u64| {
        std::fs::write(p, b"{}").unwrap();
        let f = OpenOptions::new().write(true).open(p).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(secs)).unwrap();
    };
    let old_default = dir.join("a.bin.maglev-dl.json.77.1.tmp");
    let old_other = other.join("f.mkv.maglev-dl.json.77.2.tmp");
    let young = other.join("f.mkv.maglev-dl.json.77.3.tmp");
    let users = other.join("notes.txt.77.4.tmp");
    ago(&old_default, 3600);
    ago(&old_other, 3600);
    ago(&young, 10);
    ago(&users, 3600);
    let _d = manager(&rt, &dir, &[]);
    assert!(!old_default.exists() && !old_other.exists());
    assert!(young.exists(), "a young temp file may be a write still running");
    assert!(users.exists(), "only staged sidecars are Maglev's to delete");
    let _ = std::fs::remove_dir_all(&dir);
}

// A finished download whose first name could not be settled: closed there once, and storage made no folder at the next try.
#[test]
fn the_start_settles_a_name_a_finished_download_left_reserved() {
    let (rt, dir) = (rt(), tmp("start_settles"));
    let folder = dir.join("Films");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("f (1).mkv"), b"film").unwrap();
    std::fs::write(folder.join(".maglev-name-dl_f"), "f.mkv\n").unwrap();
    std::fs::write(folder.join("f.mkv"), b"").unwrap();
    // Nothing leads here from the note of another row.
    std::fs::write(folder.join("theirs.mkv"), b"").unwrap();
    let rec = DlRecord {
        id: "dl_f".into(),
        url: "https://x.test/f.mkv".into(),
        name: "f (1).mkv".into(),
        folder: folder.to_string_lossy().into_owned(),
        state: State::Finished,
        size: Some(4),
        held: 4,
        ..DlRecord::default()
    };
    let file = StoreFile { version: 1, downloads: vec![rec] };
    std::fs::write(dir.join(STORE_FILE), serde_json::to_vec(&file).unwrap()).unwrap();
    let _d = manager(&rt, &dir, &[]);
    assert!(!folder.join("f.mkv").exists() && !folder.join(".maglev-name-dl_f").exists());
    assert_eq!(std::fs::read(folder.join("f (1).mkv")).unwrap(), b"film");
    assert!(folder.join("theirs.mkv").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

// The same, when the download was removed before that start: no record names its folder any more. The folders by type,
// under the names in the settings and the default ones, are swept too, and nothing else in them or beside them.
#[test]
fn the_start_sweeps_stale_sidecar_temp_files_from_the_type_folders() {
    let (rt, dir) = (rt(), tmp("type_sweep"));
    let d = manager(&rt, &dir, &[]);
    let mut cfg = crate::config::SortByTypeConfig::default();
    cfg.folders.videos = "Films".into();
    d.set_sort_config(cfg);
    let made = |folder: &str, name: &str, secs: u64| {
        let p = dir.join(folder).join(name);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"{}").unwrap();
        let f = OpenOptions::new().write(true).open(&p).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(secs)).unwrap();
        p
    };
    let gone = [
        made("Other", "a.bin.maglev-dl.json.77.1.tmp", 3600),
        made("Films", "f.mkv.maglev-dl.json.77.2.tmp", 3600),
        made("Videos", "g.mkv.maglev-dl.json.77.3.tmp", 3600),
    ];
    let kept = [
        made("Other", "b.bin.maglev-dl.json.77.4.tmp", 10),
        made("Other", "b.bin.maglev-dl.json", 3600),
        made("Other", "notes.txt.77.5.tmp", 3600),
        made("Mine", "c.bin.maglev-dl.json.77.6.tmp", 3600),
    ];
    d.sweep_type_folders();
    assert!(gone.iter().all(|p| !p.exists()), "{gone:?}");
    for p in kept {
        assert!(p.exists(), "{p:?}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn debrid_tree_snapshot_survives_record_reload() {
    let dir = finish_dir("debrid-tree");
    use crate::debrid::{host::EngineHost, jobs::Host};
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, tags(&["wifi_only"]));
    let host = EngineHost::new(d.clone());
    let folder = dir.to_str().unwrap();
    for enabled in [false, true] {
        d.sort_config.lock().enabled = enabled;
        let id = host.start_child(&format!("https://example.test/solo-{enabled}"), "solo", "solo", "clip.mkv", folder, None, "TorBox").unwrap().download_id;
        assert_eq!(d.inner.lock().records[&id].sort_pending, enabled);
    }
    for sub in ["Show/A", "Show/B"] {
        let parent = dir.join(sub);
        let id = host.start_child(&format!("https://example.test/{sub}/clip"), "dj_1", sub, "clip.mkv", parent.to_str().unwrap(), Some(sub), "TorBox").unwrap().download_id;
        let record = d.inner.lock().records[&id].clone();
        assert!(!record.sort_pending);
        let saved = json!({"downloads": [persisted(&record)]}).to_string();
        let loaded = parse_store(saved.as_bytes()).records.remove(0);
        d.inner.lock().records.insert(id.clone(), loaded);
        let snap = d.snapshots().into_iter().find(|s| s["id"] == id).unwrap();
        assert_eq!(snap["debrid_subfolder"], sub);
        d.release_debrid_children(&|job| job != "dj_1");
        let detached = d.inner.lock().records[&id].clone();
        let saved = json!({"downloads": [persisted(&detached)]}).to_string();
        d.inner.lock().records.insert(id.clone(), parse_store(saved.as_bytes()).records.remove(0));
        let retry = d.snapshots().into_iter().find(|s| s["id"] == id).unwrap();
        assert!(retry["debrid_job_id"].is_null());
        assert_eq!(retry["debrid_batch_id"], "dj_1");
        assert_eq!(retry["debrid_subfolder"], sub);
        assert_eq!(snap["folder"], parent.to_str().unwrap());
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn expanded_writer_and_resume_use_original_card_in_both_directions() {
    let (rt, dir) = (rt(), tmp("expanded_card"));
    let d = manager(&rt, &dir, &[]);
    let folder = Path::new("/data/Staging/sub");
    *d.space_test.lock() = Some(Space { free: 80 * GIB, total: 128 * GIB });
    for (card, default, blocked) in [(3, 80, true), (80, 3, false)] {
        let snapshot = serde_json::from_value(serde_json::json!({
            "free": {}, "drives": {"": "b"}, "staging": "/data/Staging",
            "reopened": {"t|/data/Staging/sub": "a"},
            "reopened_free": {"t|/data/Staging/sub": card * GIB}
        })).unwrap();
        d.set_target_snapshot((default * GIB) as i64, snapshot);
        let target = d.reopened_target("t", folder);
        let row = Writer { folder: folder.into(), remaining: GIB, total: 50 * GIB, pending_drive: target.clone().map(|t| t.0) };
        for (path, charge) in [("/data/files", GIB), ("/storage/A/files", 50 * GIB), ("/storage/B/files", 0)] {
            assert_eq!(d.writer_debt(Path::new(path), std::iter::once(&row)).0, charge);
        }
        assert_eq!(d.resume_bound(folder, Some(50 * GIB), 49 * GIB, (0, 0), false, target.as_ref()).held, blocked);
        let sibling = Writer { folder: "/storage/A/files".into(), remaining: 31 * GIB, total: 31 * GIB, pending_drive: None };
        let others = d.bound_debt(folder, std::iter::once(&sibling), target.as_ref());
        assert_eq!(others, (0, 31 * GIB));
        assert!(d.resume_bound(folder, Some(50 * GIB), 49 * GIB, others, false, target.as_ref()).held);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn permanent_refusal_releases_only_its_own_binding() {
    let (rt, dir) = (rt(), tmp("rejected_card"));
    let d = manager(&rt, &dir, &[]);
    let snapshot = serde_json::from_value(serde_json::json!({
        "free": {}, "drives": {"": "b", "/data/Staging/.picked/p": "a"}, "staging": "/data/Staging",
        "reopened": {"t|/data/Staging/sub": "a", "v|/data/Staging/sub": "a"},
        "rejected": ["dl:x|", "t|", "u|/data/Staging/.picked/p", "v|expanded:/data/Staging/sub"]
    })).unwrap();
    d.set_target_snapshot(80 * GIB as i64, snapshot);
    let folder = Path::new("/data/Staging/sub");
    let picked = Path::new("/data/Staging/.picked/p/sub");
    assert_eq!(d.pending_copy_drive("dl:x", folder, None), None);
    assert_eq!(d.pending_copy_drive("dl:x", picked, None).as_deref(), Some("a"));
    assert_eq!(d.pending_copy_drive("t", folder, None).as_deref(), Some("a"));
    assert_eq!(d.pending_copy_drive("v", folder, None), None);
    assert_eq!(d.pending_copy_drive("u", picked, None), None);
    assert_eq!(d.pending_copy_drive("u", folder, None).as_deref(), Some("b"));
    let _ = std::fs::remove_dir_all(&dir);
}

fn unsaved_completion_receipt(d: &Arc<Downloads>) -> Vec<String> {
    put(d, "dl_finished", State::Finished, |_| {});
    let mut inner = d.inner.lock();
    inner.news.register("dl_finished", false, "h");
    assert!(inner.news.complete("dl_finished", false));
    inner.news_dirty = true;
    let pending = inner.news.outbox().pending;
    assert_eq!(pending.len(), 1);
    pending
}

#[test]
fn kept_name_publication_preserves_an_unsaved_completion_receipt() {
    let (rt, dir) = (rt(), tmp("kept-name-news"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_keep", State::Downloading, |r| {
        r.name = "kept.bin".into();
        r.keep_pending = true;
    });
    std::fs::write(dir.join("kept.bin"), b"original").unwrap();
    assert!(d.save());
    let expected = unsaved_completion_receipt(&d);

    assert!(d.start_kept_copy("dl_keep"));
    // Reopen without a normal save so only the kept-name publication can supply the receipt.
    let restored = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(restored.news_book().unwrap().pending, expected);
    assert_ne!(restored.inner.lock().records["dl_keep"].name, "kept.bin");
    assert_eq!(std::fs::read(dir.join("kept.bin")).unwrap(), b"original");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn duplicate_install_preserves_an_unsaved_completion_receipt() {
    use super::relink_tests::INTERRUPT_REPLACE;

    let (rt, dir) = (rt(), tmp("duplicate-install-news"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    put(&d, "dl_old", State::Paused(PauseReason::User), |r| r.name = "replacement.bin".into());
    assert!(d.save());
    let expected = unsaved_completion_receipt(&d);
    let url = "https://example.test/replacement";
    let mut opts = json!({"name":"replacement.bin", "sort":false, "duplicate_action":"replace"});
    let hit = d.download_conflict(url, &opts.to_string()).unwrap()["conflict"].clone();
    assert_eq!(hit["replaceable"], true);
    opts["duplicate_ticket"] = hit["ticket"].clone();

    INTERRUPT_REPLACE.set(true);
    let stopped = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| d.add(url, &opts.to_string())));
    assert!(stopped.is_err() && !INTERRUPT_REPLACE.get());
    drop(d);

    let restored = manager(&rt, &dir, &["wifi_only"]);
    assert_eq!(restored.news_book().unwrap().pending, expected);
    let inner = restored.inner.lock();
    assert!(!inner.records.contains_key("dl_old"));
    assert!(inner.records.values().any(|r| r.url == url && r.requested_name.as_deref() == Some("replacement.bin")));
    drop(inner);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn news_requires_final_rename_and_survives_removal_and_replay() {
    let rt = rt();
    let dir = finish_dir("news");
    let d = manager(&rt, &dir, &["wifi_only"]);
    for (name, ok) in [("missing.bin", false), ("delivered.bin", true)] {
        let id = d.add(&format!("https://example.org/{name}"), "{}").unwrap().id;
        d.update(&id, |r, _| {
            r.state = State::Verifying;
            r.name = name.to_owned();
            r.size = Some(5);
            r.held = 5;
            r.debrid_job_id = Some("parent".into());
        });
        if ok {
            std::fs::write(part_path(&dir, name), b"12345").unwrap();
        }
        d.dispatch(&id, Event::HashOk);
        d.remove(&id, false).unwrap();
        assert_eq!(d.news_book().unwrap().pending.len(), usize::from(ok));
    }
    let d = manager(&rt, &dir, &["wifi_only"]);
    let book = d.news_book().unwrap();
    assert_eq!(book.pending.len(), 1);
    assert!(book.live.is_empty());
    d.news_update(None, &book.pending).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    assert!(d.news_book().unwrap().pending.is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn post_photo_preserves_unmarked_names_and_unknown_types() {
    let mut rec: DlRecord = serde_json::from_value(json!({
        "id":"dl_original", "requested_name":"My.photo 3.png", "from_read":true, "page_url":"https://site.test/post"
    })).unwrap();
    let proposed = |r: &DlRecord, mime| transfer::proposed_name(r, "server.png", mime);
    assert!(!rec.photo_suffix);
    assert_eq!(proposed(&rec, Some("image/jpeg")), "My.photo 3.png");
    rec.photo_suffix = true;
    for mime in [None, Some("image/png"), Some("application/octet-stream"), Some("application/pdf")] {
        assert_eq!(proposed(&rec, mime), "My.photo 3.png");
    }
    assert_eq!(proposed(&rec, Some("IMAGE/JPEG; charset=binary")), "My.photo 3.jpg");
    rec.requested_name = Some("Garden.jpeg".to_string());
    assert_eq!(proposed(&rec, Some("image/png")), "Garden.png");
    rec.from_read = false;
    assert_eq!(proposed(&rec, Some("image/png")), "Garden.jpeg");
    rec.from_read = true;
    rec.page_url = None;
    assert_eq!(proposed(&rec, Some("image/png")), "Garden.jpeg");
}

#[test]
fn news_rollout_baselines_existing_files_and_holds_staged_delivery_across_restart() {
    let (rt, dir) = (rt(), tmp("news-rollout"));
    let root = dir.join("files/Download/Staging");
    let folder = root.join("Music");
    let direct = dir.join("Documents/files/Staging");
    std::fs::create_dir_all(&direct).unwrap();
    std::fs::create_dir_all(&folder).unwrap();
    let file = json!({"version":1, "downloads":[
        {"id":"dl_old", "state":"Finished", "name":"old", "folder":folder},
        {"id":"dl_wait", "state":"Queued", "name":"new.bin", "folder":folder, "size":5},
        {"id":"dl_direct", "state":"Queued", "name":"direct.bin", "folder":direct, "size":5}
    ]});
    std::fs::write(dir.join(STORE_FILE), file.to_string()).unwrap();
    let d = Downloads::build_with_staging(
        rt.handle().clone(), None, &dir, &direct, None, tags(&["wifi_only"]),
        crate::news::Staging::Root(root.clone()),
    );
    assert!(d.news_book().unwrap().pending.is_empty());
    let legacy = d.news_book().unwrap();
    assert_eq!(legacy.settled, vec!["dl_old"]);
    assert!(Arc::ptr_eq(&legacy, &d.news_book().unwrap()));
    d.update("dl_wait", |r, _| r.state = State::Verifying);
    std::fs::write(part_path(&folder, "new.bin"), b"12345").unwrap();
    d.dispatch("dl_wait", Event::HashOk);
    let b = d.news_book().unwrap();
    assert!(!Arc::ptr_eq(&legacy, &b));
    let key = b.key("dl_wait").unwrap();
    assert!(b.pending.is_empty());
    d.update("dl_direct", |r, _| r.state = State::Verifying);
    std::fs::write(part_path(&direct, "direct.bin"), b"12345").unwrap();
    d.dispatch("dl_direct", Event::HashOk);
    let ready = d.news_book().unwrap();
    assert_eq!(ready.pending.len(), 1);
    assert_ne!(ready.pending[0], key);
    d.news_update(None, &ready.pending).unwrap();
    drop(d);
    let d = Downloads::build_with_staging(
        rt.handle().clone(), None, &dir, &direct, None, tags(&["wifi_only"]),
        crate::news::Staging::Root(root.clone()),
    );
    let store = dir.join(STORE_FILE);
    let prior = dir.join("prior");
    std::fs::rename(&store, &prior).unwrap();
    std::fs::create_dir(&store).unwrap();
    assert!(d.news_update(Some(key), &[]).is_err());
    assert!(d.news_book().is_err());
    std::fs::remove_dir(&store).unwrap();
    std::fs::rename(&prior, &store).unwrap();
    let retried = d.news_book().unwrap();
    assert_eq!(retried.settled, vec!["dl_direct", "dl_old", "dl_wait"]);
    assert_eq!(retried.pending, vec![key.to_owned()]);
    d.news_update(Some(key), &[]).unwrap();
    d.news_update(Some(key), &[]).unwrap();
    let result = d.news_book().unwrap();
    assert_eq!(result.pending, vec![key.to_owned()]);
    assert!(result.live.is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn news_unknown_root_is_reclassified_on_http_restore() {
    let (rt, dir) = (rt(), tmp("news-unknown"));
    let folder = dir.join("files/Staging");
    std::fs::create_dir_all(&folder).unwrap();
    let file = json!({"version":1, "downloads":[
        {"id":"dl_unknown", "state":"Queued", "name":"new.bin", "folder":folder, "size":5}
    ]});
    std::fs::write(dir.join(STORE_FILE), file.to_string()).unwrap();
    let open = |staging| Downloads::build_with_staging(
        rt.handle().clone(), None, &dir, &folder, None, tags(&["wifi_only"]), staging,
    );
    let d = open(crate::news::Staging::Unknown);
    d.update("dl_unknown", |r, _| r.state = State::Verifying);
    std::fs::write(part_path(&folder, "new.bin"), b"12345").unwrap();
    d.dispatch("dl_unknown", Event::HashOk);
    let b = d.news_book().unwrap();
    let key = b.key("dl_unknown").unwrap().to_owned();
    assert!(b.pending.is_empty());
    drop(d);
    let d = open(crate::news::Staging::Root(dir.join("actual")));
    let ready = d.news_book().unwrap();
    assert_eq!(ready.pending, vec![key]);
    assert!(ready.live.is_empty());
    assert!(ready.key("dl_unknown").is_none());
    drop(d);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn news_downgrade_keeps_transfer_records_readable() {
    let (rt, dir) = (rt(), tmp("news-downgrade"));
    let path = dir.join(STORE_FILE);
    let initial = json!({"version":1, "downloads":[
        {"id":"dl_old", "state":"Finished", "name":"old.bin", "folder":dir},
        {"id":"dl_work", "state":"Queued", "name":"new.bin", "folder":dir, "size":5}
    ]});
    std::fs::write(&path, initial.to_string()).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    assert!(d.save());
    drop(d);
    let current = std::fs::read(&path).unwrap();
    assert!(serde_json::from_slice::<Value>(&current).unwrap().get("news").is_some());
    // The older writer knows only the version and the transfer list.
    let old: StoreFile = serde_json::from_slice(&current).unwrap();
    let rewritten = serde_json::to_vec(&old).unwrap();
    assert!(serde_json::from_slice::<Value>(&rewritten).unwrap().get("news").is_none());
    let parsed = parse_store(&rewritten);
    assert!(!parsed.unreadable);
    assert_eq!(parsed.skipped, 0);
    assert_eq!(parsed.records.len(), 2);
    assert!(parsed.records.iter().any(|r| r.id == "dl_old" && r.state == State::Finished));
    assert!(parsed.records.iter().any(|r| r.id == "dl_work" && r.name == "new.bin" && r.size == Some(5)));
    std::fs::remove_dir_all(dir).unwrap();
}

/// A file that ends while the engine shuts down (a restart when the VPN comes back, for example) still runs a governance
/// pass. By then the shutdown has stopped the others, and a running download without a task looks like one that
/// crashed: it was saved as a network error instead of going on after the restart. Nor may the pass start a waiting one.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pass_during_a_shutdown_leaves_every_download_as_it_is() {
    let dir = tmp("closing-pass");
    let build = || Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
    let d = build();
    d.set_max_active(1);
    {
        let mut inner = d.inner.lock();
        for (id, state) in [("dl_a", State::Downloading), ("dl_b", State::Queued)] {
            let task = (state == State::Downloading).then(|| tokio::spawn(std::future::pending::<()>()));
            let rec = DlRecord {
                id: id.into(),
                url: format!("https://x.test/{id}.bin"),
                name: format!("{id}.bin"),
                folder: dir.to_string_lossy().into_owned(),
                state,
                ..DlRecord::default()
            };
            inner.live.insert(id.into(), Live { task, ..Live::default() });
            inner.records.insert(id.into(), rec);
        }
    }
    d.pump();
    assert_eq!(d.state_of("dl_a"), Some(State::Downloading), "its task runs");
    d.shutdown();
    d.pump();
    assert_eq!(d.state_of("dl_a"), Some(State::Downloading));
    assert_eq!(d.state_of("dl_b"), Some(State::Queued));
    assert!(d.inner.lock().live.values().all(|l| l.task.is_none()), "a task was started in a closing engine");
    // The next start puts both in the queue.
    let d = build();
    assert_eq!(d.state_of("dl_a"), Some(State::Queued));
    assert_eq!(d.state_of("dl_b"), Some(State::Queued));
    let _ = std::fs::remove_dir_all(&dir);
}

/// With one download at once, the next one starts when the one before it ends. No engine runs here, so nothing but the
/// end itself can start it: waiting for the engine's pass costs every small file of a long list up to a second.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_download_that_ends_gives_its_slot_to_the_next_one_at_once() {
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let dir = tmp("next-in-line");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (open, most) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
    let (open2, most2) = (open.clone(), most.clone());
    tokio::spawn(async move {
        while let Ok((mut s, _)) = listener.accept().await {
            let (open, most) = (open2.clone(), most2.clone());
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut b = [0u8; 1024];
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    match s.read(&mut b).await {
                        Ok(n) if n > 0 => head.extend_from_slice(&b[..n]),
                        _ => return,
                    }
                }
                let head = String::from_utf8_lossy(&head).to_ascii_lowercase();
                let body = vec![head.split(' ').nth(1).and_then(|p| p.bytes().nth(2)).unwrap_or(0); 5000];
                if head.contains("bytes=0-0") {
                    let _ = s.write_all(b"HTTP/1.1 206 OK\r\nContent-Range: bytes 0-0/5000\r\nETag: \"v\"\r\nContent-Type: application/octet-stream\r\nContent-Length: 1\r\nConnection: close\r\n\r\n").await;
                    let _ = s.write_all(&body[..1]).await;
                    return;
                }
                most.fetch_max(open.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
                tokio::time::sleep(Duration::from_millis(50)).await;
                open.fetch_sub(1, Ordering::SeqCst);
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\nETag: \"v\"\r\nContent-Type: application/octet-stream\r\nContent-Length: 5000\r\nConnection: close\r\n\r\n").await;
                let _ = s.write_all(&body).await;
            });
        }
    });
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
    d.set_max_active(1);
    for i in 0..4 {
        d.add(&format!("http://127.0.0.1:{port}/f{i}.bin"), "{}").unwrap();
    }
    let t0 = Instant::now();
    loop {
        let left = d.inner.lock().records.values().filter(|r| r.state != State::Finished).count();
        if left == 0 {
            break;
        }
        assert!(t0.elapsed() < Duration::from_secs(20), "{left} of 4 never started");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(most.load(Ordering::SeqCst), 1, "more than one download at once");
    for i in 0..4u8 {
        assert_eq!(std::fs::read(dir.join(format!("f{i}.bin"))).unwrap(), vec![b'0' + i; 5000]);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn backup_page_proof_survives_restart_only_for_a_whole_page() {
    let dir = std::env::temp_dir().join(format!("maglev-dl-backup-page-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let whole = d.add("https://cdn.test/one?token=signed", r#"{"paused":true,"page_url":"https://site.test/watch?v=42","from_read":true}"#).unwrap().id;
    let cut = d.add("https://cdn.test/two", r#"{"paused":true,"page_url":"https://site.test/watch?v=42&token=privatevalue","from_read":true}"#).unwrap().id;
    let private = d.add("https://cdn.test/three", r#"{"paused":true,"page_url":"https://site.test/watch?v=43","from_read":true,"private_tab":true}"#).unwrap().id;
    let get = |id: &str| d.snapshots().into_iter().find(|row| row["id"].as_str() == Some(id)).unwrap();
    assert_eq!(get(&whole)["backup_page_whole"], true);
    assert_eq!(get(&whole)["backup_link_whole"], false);
    assert_eq!(get(&cut)["backup_page_whole"], false);
    assert_eq!(get(&cut)["backup_link_whole"], true);
    assert_eq!(get(&private)["backup_page_whole"], false);

    let saved = std::fs::read_to_string(dir.join(STORE_FILE)).unwrap();
    assert!(!saved.contains("privatevalue"));
    drop(d);
    let restarted = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, Vec::new());
    let get = |id: &str| restarted.snapshots().into_iter().find(|row| row["id"].as_str() == Some(id)).unwrap();
    assert_eq!(get(&whole)["backup_page_whole"], true);
    assert_eq!(get(&cut)["backup_page_whole"], false);
    assert_eq!(get(&private)["backup_page_whole"], false);
    assert_eq!(get(&whole)["page_url"], get(&cut)["page_url"]);

    let records = parse_store(saved.as_bytes()).records;
    let whole = records.iter().find(|r| r.id == whole).unwrap();
    let cut = records.iter().find(|r| r.id == cut).unwrap();
    assert_eq!(whole.page_url, cut.page_url);
    assert!(persisted(whole).backup_page_whole);
    assert!(!persisted(cut).backup_page_whole);

    let legacy = parse_store(br#"{"downloads":[{"id":"dl_old","page_url":"https://site.test/watch?v=42","from_read":true}]}"#);
    assert_eq!(legacy.records[0].page_url, whole.page_url);
    assert!(!persisted(&legacy.records[0]).backup_page_whole);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn transfer_instance_link_refuses_missing_stale_and_finished_notice_instances() {
    let (rt, dir) = (rt(), tmp("transfer-instance-checked"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_original", State::Finished, |_| {});
    assert!(d.save());
    drop(d);
    let d = manager(&rt, &dir, &[]);
    let row = d.snapshots().into_iter().find(|r| r["id"] == "dl_original").unwrap();
    let token = row["transferInstance"].as_str().filter(|s| !s.is_empty()).unwrap();
    for stale in ["", "a different instance"] {
        assert_eq!(d.remove_instance("dl_original", true, stale, false, true).unwrap_err().code, ErrorCode::StaleTransfer);
    }
    assert_eq!(d.remove_instance("dl_original", true, token, true, false).unwrap_err().code, ErrorCode::NotActive);
    d.remove_instance("dl_original", false, token, false, false).unwrap();
    assert!(d.snapshots().is_empty());
    drop(d);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn queued_post_rejects_backup_start_even_when_protecting_a_waiting_link() {
    let (rt, dir) = (rt(), tmp("queued-post-start"));
    let d = manager(&rt, &dir, &["offline"]);
    let options = r#"{"paused":true,"queued":true,"skip_waiting_link_refresh":true}"#;
    let result = d.add("https://fixture.invalid/queued-post.bin", options).unwrap();
    let id = &result.id;
    let token = result.transfer_instance.unwrap();
    assert!(d.resume_restored(id, &token).is_err());
    assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::User)));
    drop(d);
    let reopened = manager(&rt, &dir, &["offline"]);
    assert!(reopened.resume_restored(id, &token).is_err());
    assert_eq!(reopened.state_of(id), Some(State::Paused(PauseReason::User)));
    assert!(reopened.resume(id).is_ok());
    drop(reopened);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn manual_link_pause_retires_group_authority_for_direct_and_queue_after_restart() {
    let (rt, dir) = (rt(), tmp("backup-manual-link-pause"));
    let d = manager(&rt, &dir, &["offline"]);
    let mut admitted = Vec::new();
    for (path, options) in [
        ("direct", r#"{"paused":true,"restore_from_backup":true}"#),
        ("queue", r#"{"paused":true,"skip_waiting_link_refresh":true}"#),
    ] {
        let result = d.add(&format!("https://fixture.invalid/{path}.bin"), options).unwrap();
        admitted.push((result.id, result.transfer_instance.unwrap()));
    }
    let (id, token) = &admitted[0];
    d.resume(id).unwrap();
    d.pause_by_hand(id).unwrap();
    assert!(d.resume_restored(id, token).is_err());
    assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::User)));
    let (queue, queue_token) = &admitted[1];
    d.pause(queue).unwrap();
    assert!(d.resume_restored(queue, queue_token).is_ok());
    d.pause_by_hand(queue).unwrap();
    drop(d);
    let reopened = manager(&rt, &dir, &["offline"]);
    for (id, token) in admitted {
        assert!(reopened.resume_restored(&id, &token).is_err());
        assert_eq!(reopened.state_of(&id), Some(State::Paused(PauseReason::User)));
        assert!(reopened.resume(&id).is_ok());
    }
    drop(reopened);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn download_again_first_save_restores_the_new_transfer_and_completion_record() {
    // A current-thread runtime leaves the probe queued until we drive it.
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let id = "dl_original";
    for (case, blocked, writes, expected, restored) in [
        ("offline", &["offline"][..], 1, State::Paused(PauseReason::Offline), State::Paused(PauseReason::Offline)),
        ("ready", &[][..], 1, State::Resolving, State::Queued),
        ("refused", &[][..], 0, State::Finished, State::Finished),
    ] {
        let dir = tmp(&format!("again-first-{case}"));
        let d = manager(&rt, &dir, blocked);
        put(&d, id, State::Finished, |r| {
            r.name = "original.bin".into();
            r.size = Some(100);
            r.held = 100;
        });
        d.inner.lock().news.register(id, true, "h");
        assert!(d.save());
        let before = d.inner.lock().records[id].transfer_instance.clone().unwrap();
        let old_key = d.inner.lock().news.key(id).unwrap().to_owned();
        d.list_writes_test.store(0, Ordering::Relaxed);
        d.list_write_limit_test.store(writes, Ordering::Relaxed);
        let result = d.redownload(id, &before);
        assert_eq!(result.is_ok(), writes == 1, "{case}");
        let disk = parse_store(&std::fs::read(dir.join(STORE_FILE)).unwrap());
        let row = &disk.records[0];
        assert_eq!(row.state, expected, "{case}: first durable state");
        assert_eq!(row.held, if writes == 1 { 0 } else { 100 });
        assert_eq!(row.paused_tag.as_deref(), blocked.first().copied());
        let token = row.transfer_instance.as_deref().unwrap();
        let key = disk.news.key(id).unwrap();
        assert_eq!(token != before, writes == 1);
        assert_eq!(key != old_key, writes == 1);
        {
            let inner = d.inner.lock();
            assert_eq!(inner.records[id].state, expected);
            assert_eq!(inner.records[id].transfer_instance.as_deref(), Some(token));
            assert_eq!(inner.news.key(id), Some(key));
            assert_eq!(inner.live[id].task.is_some(), expected == State::Resolving);
        }
        drop(d);
        let reopened = manager(&rt, &dir, blocked);
        assert_eq!(reopened.state_of(id), Some(restored), "{case}: restart");
        assert_eq!(reopened.inner.lock().records[id].transfer_instance.as_deref(), Some(token));
        assert_eq!(reopened.inner.lock().news.key(id), Some(key));
        if writes == 0 {
            reopened.redownload(id, token).unwrap();
            assert_eq!(reopened.state_of(id), Some(State::Resolving));
            assert_eq!(reopened.redownload(id, token).unwrap_err().code, ErrorCode::StaleTransfer);
        }
        drop(reopened);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[test]
fn download_again_refreshes_a_kept_link_only_after_saving() {
    let (rt, dir) = (rt(), tmp("again-kept-link"));
    let d = manager(&rt, &dir, &["offline"]);
    let id = "dl_original";
    let link = "https://cdn.test/file.bin?token=fixture";
    put(&d, id, State::Finished, |row| {
        row.name = "file.bin".into();
        row.url = link.into();
        row.keep_link = true;
    });
    assert!(d.save());
    let token = d.inner.lock().records[id].transfer_instance.clone().unwrap();
    let first = d.kept_links_since(-1);
    assert_eq!(first["links"], json!({}));
    let generation = first["gen"].as_i64().unwrap();
    d.list_write_limit_test.store(0, Ordering::Relaxed);
    assert!(d.redownload(id, &token).is_err());
    assert!(d.kept_links_since(generation).get("links").is_none());
    d.list_write_limit_test.store(u32::MAX, Ordering::Relaxed);
    d.redownload(id, &token).unwrap();
    let update = d.kept_links_since(generation);
    assert_eq!(update["links"][id], link);
    assert!(!std::fs::read_to_string(dir.join(STORE_FILE)).unwrap().contains("token="));
    let links = serde_json::from_value(update["links"].clone()).unwrap();
    drop(d);
    set_kept_links(&dir, links);
    let reopened = manager(&rt, &dir, &["offline"]);
    assert_eq!(reopened.state_of(id), Some(State::Paused(PauseReason::Offline)));
    assert_eq!(reopened.inner.lock().records[id].url, link);
    drop(reopened);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn transfer_instance_link_download_again_rotates_across_restore() {
    let (rt, dir) = (rt(), tmp("instance-download-again"));
    let d = manager(&rt, &dir, &["offline"]);
    put(&d, "dl_original", State::Finished, |row| row.debrid_job_id = Some("dj_original".into()));
    assert!(d.save());
    let given = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    assert_eq!(d.retry("dl_original").unwrap_err().code, ErrorCode::InvalidState);
    d.redownload("dl_original", &given).unwrap();
    let current = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    assert_ne!(given, current);
    drop(d);
    let d = manager(&rt, &dir, &["offline"]);
    assert_eq!(d.snapshots()[0]["transferInstance"], current);
    assert_eq!(d.remove_instance("dl_original", true, &given, false, false).unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(d.redownload("dl_original", &given).unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(d.cancel_debrid_child("dj_original", "dl_original", Some(&given)).unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(d.cancel_debrid_child("dj_original", "dl_original", None).unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(d.cancel_debrid_child("dj_elsewhere", "dl_original", Some(&current)).unwrap_err().code, ErrorCode::StaleTransfer);
    d.remove_instance("dl_original", false, &current, false, false).unwrap();
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn transfer_instance_link_removal_reports_unproven_finished_file() {
    let (rt, dir) = (rt(), tmp("instance-link-unproven"));
    let d = manager(&rt, &dir, &[]);
    let path = dir.join("legacy.bin");
    std::fs::write(&path, b"keep these bytes").unwrap();
    put(&d, "dl_original", State::Finished, |row| row.name = "legacy.bin".into());
    assert!(d.save());
    let token = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    let removed = d.remove_instance("dl_original", true, &token, false, false).unwrap();
    assert_eq!(removed["files_unconfirmed"], true);
    assert!(d.snapshots().is_empty());
    assert_eq!(std::fs::read(&path).unwrap(), b"keep these bytes");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn transfer_instance_link_retry_keeps_the_admission_across_restart() {
    let (rt, dir) = (rt(), tmp("instance-retry"));
    let d = manager(&rt, &dir, &["offline"]);
    put(&d, "dl_original", State::Error(DlError::Network), |_| {});
    assert!(d.save());
    let original = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    d.retry("dl_original").unwrap();
    assert_eq!(d.snapshots()[0]["transferInstance"], original);
    drop(d);
    let d = manager(&rt, &dir, &["offline"]);
    assert_eq!(d.snapshots()[0]["transferInstance"], original);
    d.remove_instance("dl_original", false, &original, false, false).unwrap();
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn refreshing_a_page_never_promotes_unknown_backup_proof() {
    let page = "https://site.test/watch?v=42";
    let old = DlRecord { page_url: Some(page.into()), ..DlRecord::default() };
    assert!(!keep_page_proof(&old, page));

    let fresh = DlRecord { page_url: Some(page.into()), backup_page_whole: true, ..DlRecord::default() };
    assert!(keep_page_proof(&fresh, page));
    assert!(!keep_page_proof(&fresh, "https://site.test/watch?v=43"));
}

#[test]
fn finished_removal_deletes_only_the_current_saved_name() {
    let (rt, dir) = (rt(), tmp("remove-current"));
    let d = manager(&rt, &dir, &[]);
    let name = "testing (1).bin";
    let path = dir.join(name);
    let moved = dir.join("moved.bin");
    std::fs::write(&path, b"original").unwrap();
    put(&d, "dl_original", State::Finished, |row| {
        row.name = name.into();
        row.part_identity = Some(publication::identity(&std::fs::File::open(&path).unwrap()).unwrap());
    });
    assert!(d.save());
    let token = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    std::fs::rename(&path, &moved).unwrap();
    std::fs::write(&path, b"replacement").unwrap();
    let neighbors = [dir.join("testing.bin"), part_path(&dir, name), sidecar_path(&dir, name)];
    for p in &neighbors { std::fs::write(p, b"unrelated").unwrap(); }
    let result = d.remove_instance("dl_original", true, &token, false, true).unwrap();
    assert!(!path.exists());
    assert_eq!(result["files_unconfirmed"], false);
    assert!(d.snapshots().is_empty());
    assert_eq!(std::fs::read(moved).unwrap(), b"original");
    for p in neighbors { assert_eq!(std::fs::read(p).unwrap(), b"unrelated"); }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn finished_removal_missing_file_leaves_neighbors_alone() {
    for delete in [false, true] {
        let (rt, dir) = (rt(), tmp("remove-missing"));
        let d = manager(&rt, &dir, &[]);
        put(&d, "dl_original", State::Finished, |row| row.name = "testing.bin".into());
        assert!(d.save());
        let token = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
        let neighbor = dir.join("testing.bin.maglev-dl.json");
        std::fs::write(&neighbor, b"not ours").unwrap();
        let result = d.remove_instance("dl_original", delete, &token, false, true).unwrap();
        assert_eq!(result["files_unconfirmed"], false);
        assert!(d.snapshots().is_empty());
        assert_eq!(std::fs::read(neighbor).unwrap(), b"not ours");
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[test]
fn finished_removal_refuses_a_directory_and_keeps_the_row() {
    let (rt, dir) = (rt(), tmp("remove-directory"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_original", State::Finished, |row| row.name = "testing.bin".into());
    assert!(d.save());
    let token = d.snapshots()[0]["transferInstance"].as_str().unwrap().to_owned();
    std::fs::create_dir(dir.join("testing.bin")).unwrap();
    assert!(d.remove_instance("dl_original", true, &token, false, true).is_err());
    assert_eq!(d.snapshots().len(), 1);
    assert!(dir.join("testing.bin").is_dir());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn checked_removal_refuses_unsaved_list_and_can_retry() {
    let rt = rt();
    let id = "dl_original";
    for (label, state, delete) in [
        ("keep", State::Finished, false),
        ("delete", State::Finished, true),
        ("waiting", State::Paused(PauseReason::Storage), false),
        ("undo", State::Paused(PauseReason::User), true),
    ] {
        let dir = tmp(&format!("retire-{label}"));
        let file = dir.join("original.bin");
        std::fs::write(&file, b"user bytes").unwrap();
        let d = manager(&rt, &dir, &[]);
        put(&d, id, state, |r| r.name = "original.bin".into());
        d.inner.lock().news.register(id, true, "h");
        assert!(d.save());
        let key = d.inner.lock().news.key(id).unwrap().to_owned();
        let token = d.inner.lock().records[id].transfer_instance.clone().unwrap();
        let stored = std::fs::read(dir.join(STORE_FILE)).unwrap();
        d.list_write_limit_test.store(0, Ordering::Relaxed);
        let result = d.remove_instance(id, delete, &token, false, label != "undo");
        let err = result.expect_err("removal was acknowledged before the list was saved");
        assert_eq!(err.code, ErrorCode::StorageUnavailable);
        assert_eq!(std::fs::read(&file).unwrap(), b"user bytes", "{label}");
        {
            let inner = d.inner.lock();
            assert_eq!(inner.records[id].state, state);
            assert_eq!(inner.news.key(id), Some(key.as_str()));
        }
        assert_eq!(stored, std::fs::read(dir.join(STORE_FILE)).unwrap());
        d.list_write_limit_test.store(u32::MAX, Ordering::Relaxed);
        d.remove_instance(id, delete, &token, false, label != "undo").unwrap();
        assert!(d.snapshots().is_empty());
        let disk = parse_store(&std::fs::read(dir.join(STORE_FILE)).unwrap());
        assert!(disk.records.is_empty());
        assert!(disk.news.key(id).is_none());
        if label == "delete" {
            assert!(!file.exists());
        } else {
            assert_eq!(std::fs::read(&file).unwrap(), b"user bytes");
        }
        drop(d);
        let reopened = manager(&rt, &dir, &[]);
        assert!(reopened.snapshots().is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[test]
fn checked_removal_reports_unlink_when_the_final_list_rename_fails() {
    let rt = rt();
    let dir = tmp("remove-late-failure");
    let id = "dl_original";
    let d = manager(&rt, &dir, &[]);
    put(&d, id, State::Finished, |r| r.name = "original.bin".into());
    let file = dir.join("original.bin");
    std::fs::write(&file, b"original").unwrap();
    assert!(d.save());
    let token = d.inner.lock().records[id].transfer_instance.clone().unwrap();
    let store = dir.join(STORE_FILE);
    let saved = dir.join("saved-list");
    std::fs::rename(&store, &saved).unwrap();
    std::fs::create_dir(&store).unwrap();
    let err = d.remove_instance(id, true, &token, false, true).unwrap_err();
    assert_eq!(err.code, ErrorCode::StorageUnavailable);
    assert!(!file.exists());
    assert_eq!(d.snapshots().len(), 1);
    assert!(err.message.contains("file is gone"));
    std::fs::remove_dir(&store).unwrap();
    std::fs::rename(&saved, &store).unwrap();
    std::fs::write(&file, b"replacement").unwrap();
    d.remove_instance(id, false, &token, false, true).unwrap();
    assert_eq!(std::fs::read(&file).unwrap(), b"replacement");
    assert!(d.snapshots().is_empty());
    drop(d);
    assert!(manager(&rt, &dir, &[]).snapshots().is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn checked_removal_retains_a_debrid_child_when_the_list_cannot_be_saved() {
    let rt = rt();
    let dir = tmp("child-removal-write");
    let d = manager(&rt, &dir, &[]);
    let id = "dl_child";
    put(&d, id, State::Queued, |r| r.debrid_job_id = Some("dj_1".into()));
    assert!(d.save());
    let token = d.inner.lock().records[id].transfer_instance.clone().unwrap();
    let saved = std::fs::read(dir.join(STORE_FILE)).unwrap();
    d.list_write_limit_test.store(0, Ordering::Relaxed);
    let err = d.cancel_debrid_child("dj_1", id, Some(&token)).unwrap_err();
    assert_eq!(err.code, ErrorCode::StorageUnavailable);
    assert_eq!(d.inner.lock().records[id].state, State::Queued);
    assert_eq!(saved, std::fs::read(dir.join(STORE_FILE)).unwrap());
    d.list_write_limit_test.store(u32::MAX, Ordering::Relaxed);
    d.cancel_debrid_child("dj_1", id, Some(&token)).unwrap();
    assert!(d.snapshots().is_empty());
    drop(d);
    assert!(manager(&rt, &dir, &[]).snapshots().is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn manual_link_action_reports_an_unsaved_revocation_until_retry() {
    let rt = rt();
    for resume in [false, true] {
        let dir = tmp(if resume { "manual-resume-save" } else { "manual-pause-save" });
        let d = manager(&rt, &dir, &["offline"]);
        let result = d.add("https://fixture.invalid/clip.bin", r#"{"paused":true,"restore_from_backup":true}"#).unwrap();
        let id = result.id;
        let token = result.transfer_instance.unwrap();
        let action = || if resume { d.resume(&id).map(|_| ()) } else { d.pause_by_hand(&id) };
        d.list_write_limit_test.store(0, Ordering::Relaxed);
        for _ in 0..2 {
            assert_eq!(action().unwrap_err().code, ErrorCode::StorageUnavailable);
            assert!(d.resume_restored(&id, &token).is_err());
            assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::User)));
        }
        d.list_write_limit_test.store(u32::MAX, Ordering::Relaxed);
        action().unwrap();
        drop(d);
        let reopened = manager(&rt, &dir, &["offline"]);
        assert!(reopened.resume_restored(&id, &token).is_err());
        drop(reopened);
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[test]
fn manual_link_failed_resume_anyway_preserves_network_rule() {
    let (rt, dir) = (rt(), tmp("restore-manual-wifi"));
    let d = manager(&rt, &dir, &["wifi_only"]);
    let result = d.add("https://fixture.invalid/clip.bin", r#"{"paused":true,"restore_from_backup":true}"#).unwrap();
    let id = result.id;
    let token = result.transfer_instance.unwrap();
    d.resume_restored(&id, &token).unwrap();
    d.govern();
    assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::Network)));
    d.list_write_limit_test.store(0, Ordering::Relaxed);
    assert_eq!(d.resume_anyway(&id).unwrap_err().code, ErrorCode::StorageUnavailable);
    assert!(!d.inner.lock().records[&id].allowed_anyway);
    d.govern();
    assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::Network)));
    assert!(d.resume_restored(&id, &token).is_err());
    drop(d);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn snapshots_order_ties_and_keep_session_details_private() {
    let (rt, dir) = (rt(), tmp("snapshot_frame"));
    let d = manager(&rt, &dir, &[]);
    for id in ["dl_b", "dl_a"] {
        put(&d, id, State::Downloading, |r| {
            r.added_at = 123;
            r.size = Some(110);
            r.held = 10;
        });
    }
    d.update("dl_a", |_, live| {
        live.cookie = Some("hidden_cookie".into());
        live.bps = 20;
    });
    d.inner.lock().live.remove("dl_b");
    let rows = d.snapshots();
    assert_eq!(rows[0]["id"], "dl_a");
    assert_eq!(rows[0]["eta"], 5);
    assert_eq!(rows[0]["boost_off"], true);
    assert!(!rows[0].to_string().contains("hidden_cookie"));
    assert_eq!(rows[1]["id"], "dl_b");
    assert_eq!(rows[1]["down_bps"], 0);
    assert_eq!(rows[1]["segments_active"], 1);
    let _ = std::fs::remove_dir_all(dir);
}

#[derive(Clone, Copy, PartialEq)]
enum ProbeCase { LowSpace, Fresh, Deferred, Inspected, Paused, Queued, Truncated, OneByte }

fn inspected_payload(size: usize) -> Vec<u8> {
    let mut bytes: Vec<u8> = (0..size).map(|i| (i % 251) as u8).collect();
    // This looks like the beginning of a playlist until the next read.
    bytes[..6].copy_from_slice(b"#EXTM3");
    bytes
}

async fn ignored_range_probe_download(tag: &str, case: ProbeCase, segments: u32) {
    let paused = case == ProbeCase::Paused;
    let truncated = case == ProbeCase::Truncated;
    let one_byte = case == ProbeCase::OneByte;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const SIZE: usize = 64 * 1024;
    let dir = tmp(tag);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/probe.bin", listener.local_addr().unwrap());
    let requests = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let seen = requests.clone();
    let server = tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let seen = seen.clone();
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut buf = [0; 1024];
                while !head.windows(4).any(|part| part == b"\r\n\r\n") {
                    let Ok(n) = socket.read(&mut buf).await else { return };
                    if n == 0 {
                        return;
                    }
                    head.extend_from_slice(&buf[..n]);
                }
                let first = {
                    let mut seen = seen.lock().unwrap();
                    seen.push(String::from_utf8_lossy(&head).to_ascii_lowercase());
                    seen.len() == 1
                };
                // The origin ignores Range. A fresh request serves distinguishable bytes.
                let declared = if first && one_byte { 1 } else { SIZE };
                let header = format!("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {declared}\r\nAccept-Ranges: none\r\nConnection: close\r\n\r\n");
                if socket.write_all(header.as_bytes()).await.is_ok() {
                    let len = if first && truncated { SIZE / 2 } else { declared };
                    if first && case == ProbeCase::Inspected {
                        let bytes = inspected_payload(len);
                        let _ = socket.write_all(&bytes[..6]).await;
                        tokio::time::sleep(Duration::from_millis(10)).await;
                        let _ = socket.write_all(&bytes[6..]).await;
                    } else {
                        let byte = if first { 0x31 } else { 0x72 };
                        let _ = socket.write_all(&vec![byte; len]).await;
                    }
                    let _ = socket.shutdown().await;
                }
            });
        }
    });

    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
    if case == ProbeCase::LowSpace {
        *d.space_test.lock() = Some(Space { free: GIB + SIZE as u64 - 1, total: 64 * GIB });
    }
    if case == ProbeCase::Queued {
        d.set_max_active(1);
        put(&d, "active", State::Downloading, |r| r.name = "active.bin".into());
    }
    if case == ProbeCase::Deferred {
        d.set_blocked(&tags(&["wifi_only"]));
    }
    let opts = format!(r#"{{"segments":{segments},"paused":{paused}}}"#);
    let id = d.add(&url, &opts).unwrap().id;
    if case == ProbeCase::Deferred {
        assert_eq!(d.state_of(&id), Some(State::Paused(PauseReason::Network)));
        assert!(requests.lock().unwrap().is_empty());
        d.set_blocked(&[]);
    }
    let wait_for = |state| {
        let d = d.clone();
        let id = id.clone();
        async move {
            tokio::time::timeout(Duration::from_secs(15), async {
                loop {
                    let current = d.state_of(&id);
                    if current == Some(state) {
                        break;
                    }
                    assert!(!matches!(current, Some(State::Error(_))), "{current:?}");
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            }).await.unwrap_or_else(|_| panic!("never reached {state:?}: {:?}", d.state_of(&id)));
        }
    };

    if paused {
        wait_for(State::Paused(PauseReason::User)).await;
        assert_eq!(requests.lock().unwrap().len(), 1);
        assert_eq!(d.update(&id, |r, _| r.held), Some(0));
        assert!(!dir.join("probe.bin").exists());
        d.resume(&id).unwrap();
    }

    if case == ProbeCase::LowSpace {
        wait_for(State::Paused(PauseReason::Storage)).await;
        assert_eq!(d.update(&id, |r, _| (r.held, r.size)), Some((0, Some(SIZE as u64))));
        assert!(!dir.join("probe.bin").exists());
        assert!(!part_path(&dir, "probe.bin").exists());
        assert_eq!(requests.lock().unwrap().len(), 1);
        server.abort();
        let _ = std::fs::remove_dir_all(&dir);
        return;
    }
    if case == ProbeCase::Queued {
        wait_for(State::Queued).await;
        assert_eq!(requests.lock().unwrap().len(), 1);
        assert!(!dir.join("probe.bin").exists());
        d.set_max_active(2);
    }
    let needs_second_get = !matches!(case, ProbeCase::Fresh | ProbeCase::Deferred | ProbeCase::Inspected);
    if one_byte {
        // A normal GET that contradicts the probe must retain the size check.
        wait_for(State::Error(DlError::FileChanged)).await;
        assert!(!dir.join("probe.bin").exists());
    } else {
        wait_for(State::Finished).await;
        let expected = match case {
            ProbeCase::Inspected => inspected_payload(SIZE),
            ProbeCase::Fresh | ProbeCase::Deferred => vec![0x31; SIZE],
            _ => vec![0x72; SIZE],
        };
        let actual = std::fs::read(dir.join("probe.bin")).unwrap();
        assert_eq!(actual.len(), expected.len());
        assert_eq!(actual.iter().zip(expected).position(|(a, b)| *a != b), None, "first differing byte");
    }
    let seen = requests.lock().unwrap();
    assert_eq!(seen.len(), if needs_second_get { 2 } else { 1 }, "{seen:?}");
    assert!(seen[0].starts_with("get ") && seen[0].contains("\r\nrange: bytes=0-0\r\n"));
    if needs_second_get {
        assert!(seen[1].starts_with("get ") && !seen[1].contains("\r\nrange:"));
    }
    server.abort();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_reuses_the_whole_probe_response_from_a_server_that_ignores_range() {
    ignored_range_probe_download("auto-probe-whole", ProbeCase::Fresh, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn deferred_first_probe_reuses_the_body_after_wifi_returns() {
    ignored_range_probe_download("auto-deferred", ProbeCase::Deferred, 0).await;
    ignored_range_probe_download("manual-deferred", ProbeCase::Deferred, 8).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_replays_a_split_manifest_prefix_once() {
    ignored_range_probe_download("auto-probe-inspected", ProbeCase::Inspected, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_paused_drops_the_probe_and_fetches_a_fresh_body_on_resume() {
    ignored_range_probe_download("auto-probe-paused", ProbeCase::Paused, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_replaces_a_truncated_whole_probe_without_publishing_its_prefix() {
    ignored_range_probe_download("auto-probe-short", ProbeCase::Truncated, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_does_not_publish_a_one_byte_200_as_the_whole_file() {
    ignored_range_probe_download("auto-probe-one-byte", ProbeCase::OneByte, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auto_add_drops_a_whole_probe_when_no_slot_is_available() {
    ignored_range_probe_download("auto-probe-queued", ProbeCase::Queued, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_storage_budget_before_consuming_a_probe_body() {
    ignored_range_probe_download("probe-reserve", ProbeCase::LowSpace, 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn manual_connections_reuse_a_whole_probe_only_on_fresh_admission() {
    for (tag, case) in [
        ("manual-fresh", ProbeCase::Fresh),
        ("manual-inspected", ProbeCase::Inspected),
        ("manual-paused", ProbeCase::Paused),
        ("manual-queued", ProbeCase::Queued),
        ("manual-short", ProbeCase::Truncated),
        ("manual-one", ProbeCase::OneByte),
        ("manual-reserve", ProbeCase::LowSpace),
    ] {
        ignored_range_probe_download(tag, case, 8).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_storage_budget_on_body_headers_counts_other_writers() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let dir = tmp("body-reserve");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/late.bin", listener.local_addr().unwrap());
    let d = Downloads::build(tokio::runtime::Handle::current(), None, &dir, &dir, None, vec![]);
    *d.space_test.lock() = Some(Space { free: GIB + 10, total: 64 * GIB });
    put(&d, "other", State::Downloading, |r| {
        r.size = Some(7);
        r.held = 4;
        r.name = "other.bin".into();
    });
    put(&d, "late", State::Downloading, |r| {
        r.name = "late.bin".into();
        r.url = url;
    });
    let task = tokio::spawn(d.clone().transfer("late".into()));
    let (mut socket, _) = tokio::time::timeout(Duration::from_secs(5), listener.accept()).await.unwrap().unwrap();
    let mut buf = [0; 1024];
    assert!(socket.read(&mut buf).await.unwrap() > 0);
    socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\noriginal").await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), task).await.unwrap().unwrap();
    assert_eq!(d.state_of("late"), Some(State::Paused(PauseReason::Storage)));
    assert_eq!(d.update("late", |r, _| (r.size, r.held)), Some((Some(8), 0)));
    assert!(!dir.join("late.bin").exists());
    *d.space_test.lock() = Some(Space { free: GIB + 11, total: 64 * GIB });
    assert_eq!(d.resume_admission("late"), Admitted::GO);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn late_storage_budget_rechecks_a_direct_queue_when_a_slot_opens() {
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let dir = tmp("queue-reserve");
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 1434 * MIB, total: 64 * GIB });
    put(&d, "large", State::Queued, |r| r.size = Some(500 * MIB));
    d.pump();
    assert_eq!(d.state_of("large"), Some(State::Paused(PauseReason::Storage)));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn late_storage_budget_gives_the_oldest_queued_writer_first_claim() {
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let dir = tmp("queue-reserve-order");
    let d = manager(&rt, &dir, &[]);
    *d.space_test.lock() = Some(Space { free: 2 * GIB, total: 64 * GIB });
    for (id, added) in [("first", 1), ("second", 2)] {
        put(&d, id, State::Queued, |r| {
            r.size = Some(GIB);
            r.added_at = added;
        });
    }
    d.max_active.store(2, Ordering::Relaxed);
    d.pump();
    assert_eq!(d.state_of("first"), Some(State::Downloading));
    assert_eq!(d.state_of("second"), Some(State::Paused(PauseReason::Storage)));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn finished_history_leaves_queued_work_and_rule_holds_intact() {
    let (rt, dir) = (rt(), tmp("finished_pump"));
    let d = manager(&rt, &dir, &[]);
    d.set_target_free(TARGET_NOT_STAGING);
    for i in 0..128 {
        put(&d, &format!("dl_done_{i}"), State::Finished, |_| {});
    }
    d.pump();
    let release = hold_worker(&rt);
    put(&d, "dl_wait", State::Queued, |_| {});
    put(&d, "dl_user", State::Paused(PauseReason::User), |_| {});
    d.set_blocked(&tags(&["battery"]));
    assert_eq!(d.state_of("dl_wait"), Some(State::Paused(PauseReason::Battery)));
    d.set_blocked(&[]);
    assert_eq!(d.state_of("dl_wait"), Some(State::Downloading));
    assert_eq!(d.state_of("dl_user"), Some(State::Paused(PauseReason::User)));
    assert_eq!(d.inner.lock().records.values().filter(|r| r.state == State::Finished).count(), 128);
    d.shutdown();
    drop(release);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn finished_history_rechecks_restarted_jobs_during_a_rule_lift() {
    for held in [false, true] {
        let (rt, dir) = (rt(), tmp(if held { "late_hold" } else { "late_queue" }));
        let d = manager(&rt, &dir, &["wifi_only"]);
        let release = hold_worker(&rt);
        d.set_target_free(TARGET_NOT_STAGING);
        d.max_active.store(1, Ordering::Relaxed);
        *d.space_test.lock() = Some(Space { free: 3 * GIB, total: 64 * GIB });
        put(&d, "dl_old", State::Finished, |r| r.added_at = 1);
        put(&d, "dl_new", State::Paused(PauseReason::Network), |r| {
            r.paused_tag = Some("wifi_only".into());
            r.added_at = 2;
        });
        // The writer read falls between the initial snapshot and the second rule check.
        let weak = Arc::downgrade(&d);
        d.set_torrent_writers(Box::new(move || {
            let d = weak.upgrade().unwrap();
            let mut inner = d.inner.lock();
            let old = inner.records.get_mut("dl_old").unwrap();
            if old.state == State::Finished {
                old.state = if held { State::Resolving } else { State::Queued };
            }
            Vec::new()
        }));
        d.set_blocked(&if held { tags(&["battery"]) } else { Vec::new() });
        if held {
            assert_eq!(d.state_of("dl_old"), Some(State::Paused(PauseReason::Battery)));
        } else {
            assert_eq!(d.state_of("dl_old"), Some(State::Downloading));
            assert_eq!(d.state_of("dl_new"), Some(State::Queued));
        }
        d.shutdown();
        drop(release);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

// A row that is gone can't be asked to delete its file again, so it stays, with its file, while Android refuses.
#[test]
fn a_link_stays_in_the_list_while_android_refuses_to_delete_its_file() {
    let (rt, dir) = (rt(), tmp("refused-delete"));
    let folder = dir.join("Films");
    std::fs::create_dir_all(&folder).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    let rows = [
        ("dl_done", State::Finished, "done.bin", "done.bin"),
        ("dl_kept", State::Finished, "kept.bin", "kept.bin"),
        ("dl_part", State::Paused(PauseReason::User), "part.mp4", "part.mp4.part"),
        ("dl_lost", State::Finished, "lost.bin", ""),
    ];
    for (id, state, name, file) in rows {
        if !file.is_empty() { std::fs::write(folder.join(file), b"bytes").unwrap(); }
        put(&d, id, state, |r| {
            r.folder = folder.to_string_lossy().into_owned();
            r.name = name.into();
            if id == "dl_part" {
                r.stream = Some(StreamRec {
                    kind: StreamKind::Hls,
                    variant_id: "v1".into(),
                    audio_id: None,
                    segments_done: 1,
                    segments_total: 9,
                    chunks: 0,
                });
            }
        });
    }
    let remove = |id: &str, delete: bool| {
        assert!(d.save());
        let token = d.update(id, |r, _| r.transfer_instance.clone()).flatten().unwrap();
        d.remove_instance(id, delete, &token, false, true)
    };
    let shared = crate::folder_access::tests::Shared::new(&folder);
    if shared.close() {
        for id in ["dl_done", "dl_part"] {
            assert_eq!(remove(id, true).unwrap_err().code, ErrorCode::AllFilesAccessOff, "{id}");
        }
        assert_eq!(d.cancel_unfinished("dl_part").unwrap_err().code, ErrorCode::AllFilesAccessOff);
        assert_eq!(d.state_of("dl_done"), Some(State::Finished));
        assert_eq!(d.state_of("dl_part"), Some(State::Paused(PauseReason::User)));
        assert!(folder.join("done.bin").exists() && folder.join("part.mp4.part").exists());
        // Nothing to delete, or nothing asked to be: the row goes as ever.
        remove("dl_lost", true).unwrap();
        remove("dl_kept", false).unwrap();
        assert!(folder.join("kept.bin").exists());
        shared.open();
        for id in ["dl_done", "dl_part"] {
            let result = remove(id, true).unwrap();
            assert_eq!(result["files_unconfirmed"], id == "dl_part");
            assert_eq!(d.state_of(id), None, "{id}");
        }
        assert!(!folder.join("done.bin").exists());
        assert_eq!(std::fs::read(folder.join("part.mp4.part")).unwrap(), b"bytes");
    }
    drop(shared);
    // Refused for another reason than this access: the row stays all the same, and the answer is a plain refusal.
    std::fs::write(folder.join("done.bin"), b"bytes").unwrap();
    put(&d, "dl_other", State::Finished, |r| {
        r.folder = folder.to_string_lossy().into_owned();
        r.name = "done.bin".into();
    });
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o555)).unwrap();
    if std::fs::write(folder.join("probe"), b"").is_err() {
        assert_eq!(remove("dl_other", true).unwrap_err().code, ErrorCode::Permission);
        assert_eq!(d.state_of("dl_other"), Some(State::Finished));
        assert!(folder.join("done.bin").exists());
    }
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
    remove("dl_other", true).unwrap();
    assert!(!folder.join("done.bin").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

// Pulling the card out makes a write fail in one of several ways, by the moment. The download waits for the card, says so,
// and goes on by itself when the card is back.
#[test]
fn a_link_waits_for_its_card() {
    let (rt, dir) = (rt(), tmp("card-out"));
    let card = crate::folder_access::tests::Card::new(&dir.join("card"));
    let folder = dir.join("card/Films");
    std::fs::create_dir_all(&folder).unwrap();
    let d = manager(&rt, &dir, &["wifi_only"]);
    let failures = [
        ("dl_refused", State::Downloading, Event::Eacces),
        ("dl_gone", State::Downloading, Event::StorageGone),
        ("dl_cut", State::Downloading, Event::Transient { attempts: MAX_ATTEMPTS }),
        ("dl_join", State::Verifying, Event::MuxFailed),
    ];
    for (id, state, _) in failures {
        put(&d, id, state, |r| r.folder = folder.to_string_lossy().into_owned());
    }
    // Failed while the card's folder was still there.
    put(&d, "dl_early", State::Downloading, |r| r.folder = folder.to_string_lossy().into_owned());
    d.dispatch("dl_early", Event::StorageGone);
    assert_eq!(d.state_of("dl_early"), Some(State::Error(DlError::StorageUnavailable)));
    card.pull();
    for (id, _, ev) in failures {
        d.dispatch(id, ev);
    }
    // The drive that is left has room, which says nothing about the card.
    d.govern();
    d.govern();
    for id in ["dl_refused", "dl_gone", "dl_cut", "dl_join", "dl_early"] {
        assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::Storage)), "{id}");
        assert_eq!(tag_of(&d, id).as_deref(), Some("storage_unavailable"), "{id}");
        assert!(d.inner.lock().records[id].error.is_none(), "{id}: a missing card is no missing access and no failure");
    }
    card.put_back();
    // Wi-Fi only holds what is let go here, so nothing downloads.
    d.govern();
    for id in ["dl_refused", "dl_gone", "dl_cut", "dl_join", "dl_early"] {
        assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::Network)), "{id}");
    }
    drop(card);
    let _ = std::fs::remove_dir_all(&dir);
}

// Android can take the access to a folder away while a download writes there: files that are there can still be read and
// written, a new one is refused. The download waits for the access and goes on by itself, it never fails.
#[test]
fn a_link_waits_for_the_access_to_its_folder() {
    let (rt, dir) = (rt(), tmp("access-off"));
    let folder = dir.join("Films");
    std::fs::create_dir_all(&folder).unwrap();
    let shared = crate::folder_access::tests::Shared::new(&folder);
    let d = manager(&rt, &dir, &["wifi_only"]);
    let refusals = [
        ("dl_open", State::Downloading, Event::Eacces),
        ("dl_gone", State::Downloading, Event::StorageGone),
        ("dl_join", State::Verifying, Event::MuxFailed),
    ];
    for (id, state, _) in refusals {
        put(&d, id, state, |r| r.folder = folder.to_string_lossy().into_owned());
    }
    let code = |id: &str| d.inner.lock().records[id].error.as_ref().map(|e| e.code.clone());
    if shared.close() {
        for (id, _, ev) in refusals {
            d.dispatch(id, ev);
            assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::Storage)), "{id}");
            assert_eq!(tag_of(&d, id).as_deref(), Some("storage_unavailable"), "{id}");
            assert_eq!(code(id).as_deref(), Some("ALL_FILES_ACCESS_OFF"), "{id}");
        }
        d.govern();
        assert_eq!(code("dl_open").as_deref(), Some("ALL_FILES_ACCESS_OFF"), "the folder is still closed");
        // Your pause wins and is no longer about the folder.
        d.dispatch("dl_gone", Event::UserPause);
        assert_eq!(code("dl_gone"), None);
        shared.open();
        // Wi-Fi only holds what is let go here, so nothing downloads.
        d.govern();
        for id in ["dl_open", "dl_join"] {
            assert_eq!(d.state_of(id), Some(State::Paused(PauseReason::Network)), "{id}");
            assert_eq!(code(id), None, "{id}");
        }
        assert_eq!(d.state_of("dl_gone"), Some(State::Paused(PauseReason::User)));
        // The same refusal in an open folder is a failure as before.
        put(&d, "dl_other", State::Downloading, |r| r.folder = folder.to_string_lossy().into_owned());
        d.dispatch("dl_other", Event::Eacces);
        assert_eq!(d.state_of("dl_other"), Some(State::Error(DlError::Permission)));
    }
    drop(shared);
    let _ = std::fs::remove_dir_all(&dir);
}
