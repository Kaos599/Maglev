use super::*;

#[test]
fn address_in_use_is_detected_case_insensitively() {
    assert!(is_addr_in_use("error starting TCP listener: Address already in use (os error 98)"));
    assert!(is_addr_in_use("address already in use"));
    assert!(!is_addr_in_use("permission denied"));
}

#[test]
fn busy_port_warning_matches_the_contract() {
    assert_eq!(
        busy_port_warning(6881),
        "Port 6881 is used by another app, so Maglev picked a free port for now. Change it in Settings > Network > Incoming port if you need a fixed one."
    );
}

#[test]
fn warnings_join_with_a_space() {
    assert_eq!(join_warnings(None, "b".into()), "b");
    assert_eq!(join_warnings(Some("a.".into()), "b".into()), "a. b");
}

#[test]
fn free_port_config_changes_only_the_port() {
    let mut cfg = NativeConfig::default();
    cfg.listen_port = 6881;
    cfg.enable_upnp = !cfg.enable_upnp;
    cfg.download_limit_bps = 1234;
    let retry = free_port_config(&cfg);
    assert_eq!(retry.listen_port, 0);
    let mut expect = cfg.clone();
    expect.listen_port = 0;
    assert_eq!(retry, expect);
    assert_eq!(cfg.listen_port, 6881);
}

#[test]
fn session_start_error_keeps_the_busy_port_message_when_retry_fails() {
    let e = session_start_error("Address already in use");
    assert!(e.message.contains("already in use"));
    assert!(session_start_error("boom").message.contains("couldn't start"));
}

// A magnet's `xs` link is untrusted: it is never fetched over http or from the local network.
#[test]
fn a_magnet_exact_source_is_never_fetched_from_http_or_the_local_network() {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    for url in [
        "http://example.com/a.torrent",
        "https://127.0.0.1/a.torrent",
        "https://192.168.1.1/a.torrent",
        "https://localhost/a.torrent",
        "https://[::1]/a.torrent",
        "https://127.1/a.torrent",
        "https://0x7f.0.0.1/a.torrent",
        "https://198.18.0.1/a.torrent",
        "ftp://example.com/a.torrent",
    ] {
        assert!(rt.block_on(super::add::fetch_exact_source(url, None)).is_err(), "{url} was fetched");
    }
    // Behind a proxy the name is resolved by the proxy, so the link is skipped rather than fetched unchecked.
    assert!(rt.block_on(super::add::fetch_exact_source("https://example.com/a.torrent", Some("socks5h://127.0.0.1:9"))).is_err());

    // A .torrent's `url-list` is as untrusted as a magnet's `ws`: local, http and credentialed seeds are dropped, and
    // the client the seed workers use refuses plain http (an IP literal skips the name resolver, so https only is
    // what stops it).
    let list = ["http://192.168.1.1/f", "http://127.0.0.1:8080/", "https://10.0.0.5/", "https://localhost/x",
        "https://user:pw@mirror.example.org/", "http://mirror.example.org/", "https://[::1]/", "https://198.18.0.1/", "https://[2001:db8::1]/", "https://mirror.example.org/pub/"];
    let mut bytes = b"d4:infod6:lengthi1e4:name1:a12:piece lengthi16384e6:pieces20:AAAAAAAAAAAAAAAAAAAAe8:url-listl".to_vec();
    for u in list {
        bytes.extend_from_slice(format!("{}:{}", u.len(), u).as_bytes());
    }
    bytes.extend_from_slice(b"ee");
    let kept = super::add::web_seeds_for(&["https://magnet.example.org/".to_string(), "https://192.168.1.1/".to_string(), "https://203.0.113.9/".to_string()], &bytes);
    assert_eq!(kept, vec!["https://magnet.example.org/".to_string(), "https://mirror.example.org/pub/".to_string()]);

    rt.block_on(async {
        let client = super::add::public_https_client(None, Some(Duration::from_secs(5))).unwrap();
        for url in ["http://localhost:9/", "http://127.0.0.1:9/", "http://mirror.example.org/"] {
            assert!(client.get(url).send().await.is_err(), "{url} was requested");
        }
    });
}

#[test]
fn file_urls_escape_url_syntax_characters() {
    assert_eq!(file_url("/a/b.txt"), "file:///a/b.txt");
    assert_eq!(file_url("/a b/c#d?e%f"), "file:///a%20b/c%23d%3Fe%25f");
}

#[test]
fn web_seed_host_drops_scheme_path_and_credentials() {
    assert_eq!(web_seed_host("https://mirror.example.org/pub/x.iso"), "mirror.example.org");
    assert_eq!(web_seed_host("http://u:p@host.test:8080/a?b=1"), "host.test:8080");
    assert_eq!(web_seed_host("http://[::1]:80/"), "[::1]:80");
    assert_eq!(web_seed_host("http://host.test"), "host.test");
}

#[test]
fn rates_need_a_sample_at_least_200ms_old() {
    let t0 = Instant::now();
    assert_eq!(rates_since(None, t0, 100, 50), (0, 0));
    assert_eq!(rates_since(Some(&(0, 0, t0)), t0, 100, 50), (0, 0));
    let later = t0 + Duration::from_secs(2);
    assert_eq!(rates_since(Some(&(100, 0, t0)), later, 300, 40), (100, 20));
}

#[test]
fn bps_zero_means_unlimited_and_large_values_clamp() {
    assert!(nonzero_bps(0).is_none());
    assert_eq!(nonzero_bps(1000).unwrap().get(), 1000);
    assert_eq!(nonzero_bps(u64::MAX).unwrap().get(), u32::MAX);
}

#[test]
fn apply_meta_action_skips_when_user_gen_changed() {
    let mut m = TorrentMeta::default();
    m.paused_by = Some(PAUSED_BY_USER.to_string());
    m.user_gen = 2;
    // Stale snapshot (gen 1) must not relabel a user pause as wifi_only or resume it.
    assert!(!apply_meta_action(
        &mut m,
        1,
        &Action::Pause { id: "a".into(), reason: "wifi_only".into() }
    ));
    assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER));
    assert!(!apply_meta_action(&mut m, 1, &Action::Resume { id: "a".into() }));
    assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER));
    assert!(!apply_meta_action(&mut m, 1, &Action::Queue { id: "a".into() }));
    assert!(!m.queued);
    assert!(!apply_meta_action(&mut m, 1, &Action::Park { id: "a".into() }));
    assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER));

    // Matching generation applies cleanly.
    assert!(apply_meta_action(&mut m, 2, &Action::Queue { id: "a".into() }));
    assert_eq!(m.paused_by, None);
    assert!(m.queued);
    assert!(apply_meta_action(
        &mut m,
        2,
        &Action::Pause { id: "a".into(), reason: "wifi_only".into() }
    ));
    assert_eq!(m.paused_by.as_deref(), Some("wifi_only"));
    assert!(!m.queued);
}

fn admission_fixture(label: &str, check: impl FnOnce(&Arc<MaglevEngine>, Resolved)) {
    let base = std::env::temp_dir().join(format!("maglev-admission-{label}-{}-{}", std::process::id(), now_ms()));
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    engine.tick_task.lock().take().unwrap().abort();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    let file = base.join("a.torrent");
    std::fs::write(&file, b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee").unwrap();
    let source = Source::File(file.to_string_lossy().into_owned());
    let resolved = engine.run(OP_TIMEOUT, engine.resolve_source(&source, "", None)).unwrap().unwrap();
    check(&engine, resolved);
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(base);
}

fn blocked_store_runtime() -> (Runtime, std::sync::mpsc::Sender<()>) {
    // Reserve the only blocking worker for the first poll. The JSON store's file open
    // must yield after publication, before librqbit calls start(paused = true).
    let io = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1).max_blocking_threads(1).enable_all().build().unwrap();
    let (release, wait) = std::sync::mpsc::channel::<()>();
    drop(io.spawn_blocking(move || { let _ = wait.recv(); }));
    (io, release)
}

fn suspend_at_store<F: Future>(mut add: std::pin::Pin<&mut F>) -> Runtime {
    let (io, release) = blocked_store_runtime();
    io.block_on(async { assert!(futures::poll!(add.as_mut()).is_pending()) });
    drop(release);
    io
}

#[test]
fn resume_during_initial_check_wakes_the_planner() {
    check_initial_resume("check-wake", false);
}

#[test]
fn slow_initial_check_resumes_on_the_periodic_pass_after_wake_timeout() {
    check_initial_resume("check-timeout", true);
}

fn check_initial_resume(label: &str, slow: bool) {
    admission_fixture(label, |engine, resolved| {
        // Hold the only async worker so the spawned check waits for the first
        // tick. The caller drives add_resolved and the blocking pool handles I/O.
        let io = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let (ready, started) = std::sync::mpsc::channel();
        let (release, wait) = std::sync::mpsc::channel::<()>();
        io.spawn(async move {
            ready.send(()).unwrap();
            let _ = wait.recv();
        });
        started.recv().unwrap();
        let id = &resolved.info_hash;
        engine.meta.lock().insert(id, TorrentMeta {
            added_at: now_secs(), timing: Timing::new(), queued: true, ..Default::default()
        });
        io.block_on(engine.add_resolved(&resolved, &AddOptions::default())).unwrap();
        let h = engine.find(MaglevEngine::parse_id(id).unwrap().1).unwrap();
        assert_eq!(rq_state(&h.stats()), RqState::Initializing { paused: true });
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert_eq!(rq_state(&h.stats()), RqState::Initializing { paused: false });
        if slow {
            // Only the waiter owns a clone of this Notify. Keep the check suspended
            // until that task has timed out, so completion cannot send a wake.
            engine.run(OP_TIMEOUT, async {
                while Arc::strong_count(&engine.check_wake) > 1 {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            }).unwrap();
        }
        drop(release);
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        assert_eq!(rq_state(&h.stats()), RqState::Paused);
        // Exercise the real select loop. For a quick check the first scheduled
        // pass is beyond the test deadline, so only a wake can finish the test.
        engine.start_tick_loop(if slow { Duration::ZERO } else { OP_TIMEOUT * 2 });
        engine.run(OP_TIMEOUT, async {
            while rq_state(&h.stats()) != RqState::Live {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).unwrap();
        assert!(!h.stats().finished);
    });
}

#[test]
fn governance_waits_for_initial_admission_before_resuming() {
    admission_fixture("start", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.meta.lock().insert(id, TorrentMeta {
            added_at: now_secs(), timing: Timing::new(), queued: true, ..Default::default()
        });

        let opts = AddOptions::default();
        let mut add = Box::pin(engine.add_resolved(&resolved, &opts));
        let _io = suspend_at_store(add.as_mut());
        let h = engine.find(hash).expect("handle published before store finished");
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        // On the broken design let the premature check reach Live before resuming the add.
        let early = !h.is_paused();
        if early {
            engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        }
        let outcome = engine.run(OP_TIMEOUT, add).unwrap().unwrap();
        assert!(matches!(outcome, AddOutcome::Added { .. }));
        assert!(!early, "governance started a handle still owned by add_resolved");
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        assert!(h.is_paused());
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert_eq!(rq_state(&h.stats()), RqState::Live);
        assert_eq!(engine.handles().len(), 1);
        assert!(engine.meta.lock().contains(id));
    });
}

#[test]
fn initial_admission_rejects_a_snapshot_after_store_failure() {
    admission_fixture("stale", |engine, resolved| {
        // Force the actual JSON flush to fail after the session published the handle.
        std::fs::create_dir(engine.session_dir.join("session.json.tmp")).unwrap();
        let opts = AddOptions::default();
        let mut add = Box::pin(engine.add_resolved(&resolved, &opts));
        let _io = suspend_at_store(add.as_mut());
        let snapshot = engine.handles();
        assert_eq!(snapshot.len(), 1);
        assert!(engine.run(OP_TIMEOUT, add).unwrap().is_err());
        assert!(engine.handles().is_empty());
        let gated = engine.run(OP_TIMEOUT, engine.run_gates(&snapshot)).unwrap();
        assert!(gated.contains(&resolved.info_hash), "detached handle passed the gate");

        // Same hash, different session handle. Hash membership alone cannot validate a snapshot.
        std::fs::remove_dir(engine.session_dir.join("session.json.tmp")).unwrap();
        let retry = engine.session.add_torrent(
            AddTorrent::from_bytes(resolved.torrent_bytes.clone()),
            Some(AddTorrentOptions { paused: true, overwrite: true, ..Default::default() }),
        );
        let result = engine.run(OP_TIMEOUT, retry).unwrap().unwrap();
        assert!(matches!(result, AddTorrentResponse::Added(_, _)));
        let current = engine.handles();
        assert_eq!(current.len(), 1);
        assert!(!Arc::ptr_eq(&snapshot[0], &current[0]));
        assert!(engine.run(OP_TIMEOUT, engine.run_gates(&snapshot)).unwrap().contains(&resolved.info_hash));
        assert!(!engine.run(OP_TIMEOUT, engine.run_gates(&current)).unwrap().contains(&resolved.info_hash));
    });
}

type RecheckPause = (tokio::sync::oneshot::Sender<()>, tokio::sync::oneshot::Receiver<()>);

tokio::task_local! {
    static RECHECK_PAUSE: std::cell::RefCell<Option<RecheckPause>>;
}

pub(super) async fn pause_recheck_after_detach() {
    if let Ok(Some((reached, release))) = RECHECK_PAUSE.try_with(|pause| pause.borrow_mut().take()) {
        let _ = reached.send(());
        let _ = release.await;
    }
}

fn session_row_saved(engine: &MaglevEngine, id: &str) -> bool {
    let saved: serde_json::Value =
        serde_json::from_slice(&std::fs::read(engine.session_dir.join("session.json")).unwrap()).unwrap();
    saved["torrents"].as_object().unwrap().values().any(|row| row["info_hash"].as_str() == Some(id))
}

#[test]
fn torrent_removal_preserves_the_handle_and_files_if_persistence_fails() {
    admission_fixture("failed-remove-store", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let payload = vec![9; 16_384];
        std::fs::write(engine.session_dir.parent().unwrap().join("dl/a.bin"), &payload).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        let file = old.output_folder().join("a.bin");
        assert_eq!(std::fs::read(&file).unwrap(), payload);

        let blocked = engine.session_dir.join("session.json.tmp");
        std::fs::create_dir(&blocked).unwrap();
        let removal = engine.delete(id, true);
        std::fs::remove_dir(blocked).unwrap();

        assert!(removal.is_err(), "Remove acknowledged a failed session write");
        assert!(engine.owns_handle(&old));
        assert!(engine.meta.lock().contains(id));
        assert!(session_row_saved(engine, id));
        assert_eq!(std::fs::read(&file).unwrap(), payload);
        engine.delete(id, true).unwrap();
        assert!(!session_row_saved(engine, id));
        assert!(!file.exists());
    });
}

#[test]
fn transfer_instance_undo_retries_after_session_save_fails() {
    retry_after_failed_save("undo-failed-save", false, true);
}

#[test]
fn transfer_instance_keep_retries_after_session_save_fails() {
    retry_after_failed_save("keep-failed-save", false, false);
}

#[test]
fn transfer_instance_delete_retries_after_session_save_fails() {
    retry_after_failed_save("delete-failed-save", true, false);
}

/// Block the session rename path while leaving the instance journal writable.
fn retry_after_failed_save(label: &str, delete_files: bool, only_unfinished: bool) {
    admission_fixture(label, |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let payload = vec![9; 16_384];
        let file = engine.session_dir.parent().unwrap().join("dl/a.bin");
        std::fs::write(&file, &payload).unwrap();
        let added = engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let instance = added.transfer_instance.unwrap();
        let handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();

        let blocked = engine.session_dir.join("session.json.tmp");
        std::fs::create_dir(&blocked).unwrap();
        let result = engine.delete_instance(id, delete_files, &instance, only_unfinished, &SavedElsewhere::new());
        std::fs::remove_dir(blocked).unwrap();

        assert_ne!(result.unwrap_err().code, ErrorCode::NotActive);
        assert_eq!(std::fs::read(&file).unwrap(), payload);
        assert!(engine.owns_handle(&handle));
        assert!(session_row_saved(engine, id));
        assert_eq!(engine.detail(id).unwrap().snapshot.transfer_instance.as_ref(), Some(&instance));
        assert_eq!(MetaStore::load(&engine.session_dir).get(id).unwrap().transfer_instance.as_ref(), Some(&instance));
        let retry = engine.delete_instance(id, delete_files, &instance, only_unfinished, &SavedElsewhere::new()).unwrap();
        assert_eq!(retry["files_unconfirmed"], false);
        assert!(!session_row_saved(engine, id));
        assert_eq!(file.exists(), !delete_files);
    });
}

#[cfg(target_os = "linux")]
#[test]
fn transfer_instance_marker_sync_failure_keeps_saved_identity() {
    admission_fixture("failed-marker-sync", |engine, resolved| {
        let id = &resolved.info_hash;
        let added = engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let instance = added.transfer_instance.unwrap();
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
        let note = engine.session_dir.join(format!("{id}.{instance}.instance-revoked"));
        // Linux accepts opening this device for writing but rejects fsync.
        std::os::unix::fs::symlink("/dev/null", &note).unwrap();
        assert!(engine.delete_instance(id, false, &instance, false, &SavedElsewhere::new()).is_err());
        assert!(!note.is_symlink());
        assert!(session_row_saved(engine, id));
        assert_eq!(MetaStore::load(&engine.session_dir).get(id).unwrap().transfer_instance.as_ref(), Some(&instance));
        engine.delete_instance(id, false, &instance, false, &SavedElsewhere::new()).unwrap();
    });
}

#[test]
fn torrent_removal_cancelled_before_commit_keeps_the_handle_and_saved_row() {
    admission_fixture("cancel-remove-store", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();

        // Hold a real, unrelated add at its publication write. Poll Remove
        // once and drop it at its first wait, as the caller's timeout does.
        let mut add = Box::pin(engine.session.add_torrent(
            AddTorrent::from_bytes(single_file_torrent(&[9; 16_384])),
            Some(AddTorrentOptions { paused: true, ..Default::default() }),
        ));
        let (io, release) = blocked_store_runtime();
        io.block_on(async {
            assert!(futures::poll!(add.as_mut()).is_pending());
            assert_eq!(engine.handles().len(), 2, "the add has not reached its store");
            let mut removal = Box::pin(engine.session.delete(TorrentIdOrHash::Hash(hash), false));
            assert!(futures::poll!(removal.as_mut()).is_pending());
            drop(removal);
        });
        let still_managed = engine.owns_handle(&old);
        drop(release);
        engine.run(OP_TIMEOUT, add).unwrap().unwrap();

        assert!(still_managed, "dropping the pending delete detached the live handle");
        assert!(session_row_saved(engine, id), "the cancelled delete lost the saved row");
        engine.delete(id, false).unwrap();
        assert!(!session_row_saved(engine, id));
        assert_eq!(engine.handles().len(), 1);
    });
}

#[test]
fn restored_torrent_actions_reject_a_new_row_with_the_same_hash() {
    admission_fixture("restore-instance", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let source = local_pending(engine).source;
        let first = engine.add_torrent(&source, r#"{"paused":true}"#).unwrap();
        let old_receipt = first.backup_instance_id.unwrap();
        let first_handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, first_handle.wait_until_initialized()).unwrap().unwrap();
        engine.delete(id, true).unwrap();
        let second = engine.add_torrent(&source, r#"{"paused":true}"#).unwrap();
        let new_receipt = second.backup_instance_id.unwrap();
        assert_eq!(&first.id, id);
        assert_eq!(first.id, second.id);
        assert_ne!(old_receipt, new_receipt);

        let before = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, before.wait_until_initialized()).unwrap().unwrap();
        for invalid in ["", old_receipt.as_str()] {
            assert_eq!(engine.recheck_restored(id, invalid).unwrap_err().code, ErrorCode::NotFound);
            assert_eq!(engine.resume_restored(id, invalid, false).unwrap_err().code, ErrorCode::NotFound);
        }
        assert!(engine.find(hash).is_some_and(|current| Arc::ptr_eq(&before, &current)));
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));

        engine.recheck_restored(id, &new_receipt).unwrap();
        assert!(engine.find(hash).is_some_and(|current| !Arc::ptr_eq(&before, &current)));
        assert_eq!(engine.resume_restored(id, &old_receipt, true).unwrap_err().code, ErrorCode::NotFound);
        engine.resume_restored(id, &new_receipt, false).unwrap();
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by, None);

        // A durable snapshot identity can survive engine restart. Restore action authority cannot.
        engine.pause(id).unwrap();
        let reopened = MetaStore::load(&engine.session_dir);
        let row = reopened.get(id).unwrap();
        assert_eq!(row.backup_instance_id.as_deref(), Some(new_receipt.as_str()));
        assert!(!row.backup_actions_armed);
        engine.meta.lock().update(id, |current| *current = row.clone());
        assert_eq!(engine.recheck_restored(id, &new_receipt).unwrap_err().code, ErrorCode::NotFound);
        assert_eq!(engine.resume_restored(id, &new_receipt, false).unwrap_err().code, ErrorCode::NotFound);
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        engine.resume(id).unwrap();
    });
}

#[test]
fn fresh_backup_torrent_refuses_missing_identity_before_claiming() {
    admission_fixture("restore-missing-identity", |engine, resolved| {
        let id = &resolved.info_hash;
        let initial = TorrentMeta {
            backup_actions_armed: true,
            pending: Some(local_pending(engine)),
            ..Default::default()
        };
        let result = engine.claim_restored(id, initial, 0);
        assert!(matches!(result, Err(error) if error.code == ErrorCode::Internal));
        assert!(engine.meta.lock().get(id).is_none());
        assert!(!engine.admitting.lock().contains_key(id));
        assert!(!engine.pending_tasks.lock().contains_key(id));
    });
}

#[test]
fn restored_magnet_claim_rolls_back_when_metadata_cannot_be_saved() {
    admission_fixture("restore-magnet-save-failed", |engine, resolved| {
        let id = &resolved.info_hash;
        let path = engine.session_dir.join(crate::meta::META_FILE);
        let original = std::fs::read(&path).ok();
        if original.is_some() {
            std::fs::remove_file(&path).unwrap();
        }
        std::fs::create_dir(&path).unwrap();
        let pending = local_pending(engine);
        let initial = || TorrentMeta {
            backup_actions_armed: true,
            backup_instance_id: Some("a".repeat(32)),
            host_ticket: Some("restore-magnet-save-failed".to_string()),
            pending: Some(pending.clone()),
            ..Default::default()
        };

        let result = engine.claim_restored(id, initial(), 17);
        std::fs::remove_dir(&path).unwrap();
        if let Some(bytes) = original {
            std::fs::write(&path, bytes).unwrap();
        }

        assert!(matches!(result, Err(error) if error.code == ErrorCode::Internal));
        assert!(engine.meta.lock().get(id).is_none());
        assert!(!engine.admitting.lock().contains_key(id));
        assert!(!engine.pending_tasks.lock().contains_key(id));
        engine.meta.lock().save().unwrap(); // A tick cannot publish a rejected claim.
        assert!(MetaStore::load(&engine.session_dir).get(id).is_none());

        let (claim, receipt) = engine.claim_restored(id, initial(), 17).unwrap();
        let recovered = engine.recover_torrent_add("restore-magnet-save-failed").unwrap();
        assert_eq!(recovered.transfer_instance, receipt.transfer_instance);
        assert_eq!(recovered.backup_instance_id, receipt.backup_instance_id);
        assert_eq!(engine.meta.lock().get(id).unwrap().host_pause_epoch, Some(17));
        let reopened = MetaStore::load(&engine.session_dir);
        let row = reopened.get(id).expect("restored claim is already durable");
        assert_eq!(row.backup_instance_id.as_deref(), Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
        assert!(receipt.transfer_instance.is_some());
        assert_eq!(row.transfer_instance, receipt.transfer_instance);
        drop(claim);
    });
}

#[test]
fn pending_torrent_detail_hides_identity_while_the_host_claim_is_unpublished() {
    admission_fixture("restore-unpublished-identity", |engine, resolved| {
        let id = &resolved.info_hash;
        let token = "a".repeat(32);
        let claim = engine.claim_fresh(id, TorrentMeta {
            pending: Some(local_pending(engine)),
            backup_instance_id: Some(token.clone()),
            backup_actions_armed: true,
            host_ticket: Some("unpublished".into()),
            ..Default::default()
        }).unwrap();
        let pending = engine.detail(id).unwrap().snapshot;
        assert!(pending.backup_instance_id.is_none());
        assert!(pending.transfer_instance.is_none());

        {
            let mut meta = engine.meta.lock();
            meta.update(id, |row| {
                row.host_ticket = None;
                row.transfer_instance = Some("b".repeat(32));
            });
            meta.save().unwrap();
        }
        let listing = engine.list().unwrap();
        let row = listing["torrents"].as_array().unwrap().iter().find(|row| row["id"].as_str() == Some(id.as_str())).unwrap();
        assert!(row["backup_instance_id"].as_str().is_none());
        assert!(row["transferInstance"].as_str().is_none());
        drop(claim);
        let published = engine.detail(id).unwrap().snapshot;
        assert_eq!(published.backup_instance_id.as_deref(), Some(token.as_str()));
        assert_eq!(published.transfer_instance.as_deref(), Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"));
    });
}

#[test]
fn backup_torrent_restore_refuses_an_unwritable_metadata_file_without_a_ticket() {
    admission_fixture("restore-unsaved-identity", |engine, resolved| {
        let id = &resolved.info_hash;
        let path = engine.session_dir.join(crate::meta::META_FILE);
        let saved = path.with_extension("before-restore");
        if path.exists() {
            std::fs::rename(&path, &saved).unwrap();
        }
        std::fs::create_dir(&path).unwrap();

        let source = format!("magnet:?xt=urn:btih:{id}");
        let options = r#"{"paused":true,"restore_from_backup":true}"#;
        let result = engine.add_torrent(&source, options);
        std::fs::remove_dir(&path).unwrap();
        if saved.exists() {
            std::fs::rename(saved, path).unwrap();
        }
        assert!(matches!(result, Err(error) if error.code == ErrorCode::Internal));
        assert!(engine.meta.lock().get(id).is_none());
        assert!(!engine.pending_tasks.lock().contains_key(id));
        let added = engine.add_torrent(&source, options).unwrap();
        let receipt = added.backup_instance_id.unwrap();
        let reopened = MetaStore::load(&engine.session_dir);
        assert_eq!(reopened.get(id).unwrap().backup_instance_id.as_deref(), Some(receipt.as_str()));
    });
}

#[test]
fn manual_torrent_pause_retires_group_authority_but_bulk_pause_keeps_untouched_receipt() {
    admission_fixture("backup-manual-pause", |engine, resolved| {
        let id = &resolved.info_hash;
        let source = format!("magnet:?xt=urn:btih:{id}");
        let added = engine.add_torrent(&source, r#"{"paused":true,"restore_from_backup":true}"#).unwrap();
        let token = added.backup_instance_id.unwrap();
        engine.pause(id).unwrap();
        assert!(engine.meta.lock().get(id).unwrap().backup_actions_armed);
        engine.resume(id).unwrap();
        engine.pause_by_hand(id).unwrap();
        assert!(engine.resume_restored(id, &token, false).is_err());
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        engine.resume(id).unwrap();
    });
}

#[test]
fn restored_pending_magnet_reports_only_a_new_admission() {
    admission_fixture("restore-pending-receipt", |engine, resolved| {
        let id = &resolved.info_hash;
        let source = format!("magnet:?xt=urn:btih:{id}");
        let added = engine.add_torrent(&source, r#"{"paused":true,"restore_from_backup":true}"#).unwrap();
        let receipt = added.backup_instance_id.unwrap();
        assert!(engine.meta.lock().get(id).unwrap().pending.is_some());
        let resume = || {
            let wire = crate::error::result_envelope(engine.resume_restored(id, &receipt, false));
            serde_json::from_str::<serde_json::Value>(&wire).unwrap()
        };
        engine.meta.lock().update(id, |m| m.health = Some(HEALTH_STORAGE_FULL.to_string()));
        assert_eq!(resume(), serde_json::json!({"ok":true,"held":true}));
        engine.meta.lock().update(id, |m| m.health = None);
        assert_eq!(resume(), serde_json::json!({"ok":true,"started":true}));
        assert_eq!(resume(), serde_json::json!({"ok":true}));
    });
}

#[test]
fn restored_magnet_admission_waits_for_the_published_handle() {
    admission_fixture("restore-magnet-handoff", |engine, resolved| {
        let id = &resolved.info_hash;
        let source = format!("magnet:?xt=urn:btih:{id}");
        let added = engine.add_torrent(&source, r#"{"paused":true,"restore_from_backup":true}"#).unwrap();
        let receipt = added.backup_instance_id.unwrap();
        // Reproduce the admission snapshot during handoff: the resume did not see the new
        // handle, and by the time it reads metadata there is no pending magnet to release.
        engine.meta.lock().update(id, |m| m.pending = None);
        let refused = engine.resume_restored(id, &receipt, false).unwrap_err();
        assert_eq!(refused.code, ErrorCode::Unsupported);
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
    });
}

#[test]
fn restored_magnet_detail_retries_without_new_default_trackers_after_publication() {
    admission_fixture("restore-magnet-detail", |engine, resolved| {
        let id = resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        let source = format!("magnet:?xt=urn:btih:{id}");
        let options = r#"{"paused":true,"restore_from_backup":true,"default_trackers":["https://new.example/announce"]}"#;
        let added = engine.add_torrent(&source, options).unwrap();
        assert!(engine.meta.lock().get(&id).unwrap().pending_trackers.is_empty());
        let receipt = added.backup_instance_id.unwrap();
        if let Some(lookup) = engine.pending_tasks.lock().remove(&id) {
            lookup.abort();
        }

        // Supply the resolved metadata locally. Pause detail at the first session lookup,
        // then allow the real pending install to publish and clear the pending row.
        let pending = local_pending(engine);
        engine.meta.lock().update(&id, |m| m.pending = Some(pending.clone()));
        let before_publication = engine.find(hash);
        assert!(before_publication.is_none());
        let (start, registered) = tokio::sync::oneshot::channel();
        let (done, published) = tokio::sync::oneshot::channel();
        let owner = engine.clone();
        let key = id.clone();
        let task = engine.handle.spawn(async move {
            registered.await.unwrap();
            owner.run_pending(key, pending).await;
            done.send(()).unwrap();
        });
        engine.pending_tasks.lock().insert(id.clone(), task);
        start.send(()).unwrap();
        engine.run(OP_TIMEOUT, published).unwrap().unwrap();
        assert!(engine.find(hash).is_some());
        assert!(engine.meta.lock().get(&id).unwrap().pending.is_none());

        let refusal = engine.detail_from_lookup(id.clone(), hash, before_publication).unwrap_err();
        assert_eq!(refusal.code, ErrorCode::Unsupported);
        let detail = engine.detail(&id).unwrap();
        assert_eq!(detail.snapshot.backup_instance_id.as_deref(), Some(receipt.as_str()));
        assert!(detail.trackers.is_empty());
        let resume = || {
            let wire = crate::error::result_envelope(engine.resume_restored(&id, &receipt, false));
            serde_json::from_str::<serde_json::Value>(&wire).unwrap()
        };
        assert_eq!(resume(), serde_json::json!({"ok":true,"started":true}));
        assert_eq!(resume(), serde_json::json!({"ok":true}));
        engine.delete(&id, false).unwrap();
        assert_eq!(engine.detail(&id).unwrap_err().code, ErrorCode::NotFound);
    });
}

#[test]
fn restored_torrent_start_retries_during_a_user_recheck() {
    admission_fixture("restore-recheck-handoff", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let added = engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let receipt = added.backup_instance_id.unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();

        let (reached, detached) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let checking = engine.clone();
        let check_id = id.clone();
        let before = old.clone();
        let recheck = engine.handle.spawn(RECHECK_PAUSE.scope(
            std::cell::RefCell::new(Some((reached, wait))),
            async move { checking.recheck_async(&check_id, hash, &before, None, None, true).await },
        ));
        engine.run(OP_TIMEOUT, detached).unwrap().unwrap();
        assert!(engine.find(hash).is_none());
        assert_eq!(engine.detail(id).unwrap().snapshot.backup_instance_id.as_deref(), Some(receipt.as_str()));

        let busy = engine.resume_restored(id, &receipt, false).unwrap_err();
        let replacement = "0".repeat(32);
        assert_ne!(receipt, replacement);
        assert_eq!(engine.resume_restored(id, &replacement, false).unwrap_err().code, ErrorCode::NotFound);
        engine.meta.lock().update(id, |m| m.backup_actions_armed = false);
        assert_eq!(engine.resume_restored(id, &receipt, false).unwrap_err().code, ErrorCode::NotFound);
        engine.meta.lock().update(id, |m| m.backup_actions_armed = true);

        release.send(()).unwrap();
        engine.run(OP_TIMEOUT, recheck).unwrap().unwrap().unwrap();
        assert_eq!(busy.code, ErrorCode::Unsupported);
        assert!(engine.find(hash).is_some_and(|current| !Arc::ptr_eq(&old, &current)));
        let resume = || {
            let wire = crate::error::result_envelope(engine.resume_restored(id, &receipt, false));
            serde_json::from_str::<serde_json::Value>(&wire).unwrap()
        };
        assert_eq!(resume(), serde_json::json!({"ok":true,"started":true}));
        assert_eq!(resume(), serde_json::json!({"ok":true}));
    });
}

#[test]
fn restored_finished_torrent_reports_a_no_op() {
    let (engine, base, id, h) = finished_torrent("restore-finished-receipt");
    engine.apply_config(&stop_when_done_config(true)).unwrap();
    let receipt = engine.meta.lock().get(&id).unwrap().backup_instance_id.clone().unwrap();
    let wire = crate::error::result_envelope(engine.resume_restored(&id, &receipt, false));
    assert_eq!(serde_json::from_str::<serde_json::Value>(&wire).unwrap(), serde_json::json!({"ok":true}));
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT));
    assert!(!is_running(rq_state(&h.stats())));
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn torrent_removal_retries_while_recheck_has_detached_the_handle() {
    admission_fixture("recheck-remove", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();

        let (reached, detached) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let checking = engine.clone();
        let check_id = id.clone();
        let before = old.clone();
        let recheck = engine.handle.spawn(RECHECK_PAUSE.scope(
            std::cell::RefCell::new(Some((reached, wait))),
            async move { checking.recheck_async(&check_id, hash, &before, None, None, true).await },
        ));
        engine.run(OP_TIMEOUT, detached).unwrap().unwrap();
        assert!(engine.find(hash).is_none());
        let removal = engine.delete(id, false);
        release.send(()).unwrap();
        engine.run(OP_TIMEOUT, recheck).unwrap().unwrap().unwrap();

        assert_eq!(removal.unwrap_err().code, ErrorCode::Unsupported);
        assert!(engine.meta.lock().contains(id), "recheck lost the row it was replacing");
        assert!(engine.find(hash).is_some_and(|current| !Arc::ptr_eq(&old, &current)));
        engine.delete(id, false).unwrap();
        assert!(engine.find(hash).is_none());
        assert!(!MetaStore::load(&engine.session_dir).contains(id));
    });
}

#[test]
fn a_torrent_off_the_session_for_a_recheck_is_not_shown_as_shareable() {
    admission_fixture("recheck-private-row", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        let row = || {
            let list = engine.list().unwrap();
            let row = list["torrents"].as_array().unwrap().iter().find(|t| t["id"] == id.as_str()).cloned();
            let row = row.expect("the torrent stays in the list");
            (row["state"].clone(), row["private_discovery"].clone())
        };
        assert_eq!(row().1, false, "its loaded metadata says it is public");

        let (reached, detached) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let checking = engine.clone();
        let check_id = id.clone();
        let before = old.clone();
        let recheck = engine.handle.spawn(RECHECK_PAUSE.scope(
            std::cell::RefCell::new(Some((reached, wait))),
            async move { checking.recheck_async(&check_id, hash, &before, None, None, true).await },
        ));
        engine.run(OP_TIMEOUT, detached).unwrap().unwrap();
        let during = row();
        release.send(()).unwrap();
        engine.run(OP_TIMEOUT, recheck).unwrap().unwrap().unwrap();
        // Paused is the Recheck's own row. A torrent that is only waiting to be loaded shows an error.
        assert_eq!(during, (serde_json::json!("PAUSED"), serde_json::json!(true)), "nothing loaded can say it may be shared");
        assert_eq!(row().1, false, "loaded again, it is public again");
    });
}

#[test]
fn torrent_removal_refuses_delayed_pending_registration() {
    admission_fixture("delayed-register", |engine, resolved| {
        let id = &resolved.info_hash;
        let pending = local_pending(engine);
        engine.meta.lock().insert(id, TorrentMeta {
            pending: Some(pending.clone()), added_at: now_secs(), ..Default::default()
        });
        let removal = engine.reserve_removal(id).unwrap();

        // If the delayed registration slips through, keep it registered at the
        // inspection boundary until this thread has observed it.
        let (release, wait) = std::sync::mpsc::channel::<()>();
        *engine.after_inspection.lock() = Some(Box::new(move || {
            let _ = wait.recv_timeout(OP_TIMEOUT);
        }));
        engine.spawn_pending(id.clone(), pending);
        let slipped_through = engine.pending_tasks.lock().remove(id);
        if let Some(task) = &slipped_through {
            task.abort();
        }
        drop(release);
        if let Some(task) = slipped_through {
            let _ = engine.run(OP_TIMEOUT, task).unwrap();
            panic!("a pending task registered after removal cancelled the previous task");
        }
        drop(removal);
        engine.delete(id, false).unwrap();
        assert!(engine.handles().is_empty());
        assert!(!engine.meta.lock().contains(id));
    });
}

#[test]
fn torrent_removal_discards_a_gate_verdict_from_a_replaced_handle() {
    admission_fixture("stale-gate-verdict", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let source = local_pending(engine).source;
        let opts = r#"{"paused":true}"#;
        engine.add_torrent(&source, opts).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();

        // The old pass has already checked its handle. Remove and add the same
        // hash before the pass can lock metadata, with the same gate indices.
        assert!(engine.owns_handle(&old));
        let verdict = super::gate::GateVerdict { ready: 0, mismatch: vec![0] };
        engine.delete(id, false).unwrap();
        engine.add_torrent(&source, opts).unwrap();
        assert!(!Arc::ptr_eq(&old, &engine.find(hash).unwrap()));
        engine.meta.lock().update(id, |m| {
            m.gate = vec![0];
            m.ready = None;
            m.mismatch.clear();
            m.health = None;
        }).unwrap();

        engine.publish_gate_verdict(&old, &[0], 1, &verdict);
        let meta = engine.meta.lock();
        let row = meta.get(id).unwrap();
        assert_eq!(row.gate, vec![0], "the old verdict consumed the replacement's gate");
        assert!(row.ready.is_none());
        assert!(row.mismatch.is_empty());
        assert_eq!(row.health, None);
    });
}

fn finish_admission_tick(engine: &MaglevEngine, snapshot: Vec<Handle20>) {
    engine.run(OP_TIMEOUT, async {
        let _tick = engine.tick_lock.lock().await;
        engine.plan_from_handles(snapshot, HashSet::new(), Duration::ZERO, true).await;
    }).unwrap();
}

fn local_pending(engine: &MaglevEngine) -> PendingAdd {
    PendingAdd {
        source: engine.session_dir.parent().unwrap().join("a.torrent").to_string_lossy().into_owned(),
        name: None, only_files: None, output_folder: None, sequential: false,
        file_priorities: None, error: None, sort: Some(false), category: None,
        sort_folders: None, folder_exact: false, keep_missing_files: false, foreign_left: Vec::new(), total_bytes: 0,
    }
}

fn expired_attempt_after_retry(engine: &Arc<MaglevEngine>, id: String, pending: PendingAdd) {
    engine.meta.lock().insert(&id, TorrentMeta {
        pending: Some(pending.clone()), resolving_since_ms: Some(1), added_at: now_secs(), ..Default::default()
    });
    let (release, wait) = tokio::sync::oneshot::channel();
    let old = engine.clone();
    let key = id.clone();
    let first = engine.handle.spawn(async move {
        wait.await.unwrap();
        old.run_pending(key, pending).await;
    });
    engine.pending_tasks.lock().insert(id.clone(), first);
    // Stop between the timeout's removal of A and its abort. Retry B has identical options.
    engine.meta.lock().update(&id, |m| m.health = Some(HEALTH_NO_PEERS.into()));
    let expired = engine.pending_tasks.lock().remove(&id).unwrap();
    engine.meta.lock().update(&id, |m| {
        m.health = None;
        m.resolving_since_ms = Some(42);
    });
    let retry = engine.handle.spawn(std::future::pending::<()>());
    let attempt = retry.id();
    engine.pending_tasks.lock().insert(id.clone(), retry);
    release.send(()).unwrap();
    engine.run(OP_TIMEOUT, expired).unwrap().unwrap();
    assert_eq!(engine.pending_tasks.lock()[&id].id(), attempt);
    assert!(engine.handles().is_empty(), "expired attempt published during retry");
    let row = engine.meta.lock().get(&id).cloned().unwrap();
    assert!(row.pending.unwrap().error.is_none(), "expired error reached retry");
    assert_eq!(row.resolving_since_ms, Some(42));
}

fn remove_during_inspection(replace: bool) {
    admission_fixture(if replace { "replace" } else { "delete" }, |engine, resolved| {
        let id = resolved.info_hash;
        let pending = local_pending(engine);
        std::fs::write(engine.default_dir.join("a.bin"), vec![0u8; 16385]).unwrap();
        engine.meta.lock().insert(&id, TorrentMeta {
            pending: Some(pending.clone()), added_at: now_secs(), ..Default::default()
        });
        let (inspected, reached) = std::sync::mpsc::channel();
        let (release, wait) = std::sync::mpsc::channel();
        *engine.after_inspection.lock() = Some(Box::new(move || {
            inspected.send(()).unwrap();
            wait.recv_timeout(OP_TIMEOUT).unwrap();
        }));
        engine.spawn_pending(id.clone(), pending.clone());
        reached.recv_timeout(OP_TIMEOUT).unwrap();
        let old = engine.pending_tasks.lock()[&id].abort_handle();
        engine.delete(&id, false).unwrap();
        if replace {
            let replacement = TorrentMeta {
                pending: Some(pending.clone()), added_at: now_secs(), ..Default::default()
            };
            drop(engine.claim_fresh(&id, replacement).unwrap());
        }
        release.send(()).unwrap();
        let start = Instant::now();
        while !old.is_finished() {
            assert!(start.elapsed() < OP_TIMEOUT);
            std::thread::sleep(Duration::from_millis(1));
        }
        let meta = engine.meta.lock();
        if replace {
            let m = meta.get(&id).unwrap();
            assert_eq!(m.health, None, "replacement inherited the old choice");
            assert_eq!(m.pending.as_ref().unwrap().source, pending.source);
        } else {
            assert!(!meta.contains(&id), "removed torrent resurrected");
        }
        assert!(!held_torrent_path(&engine.session_dir, &id).exists());
    });
}

#[test]
fn initial_admission_delete_during_inspection() {
    remove_during_inspection(false);
}

#[test]
fn initial_admission_replace_during_inspection() {
    remove_during_inspection(true);
}

#[test]
fn initial_admission_queue_mark_precedes_visibility() {
    admission_fixture("queue", |engine, resolved| {
        let id = resolved.info_hash;
        let opts = r#"{"paused":true,"host_ticket":"first"}"#;
        engine.add_torrent(&local_pending(engine).source, opts).unwrap();
        let visible = || engine.list().unwrap()["torrents"].as_array().unwrap().iter().any(|row| row["id"] == id);
        assert!(!visible(), "Resume all can see an unmarked torrent");
        assert_eq!(engine.finish_torrent_add("another", true, false), TorrentTicketFinish::Failed);
        assert!(!visible());
        assert!(engine.delete(&id, false).is_err());
        let gated = engine.run(OP_TIMEOUT, engine.run_gates(&engine.handles())).unwrap();
        assert!(gated.contains(&id));
        assert_eq!(engine.finish_torrent_add("first", false, false), TorrentTicketFinish::Published);
        assert!(visible());
    });
}

#[test]
fn initial_admission_pause_all_survives_the_first_tick_after_release() {
    admission_fixture("pause-release", |engine, resolved| {
        let id = resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"host_ticket":"hidden"}"#).unwrap();
        let handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
        // Pause all completed with an empty list. Android stops immediately after release.
        assert!(engine.list().unwrap()["torrents"].as_array().unwrap().is_empty());
        assert_eq!(engine.finish_torrent_add("hidden", true, false), TorrentTicketFinish::Published);
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert!(handle.is_paused(), "tick started a torrent missed by Pause all");
        let meta = engine.meta.lock();
        let row = meta.get(&id).unwrap();
        assert!(row.host_ticket.is_none());
        assert_eq!(row.paused_by.as_deref(), Some(PAUSED_BY_USER));
        assert!(!row.queued);
        drop(meta);
        let saved = MetaStore::load(&engine.session_dir);
        assert_eq!(saved.get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
    });
}

#[path = "tests/host_ticket.rs"]
mod host_ticket;

#[test]
fn initial_admission_retry_rejects_expired_publication() {
    admission_fixture("retry-store", |engine, resolved| {
        expired_attempt_after_retry(engine, resolved.info_hash, local_pending(engine));
    });
}

#[test]
fn initial_admission_retry_rejects_expired_error() {
    admission_fixture("retry-error", |engine, resolved| {
        let mut pending = local_pending(engine);
        pending.source.push_str(".missing.torrent");
        expired_attempt_after_retry(engine, resolved.info_hash, pending);
    });
}

#[test]
fn initial_admission_waits_for_the_local_result_before_returning_to_android() {
    // A real-time minute-long stall is unsuitable for CI. Pin the synchronous JNI
    // boundary here and exercise a suspended store in the cancellation test below.
    let source = include_str!("add.rs");
    let local = source.split_once("let install = async move").unwrap().1
        .split_once("self.tick_soon()").unwrap().0.split_whitespace().collect::<String>();
    assert!(local.contains(".block_on(self.owned_install(install))"), "local install can outlive its reply: {local}");
}

#[test]
fn initial_admission_old_snapshot_cannot_abort_a_resolved_magnet() {
    admission_fixture("peer-timeout", |engine, resolved| {
        let id = resolved.info_hash;
        engine.config.lock().peer_timeout_secs = 1;
        // Supply the resolved metainfo locally. run_pending takes the same path after lookup.
        let pending = local_pending(engine);
        engine.meta.lock().insert(&id, TorrentMeta {
            pending: Some(pending.clone()), resolving_since_ms: Some(now_ms() - 2_000),
            added_at: now_secs(), queued: true, ..Default::default()
        });
        let before = engine.handles();
        assert!(before.is_empty());
        let (io, unblock) = blocked_store_runtime();
        let (start, registered) = tokio::sync::oneshot::channel();
        let (published, ready) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let (done, finished) = tokio::sync::oneshot::channel();
        let owner = engine.clone();
        let key = id.clone();
        let task = io.spawn(async move {
            registered.await.unwrap();
            let mut add = Box::pin(owner.run_pending(key, pending));
            assert!(futures::poll!(add.as_mut()).is_pending());
            published.send(()).unwrap();
            wait.await.unwrap();
            add.await;
            done.send(()).unwrap();
        });
        engine.pending_tasks.lock().insert(id.clone(), task);
        start.send(()).unwrap();
        engine.run(OP_TIMEOUT, ready).unwrap().unwrap();
        drop(unblock);
        assert_eq!(engine.handles().len(), 1);
        finish_admission_tick(engine, before);
        assert!(engine.pending_tasks.lock().contains_key(&id), "peer timeout aborted persistence");
        assert_eq!(engine.delete(&id, false).unwrap_err().code, ErrorCode::Unsupported);
        assert!(engine.pending_tasks.lock().contains_key(&id), "refused deletion aborted persistence");
        release.send(()).unwrap();
        engine.run(OP_TIMEOUT, finished).unwrap().unwrap();
        let row = engine.meta.lock().get(&id).cloned().unwrap();
        assert!(row.pending.is_none() && row.health.is_none());
        engine.run(OP_TIMEOUT, engine.handles()[0].wait_until_initialized()).unwrap().unwrap();
        engine.delete(&id, false).unwrap();
        assert!(!engine.meta.lock().contains(&id));
    });
}

#[test]
fn initial_admission_old_snapshot_cannot_sweep_a_slow_file() {
    admission_fixture("orphan", |engine, resolved| {
        let id = resolved.info_hash.clone();
        let old = TorrentMeta { added_at: now_secs() - ORPHAN_GRACE_SECS - 1, sequential: true, ..Default::default() };
        let orphan = "0000000000000000000000000000000000000000";
        engine.meta.lock().insert(orphan, old.clone());
        let claim = engine.claim_fresh(&id, old).unwrap();
        let before = engine.handles();
        // Worker has not run yet. Its caller may already have stopped waiting.
        finish_admission_tick(engine, before.clone());
        assert!(!engine.meta.lock().contains(orphan), "an unowned row should still expire");
        assert!(engine.meta.lock().contains(&id), "swept before publication");
        assert!(engine.claim_fresh(&id, TorrentMeta::default()).is_none());
        engine.run(OP_TIMEOUT, engine.install_fresh(claim, resolved, AddOptions::default())).unwrap().unwrap();
        // A later pass can miss the handle and also see the reservation already released.
        finish_admission_tick(engine, before);
        assert!(engine.meta.lock().get(&id).unwrap().sequential);
    });
}

#[test]
fn initial_admission_has_one_metadata_owner_after_two_empty_reads() {
    admission_fixture("owner", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        // Both callers finished their optimistic check before the first insert.
        assert!(!engine.is_known(id, hash));
        assert!(!engine.is_known(id, hash));
        let winner = TorrentMeta { sequential: true, added_at: now_secs(), ..Default::default() };
        assert!(engine.claim_fresh(id, winner).is_some());
        assert!(engine.claim_fresh(id, TorrentMeta::default()).is_none());
        assert!(engine.meta.lock().get(id).unwrap().sequential);
    });
}

#[test]
fn initial_admission_outlives_a_cancelled_waiter() {
    admission_fixture("timeout", |engine, resolved| {
        let id = resolved.info_hash.clone();
        let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
        let claim = engine.claim_fresh(&id, TorrentMeta { added_at: now_secs(), ..Default::default() }).unwrap();
        let owner = engine.clone();
        let mut install = Box::pin(async move {
            owner.install_fresh(claim, resolved, AddOptions::default()).await
        });
        let _io = suspend_at_store(install.as_mut());
        let h = engine.find(hash).expect("store must have published the handle");
        let (release, wait) = tokio::sync::oneshot::channel();
        let (done, result) = tokio::sync::oneshot::channel();
        let mut waiter = Box::pin(engine.owned_install(async move {
            wait.await.unwrap();
            let outcome = install.await;
            done.send(outcome.is_ok()).unwrap();
            outcome
        }));
        engine.handle.block_on(async { assert!(futures::poll!(waiter.as_mut()).is_pending()) });
        drop(waiter); // The same drop as run() hitting the caller's deadline.
        assert!(release.send(()).is_ok(), "the timeout dropped the install");
        assert!(engine.run(OP_TIMEOUT, result).unwrap().unwrap());
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        assert!(Arc::ptr_eq(&h, &engine.find(hash).unwrap()));
        assert!(engine.meta.lock().contains(&id));
        assert!(engine.admitting.lock().is_empty());
    });
}

#[test]
fn restrictive_rule_does_not_fill_a_torrent_slot() {
    let base = std::env::temp_dir().join(format!("maglev-restrict-torrent-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sess = base.join("session");
    let dl = base.join("dl");
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    // Only the rule changes below can run the scheduler.
    let engine = MaglevEngine::new_with_periodic_tick(
        cfg,
        sess.to_str().unwrap(),
        dl.to_str().unwrap(),
        crate::news::Staging::Direct,
        false,
    )
    .unwrap();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    let path = base.join("queued.torrent");
    std::fs::write(
        &path,
        b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee",
    )
    .unwrap();
    let operation = async {
        let r = engine.resolve_source(&Source::File(path.to_string_lossy().into_owned()), "", None).await?;
        let id = r.info_hash.clone();
        engine.meta.lock().insert(
            &id,
            TorrentMeta { added_at: now_secs(), timing: Timing::new(), queued: true, ..Default::default() },
        );
        engine.add_resolved(&r, &AddOptions::default()).await?;
        Ok::<_, EngineError>(id)
    };
    let id = engine.run(OP_TIMEOUT, operation).unwrap().unwrap();
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    assert!(!is_running(rq_state(&h.stats())));

    // Offline is a real restrictive rule for links. It must not spend a free torrent slot.
    engine.set_transfers_allowed(false, "offline").unwrap();
    assert!(engine.meta.lock().get(&id).unwrap().queued, "restrictive send dequeued a torrent");
    assert!(!is_running(rq_state(&h.stats())), "restrictive send started a torrent");

    engine.set_transfers_allowed(true, "offline").unwrap();
    assert!(!engine.meta.lock().get(&id).unwrap().queued);
    assert!(is_running(rq_state(&h.stats())), "ordinary allow still fills the slot");
    engine.set_transfers_allowed(false, "wifi_only").unwrap();
    assert!(!is_running(rq_state(&h.stats())), "restrictive send pauses an affected torrent before returning");
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some("wifi_only"));

    // The current set can already exclude a reason while its old pause still owns the row.
    // An unrelated restrictive tick must leave the lift to a normal, storage-admitted pass.
    engine.blocked.lock().retain(|tag| tag != "wifi_only");
    engine.set_transfers_allowed(false, "offline").unwrap();
    assert!(h.is_paused());
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some("wifi_only"));

    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn setting_a_health_hold_does_not_fill_the_freed_torrent_slot() {
    let base = std::env::temp_dir().join(format!("maglev-health-hold-{}-{}", std::process::id(), now_ms()));
    let session = base.join("session");
    let output = base.join("downloads");
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"max_active_downloads":1}"#;
    let engine = MaglevEngine::new_with_periodic_tick(
        cfg, session.to_str().unwrap(), output.to_str().unwrap(), crate::news::Staging::Direct, false,
    ).unwrap();

    let add = |name: &str| {
        let path = base.join(format!("{name}.torrent"));
        let torrent = format!("d4:infod6:lengthi16384e4:name5:{name}12:piece lengthi16384e6:pieces20:01234567890123456789ee");
        std::fs::write(&path, torrent).unwrap();
        let id = engine.add_torrent(path.to_str().unwrap(), r#"{"sort":false}"#).unwrap().id;
        let handle = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
        (id, handle)
    };
    let a = add("a.bin");
    let b = add("b.bin");
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let ((active_id, active), (queued_id, queued)) = if is_running(rq_state(&a.1.stats())) { (a, b) } else { (b, a) };
    assert!(is_running(rq_state(&active.stats())));
    assert!(queued.is_paused());
    assert!(engine.meta.lock().get(&queued_id).unwrap().queued);

    engine.set_health(&active_id, HEALTH_STORAGE_FULL).unwrap();
    assert!(active.is_paused(), "the health hold must pause the affected torrent");
    assert_eq!(engine.meta.lock().get(&active_id).unwrap().paused_by.as_deref(), Some(HEALTH_STORAGE_FULL));
    assert!(queued.is_paused(), "setting a health hold started an unrelated queued torrent");
    assert!(engine.meta.lock().get(&queued_id).unwrap().queued);

    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(is_running(rq_state(&queued.stats())), "an ordinary tick still fills the slot");
    assert!(active.is_paused(), "the ordinary tick must preserve the health hold");
    engine.shutdown().unwrap();
    drop((active, queued, engine));
    std::fs::remove_dir_all(&base).unwrap();
}

#[test]
fn rules_apply_promptly_to_other_torrents_while_a_move_runs() {
    let base = std::env::temp_dir().join(format!("maglev-move-rules-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();

    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    // Single-file local torrents with no trackers, so no network traffic runs.
    let add = |file: &str, bencoded: &[u8], queued: bool| -> String {
        let tpath = base.join(file);
        std::fs::write(&tpath, bencoded).unwrap();
        let resolved = engine
            .run(
                Duration::from_secs(10),
                engine.resolve_source(&Source::File(tpath.to_string_lossy().into_owned()), "", None),
            )
            .unwrap()
            .unwrap();
        let id = resolved.info_hash.clone();
        // Like a real add, stamp `added_at`. With the default 0 a governance tick that lands between this
        // insert and the add taking effect treats the entry as an orphan, sweeps it, and then rebuilds it
        // from the paused handle as a user pause.
        engine.meta.lock().insert(
            &id,
            TorrentMeta { added_at: now_secs(), timing: Timing::new(), queued, ..Default::default() },
        );
        engine
            .run(Duration::from_secs(10), engine.add_resolved(&resolved, &AddOptions::default()))
            .unwrap()
            .unwrap();
        id
    };
    let tid = add(
        "a.torrent",
        b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee",
        true,
    );
    let mid = add(
        "b.torrent",
        b"d4:infod6:lengthi16384e4:name5:b.bin12:piece lengthi16384e6:pieces20:abcdefghijabcdefghijee",
        false,
    );
    assert_ne!(tid, mid);
    assert_eq!(engine.meta.lock().get(&tid).and_then(|m| m.paused_by.as_deref()), None);

    // The state a real move holds while it copies: the torrent is marked MOVING, its handle was paused
    // under the tick lock, and the tick lock has been let go (do_move's first locked step, then the copy).
    let (_, mhash) = MaglevEngine::parse_id(&mid).unwrap();
    let mh = engine.find(mhash).unwrap();
    engine.moves.lock().insert(
        mid.clone(),
        Arc::new(MoveEntry {
            private_discovery: false,
            progress: Arc::new(MoveProgress::new(16384)),
            name: "b.bin".to_string(),
            total_bytes: 16384,
            progress_bytes: 0,
            finished: false,
            folder: dl.to_string_lossy().into_owned(),
        }),
    );
    engine
        .run(OP_TIMEOUT, async {
            let _tick = engine.tick_lock.lock().await;
            engine.ensure_paused(&mh).await;
        })
        .unwrap();
    engine.meta.lock().update(&mid, |m| m.health = Some(HEALTH_STORAGE_FULL.to_string()));

    // Rules reach the other torrent at once, not after the copy (OP_TIMEOUT is 20 s).
    let quick = Duration::from_secs(5);
    let started = Instant::now();
    engine.set_transfers_allowed(false, "vpn_required").unwrap();
    assert!(started.elapsed() < quick, "a rule waited {:?}", started.elapsed());
    assert_eq!(
        engine.meta.lock().get(&tid).and_then(|m| m.paused_by.as_deref()),
        Some("vpn_required"),
    );

    let started = Instant::now();
    engine.set_transfers_allowed(true, "vpn_required").unwrap();
    assert!(started.elapsed() < quick, "a rule waited {:?}", started.elapsed());
    assert_eq!(
        engine.meta.lock().get(&tid).and_then(|m| m.paused_by.as_deref()),
        None,
    );

    // The copy frees space on the old folder, so the free-space poll may try to clear storage_full.
    // That must not restart the torrent mid-copy: it is refused and the tag stays.
    let busy = |r: Result<(), EngineError>| matches!(r, Err(e) if e.code == ErrorCode::Unsupported);
    assert!(busy(engine.set_health(&mid, "").map(|_| ())));
    assert_eq!(
        engine.meta.lock().get(&mid).and_then(|m| m.health.clone()).as_deref(),
        Some(HEALTH_STORAGE_FULL),
    );
    // Every path that takes the tick lock and then touches the handle checks for the move after the lock.
    // The file scan's recheck (files came back) is one of them.
    assert!(busy(engine.run(OP_TIMEOUT, engine.recheck_async(&mid, mhash, &mh, None, None, false)).unwrap()));
    assert!(busy(engine.run(OP_TIMEOUT, engine.restart_peer_sources(&mid, &mh)).unwrap()));
    assert!(busy(
        engine
            .run(OP_TIMEOUT, engine.with_paused(&mid, &mh, || Ok::<(), String>(())))
            .unwrap()
    ));
    assert!(engine.find(mhash).is_some(), "the moving torrent was forgotten");

    engine.moves.lock().clear();
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn backup_magnet_duplicate_does_not_merge_trackers() {
    admission_fixture("backup-magnet-duplicate", |engine, resolved| {
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let magnet = format!("magnet:?xt=urn:btih:{}&tr=http%3A%2F%2F127.0.0.1%3A9%2Fannounce", resolved.info_hash);
        let error = engine.add_torrent(&magnet, r#"{"paused":true,"restore_from_backup":true}"#).unwrap_err();
        assert_eq!(error.code, ErrorCode::Duplicate);
        assert_eq!(error.merged_trackers, None);
        let ordinary = engine.add_torrent(&magnet, r#"{"paused":true}"#).unwrap_err();
        assert_eq!(ordinary.merged_trackers, Some(1));
    });
}

#[test]
fn backup_magnet_saves_exact_folder_only_for_the_saved_destination() {
    admission_fixture("backup-magnet-folder", |engine, _| {
        for (hash, exact) in [("1".repeat(40), true), ("2".repeat(40), false)] {
            let magnet = format!("magnet:?xt=urn:btih:{hash}");
            let folder = engine.default_dir.join("Album");
            let options = serde_json::json!({
                "paused": true,
                "restore_from_backup": true,
                "restore_folder_exact": exact,
                "output_folder": folder,
            });
            let added = engine.add_torrent(&magnet, &options.to_string()).unwrap();
            let store = MetaStore::load(&engine.session_dir);
            let saved = store.get(&added.id).unwrap().pending.as_ref().unwrap();
            assert_eq!(saved.folder_exact, exact);
            assert_eq!(saved.output_folder.as_deref(), folder.to_str());
        }
    });
}

#[test]
fn private_discovery_keeps_the_pending_source_and_refuses_a_duplicate_tracker() {
    let (engine, base) = debrid_test_engine("private-indexer");
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let source = format!(
        "magnet:?xt=urn:btih:1111111111111111111111111111111111111111&tr=http%3A%2F%2F127.0.0.1%3A{port}%2Fannounce&x.maglev.private=1"
    );
    let added = engine.add_torrent(&source, r#"{"paused":true}"#).unwrap();
    let saved = engine.meta.lock().get(&added.id).unwrap().pending.clone().unwrap();
    let json = serde_json::to_vec(&saved).unwrap();
    let restored: PendingAdd = serde_json::from_slice(&json).unwrap();
    assert_eq!(restored.source, source);
    let Source::Magnet(m) = parse_source(&restored.source).unwrap() else { panic!() };
    assert_eq!(m.discovery, crate::source::Discovery::Private);
    assert!(engine.meta.lock().get(&added.id).unwrap().private_discovery);
    let other = source.replace("announce", "other");
    let error = engine.add_torrent(&other, "{}").err().expect("duplicate");
    assert_eq!(error.code, ErrorCode::Duplicate);
    assert_eq!(error.merged_trackers, None);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// Boost's tests set a mobile network for the whole process, and a session then refuses incoming peers it can't place.
fn boost_off_for_peers() -> parking_lot::MutexGuard<'static, ()> {
    let guard = crate::boost::test_lock();
    crate::boost::set_enabled(false);
    crate::boost::set_network(0);
    guard
}

/// Answers every announce with the peers given and counts the requests.
fn fake_tracker(peers: Vec<u16>) -> (String, Arc<std::sync::atomic::AtomicUsize>) {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}/announce", listener.local_addr().unwrap().port());
    let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let count = asked.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let _ = stream.read(&mut [0u8; 4096]);
            count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let mut body = format!("d8:intervali60e5:peers{}:", peers.len() * 6).into_bytes();
            for port in &peers {
                body.extend_from_slice(&[127, 0, 0, 1]);
                body.extend_from_slice(&port.to_be_bytes());
            }
            body.push(b'e');
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(&body);
        }
    });
    (url, asked)
}

fn quiet_session(dir: &Path, trackers: &[&str], keep: bool) -> librqbit::SessionOptions {
    librqbit::SessionOptions {
        dht: None,
        fastresume: false,
        persistence: keep.then(|| librqbit::SessionPersistenceConfig::Json { folder: Some(dir.join("state")) }),
        listen: Some(librqbit::ListenerOptions {
            mode: librqbit::ListenerMode::TcpOnly,
            listen_addr: "127.0.0.1:0".parse().unwrap(),
            enable_upnp_port_forwarding: false,
            ipv4_only: true,
            ..Default::default()
        }),
        disable_local_service_discovery: true,
        ipv4_only: true,
        trackers: trackers.iter().map(|t| t.parse().unwrap()).collect(),
        ..Default::default()
    }
}

/// A seeder of a one-file torrent without the private flag, its hash and the port it listens on.
fn unflagged_seeder(rt: &tokio::runtime::Runtime, base: &Path) -> (Arc<librqbit::Session>, String, u16) {
    let dir = base.join("seed");
    std::fs::create_dir_all(&dir).unwrap();
    let data = vec![9u8; 16_384];
    std::fs::write(dir.join("u.bin"), &data).unwrap();
    let mut bytes = b"d4:infod6:lengthi16384e4:name5:u.bin12:piece lengthi16384e6:pieces20:".to_vec();
    bytes.extend_from_slice(&sha1_of(&data));
    bytes.extend_from_slice(b"ee");
    let hash = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash.as_string();
    let session = rt.block_on(async {
        let s = librqbit::Session::new_with_opts(dir.clone(), quiet_session(&dir, &[], false)).await.unwrap();
        let h = s
            .add_torrent(
                AddTorrent::from_bytes(bytes),
                Some(AddTorrentOptions {
                    overwrite: true,
                    output_folder: Some(dir.to_string_lossy().into_owned()),
                    ..Default::default()
                }),
            )
            .await
            .unwrap()
            .into_handle()
            .unwrap();
        h.wait_until_initialized().await.unwrap();
        s
    });
    let port = session.listen_addr().unwrap().port();
    (session, hash, port)
}

fn wait_settled(engine: &Arc<MaglevEngine>, id: &str) {
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while engine.meta.lock().get(id).is_some_and(|m| m.pending.is_some()) && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(engine.meta.lock().get(id).unwrap().pending.is_none(), "still waiting for its metadata");
}

fn assert_tracker_only(engine: &Arc<MaglevEngine>, id: &str, when: &str) {
    let detail = engine.detail(id).unwrap();
    assert!(detail.snapshot.private_discovery, "{when}: still restricted");
    let added = engine.add_trackers(id, r#"["https://public.example/announce"]"#);
    assert!(matches!(added, Err(e) if e.code == ErrorCode::Unsupported), "{when}: a public tracker was accepted");
    let out = engine.session_dir.join("export.torrent");
    assert!(engine.export_torrent(id, &out.to_string_lossy()).is_err(), "{when}: it can be exported");
}

// Many sites that ask for an account never set the private flag. Such a torrent is added, and it stays tracker-only
// after a recheck and a restart.
#[test]
fn a_private_result_without_the_private_flag_is_added_and_stays_tracker_only() {
    let _wifi_only = boost_off_for_peers();
    let (engine, base) = debrid_test_engine("private-unflagged");
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(2).build().unwrap();
    let (seeder, hash, port) = unflagged_seeder(&rt, &base);
    let (tracker, _) = fake_tracker(vec![port]);
    let tracker = tracker.replace(':', "%3A").replace('/', "%2F");
    let source = format!("magnet:?xt=urn:btih:{hash}&tr={tracker}&x.maglev.private=1");
    let added = engine.add_torrent(&source, "{}").unwrap();
    let (_, id20) = MaglevEngine::parse_id(&added.id).unwrap();
    let h = wait_added(&engine, id20);
    let pending = engine.meta.lock().get(&added.id).and_then(|m| m.pending.clone());
    let h = h.unwrap_or_else(|| panic!("not added: {pending:?}"));
    wait_settled(&engine, &added.id);
    assert!(!h.with_metadata(|m| m.info.info().private).unwrap(), "the torrent has no private flag");
    assert_tracker_only(&engine, &added.id, "after the add");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    engine.run(Duration::from_secs(30), engine.recheck_async(&added.id, id20, &h, None, None, false)).unwrap().unwrap();
    assert_tracker_only(&engine, &added.id, "after a recheck");
    let _ = engine.shutdown();
    drop(engine);
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine =
        MaglevEngine::new(cfg, base.join("session").to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
    assert!(wait_added(&engine, id20).is_some());
    assert_tracker_only(&engine, &added.id, "after a restart");
    let _ = engine.shutdown();
    rt.block_on(seeder.stop());
    let _ = std::fs::remove_dir_all(&base);
}

// An indexer that says nothing about privacy: every supplied tracker is kept, and once the metadata shows no private flag
// the torrent has no restriction left.
#[test]
fn an_unclassified_result_that_turns_out_public_is_an_ordinary_torrent() {
    let _wifi_only = boost_off_for_peers();
    let (engine, base) = debrid_test_engine("unclassified-public");
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(2).build().unwrap();
    let (seeder, hash, port) = unflagged_seeder(&rt, &base);
    let trackers = [fake_tracker(vec![]).0, fake_tracker(vec![]).0, fake_tracker(vec![port]).0];
    let fields: String = trackers.iter().map(|t| format!("&tr={}", t.replace(':', "%3A").replace('/', "%2F"))).collect();
    let source = format!("magnet:?xt=urn:btih:{hash}&dn=Example{fields}&x.maglev.private=unknown");
    let added = engine.add_torrent(&source, "{}").unwrap();
    assert!(engine.meta.lock().get(&added.id).unwrap().private_discovery, "not shared before its metadata is known");
    let (_, id20) = MaglevEngine::parse_id(&added.id).unwrap();
    let h = wait_added(&engine, id20).expect("the third tracker has the only peer");
    wait_settled(&engine, &added.id);
    let detail = engine.detail(&added.id).unwrap();
    assert!(!detail.snapshot.private_discovery, "no restriction once the metadata shows a public torrent");
    let mut want: Vec<String> = trackers.to_vec();
    want.sort();
    assert_eq!(h.trackers(), want, "every supplied tracker is kept");
    assert_eq!(engine.add_trackers(&added.id, r#"["https://public.example/announce"]"#).unwrap().added, 1);
    assert!(engine.export_torrent(&added.id, &base.join("out.torrent").to_string_lossy()).is_ok());
    // Closed between the add and the save of its record: the old restriction must not come back.
    engine.meta.lock().update(&added.id, |m| {
        m.private_discovery = true;
        m.pending = Some(PendingAdd {
            source: source.clone(),
            name: None,
            only_files: None,
            output_folder: None,
            sequential: false,
            file_priorities: None,
            error: None,
            sort: None,
            category: None,
            sort_folders: None,
            folder_exact: false,
            keep_missing_files: false,
            foreign_left: Vec::new(),
            total_bytes: 0,
        });
    });
    engine.resume_pending_adds();
    assert!(!engine.detail(&added.id).unwrap().snapshot.private_discovery);
    let _ = engine.shutdown();
    rt.block_on(seeder.stop());
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn an_unclassified_magnet_without_a_tracker_is_accepted() {
    let (engine, base) = debrid_test_engine("unclassified-bare");
    let bare = "magnet:?xt=urn:btih:3333333333333333333333333333333333333333&dn=Example&x.maglev.private=unknown";
    let added = engine.add_torrent(bare, r#"{"paused":true}"#).map_err(|e| e.message);
    assert_eq!(added.map(|a| a.id), Ok("3".repeat(40)));
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A private result with no tracker opens with its .torrent file. The hash the indexer named has to match, and the
// restriction lasts through a folder choice.
#[test]
fn a_private_file_without_the_flag_is_checked_and_stays_tracker_only() {
    let (engine, base) = debrid_test_engine("private-file");
    let tracker = "http://127.0.0.1:1/passkey/announce";
    let bytes = format!(
        "d8:announce{}:{tracker}4:infod6:lengthi16384e4:name5:v.bin12:piece lengthi16384e6:pieces20:vvvvvvvvvvvvvvvvvvvvee",
        tracker.len()
    );
    let tpath = base.join("v.torrent");
    std::fs::write(&tpath, &bytes).unwrap();
    let hash = librqbit::torrent_from_bytes(bytes.as_bytes()).unwrap().info_hash.as_string();
    let dl = base.join("dl");
    let opts = |hash: &str| {
        serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false, "tracker_only_hash": hash }).to_string()
    };
    let wrong = engine.add_torrent(&tpath.to_string_lossy(), &opts(&"4".repeat(40)));
    assert!(matches!(wrong, Err(e) if e.code == ErrorCode::InvalidSource), "a file with another hash was added");
    std::fs::write(dl.join("v.bin"), vec![7u8; 20_000]).unwrap();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts(&hash)).unwrap();
    assert_eq!(added.hold_reason.as_deref(), Some(HOLD_LONGER));
    assert!(engine.detail(&added.id).unwrap().snapshot.private_discovery, "restricted while it waits for a folder");
    let picked = base.join("picked");
    std::fs::create_dir_all(&picked).unwrap();
    engine.resolve_files(&added.id, "folder", "[]", &picked.to_string_lossy()).unwrap();
    let (_, id20) = MaglevEngine::parse_id(&added.id).unwrap();
    assert!(wait_added(&engine, id20).is_some());
    wait_settled(&engine, &added.id);
    assert_tracker_only(&engine, &added.id, "after the folder choice");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// The session itself must keep a restricted torrent away from its own trackers, now and after a restart: it starts
// restored torrents before the engine can say anything about them.
#[test]
fn the_session_keeps_an_unflagged_torrent_on_its_own_tracker_after_a_restart() {
    let base = std::env::temp_dir().join(format!("maglev-tracker-only-session-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(&base).unwrap();
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(2).build().unwrap();
    for restricted in [true, false] {
        let dir = base.join(restricted.to_string());
        let (own, own_asked) = fake_tracker(vec![]);
        let (public, public_asked) = fake_tracker(vec![]);
        let read = |c: &std::sync::atomic::AtomicUsize| c.load(std::sync::atomic::Ordering::SeqCst);
        let bytes = format!(
            "d8:announce{}:{own}4:infod6:lengthi16384e4:name5:y.bin12:piece lengthi16384e6:pieces20:yyyyyyyyyyyyyyyyyyyyee",
            own.len()
        );
        rt.block_on(async {
            for first in [true, false] {
                let before = (read(&own_asked), read(&public_asked));
                let opts = quiet_session(&dir, &[&public], true);
                let s = librqbit::Session::new_with_opts(dir.clone(), opts).await.unwrap();
                if first {
                    let opts = AddTorrentOptions { private_discovery: restricted, ..Default::default() };
                    s.add_torrent(AddTorrent::from_bytes(bytes.clone().into_bytes()), Some(opts)).await.unwrap();
                }
                let deadline = std::time::Instant::now() + Duration::from_secs(10);
                while std::time::Instant::now() < deadline
                    && (read(&own_asked) == before.0 || (!restricted && read(&public_asked) == before.1))
                {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
                assert!(read(&own_asked) > before.0, "its own tracker is asked (first run: {first})");
                assert_eq!(read(&public_asked) > before.1, !restricted, "session tracker (first run: {first})");
                s.stop().await;
            }
        });
    }
    let _ = std::fs::remove_dir_all(&base);
}

// A private torrent uses one tracker. With several in its file that is the first usable one, `announce` before
// `announce-list`, and the same one every time: an account's traffic must not move to another tracker by chance.
#[test]
fn a_private_file_with_several_trackers_always_uses_its_first_usable_one() {
    let base = std::env::temp_dir().join(format!("maglev-several-trackers-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(&base).unwrap();
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(2).build().unwrap();
    let text = |url: &str| format!("{}:{url}", url.len());
    let read = |c: &std::sync::atomic::AtomicUsize| c.load(std::sync::atomic::Ordering::SeqCst);
    for flagged in [true, false] {
        let dir = base.join(flagged.to_string());
        let (own, own_asked) = fake_tracker(vec![]);
        let others: Vec<_> = (0..3).map(|_| fake_tracker(vec![])).collect();
        // The flagged file names its tracker in `announce` only. The other one starts with addresses no announce can use.
        let (announce, first_tier) = if flagged {
            (own.clone(), text(&others[0].0))
        } else {
            ("ftp://127.0.0.1/announce".to_string(), format!("{}{}", text("udp://127.0.0.1/announce"), text(&own)))
        };
        let bytes = format!(
            "d8:announce{}13:announce-listll{first_tier}el{}{}ee4:infod6:lengthi16384e4:name5:s.bin12:piece lengthi16384e6:pieces20:ssssssssssssssssssss{}ee",
            text(&announce),
            text(&others[1].0),
            text(&others[2].0),
            if flagged { "7:privatei1e" } else { "" },
        );
        let add = |s: &Arc<librqbit::Session>, bytes: Vec<u8>| {
            let (s, dir) = (s.clone(), dir.clone());
            async move {
                let opts = AddTorrentOptions {
                    private_discovery: !flagged,
                    overwrite: true,
                    output_folder: Some(dir.to_string_lossy().into_owned()),
                    ..Default::default()
                };
                s.add_torrent(AddTorrent::from_bytes(bytes), Some(opts)).await.unwrap().into_handle().unwrap()
            }
        };
        let only_own = |before: usize, when: String| {
            let (own_asked, others) = (&own_asked, &others);
            async move {
                let deadline = std::time::Instant::now() + Duration::from_secs(10);
                while std::time::Instant::now() < deadline && read(own_asked) == before {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
                let asked: Vec<usize> = others.iter().map(|(_, c)| read(c)).collect();
                assert_eq!(asked, [0, 0, 0], "flagged {flagged}, {when}: another tracker of the file was asked");
                assert!(read(own_asked) > before, "flagged {flagged}, {when}: its first usable tracker was not asked");
            }
        };
        rt.block_on(async {
            for run in 0..4 {
                let before = read(&own_asked);
                let s = librqbit::Session::new_with_opts(dir.clone(), quiet_session(&dir, &[], true)).await.unwrap();
                if run == 0 {
                    add(&s, bytes.clone().into_bytes()).await;
                }
                only_own(before, format!("run {run}")).await;
                // A recheck forgets the torrent and adds the file it kept.
                let h = s.with_torrents(|t| t.map(|(_, h)| h.clone()).next()).unwrap();
                let kept = h.with_metadata(|m| m.torrent_bytes.clone()).unwrap();
                s.delete(TorrentIdOrHash::Hash(h.info_hash()), false).await.unwrap();
                let before = read(&own_asked);
                add(&s, kept.to_vec()).await;
                only_own(before, format!("the recheck in run {run}")).await;
                s.stop().await;
            }
        });
    }
    let _ = std::fs::remove_dir_all(&base);
}

// The add a record waits for can find its torrent already in the session. The session then says whether it is restricted.
#[test]
fn a_waiting_add_that_is_already_there_takes_the_restriction_of_the_session() {
    let (engine, base) = debrid_test_engine("already-there");
    for flagged in [false, true] {
        let name = if flagged { "p" } else { "o" };
        let bytes = format!(
            "d4:infod6:lengthi16384e4:name5:{name}.bin12:piece lengthi16384e6:pieces20:{}{}ee",
            name.repeat(20),
            if flagged { "7:privatei1e" } else { "" },
        );
        let path = base.join(format!("{name}.torrent"));
        std::fs::write(&path, bytes).unwrap();
        let opts = serde_json::json!({ "output_folder": base.join("dl"), "sort": false, "paused": true }).to_string();
        let added = engine.add_torrent(&path.to_string_lossy(), &opts).unwrap();
        let pending = PendingAdd {
            source: path.to_string_lossy().into_owned(),
            name: None,
            only_files: None,
            output_folder: Some(base.join("dl").to_string_lossy().into_owned()),
            sequential: false,
            file_priorities: None,
            error: None,
            sort: Some(false),
            category: None,
            sort_folders: None,
            folder_exact: false,
            keep_missing_files: false,
            foreign_left: Vec::new(),
            total_bytes: 0,
        };
        engine.meta.lock().update(&added.id, |m| {
            m.private_discovery = !flagged;
            m.pending = Some(pending.clone());
        });
        engine.spawn_pending(added.id.clone(), pending);
        wait_settled(&engine, &added.id);
        assert_eq!(engine.meta.lock().get(&added.id).unwrap().private_discovery, flagged, "private flag in the file: {flagged}");
    }
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn magnet_pending_captures_sort_setting_at_add_time() {
    let base = std::env::temp_dir().join(format!("maglev-magnet-sort-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();

    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"sort_by_type":{"enabled":true}}"#;
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    let added = engine
        .add_torrent("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567", r#"{"paused":true}"#)
        .unwrap();
    let off_cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"sort_by_type":{"enabled":false}}"#;
    engine.apply_config(off_cfg).unwrap();
    let pending_sort = engine
        .meta
        .lock()
        .get(&added.id)
        .and_then(|m| m.pending.as_ref().and_then(|p| p.sort));
    assert_eq!(pending_sort, Some(true));

    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

fn debrid_test_engine(name: &str) -> (Arc<MaglevEngine>, std::path::PathBuf) {
    let base = std::env::temp_dir().join(format!("maglev-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    (MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap(), base)
}

fn debrid_job(n: u32, phase: crate::debrid::machine::Phase) -> crate::debrid::machine::Job {
    let hash = format!("{n:040x}");
    let mut j = crate::debrid::machine::Job::new(
        format!("dj_test_{n}"),
        crate::debrid::Service::TorBox,
        format!("magnet:?xt=urn:btih:{hash}"),
        hash,
        now_secs(),
    );
    j.phase = phase;
    j
}

/// The real engine starts a poll immediately. Only a concurrent claim may
/// delay this command. Any other refusal, or a stuck claim, fails the test.
fn handover_after_poll(engine: &MaglevEngine, id: &str) -> String {
    let start = std::time::Instant::now();
    loop {
        match engine.debrid.hand_to_torrent(id) {
            Ok(hash) => return hash,
            Err(e) if e.code == ErrorCode::InvalidState && e.message == "Try again when the transfer stops" => {
                assert!(start.elapsed() < Duration::from_secs(2), "poll did not release {id}");
                std::thread::sleep(Duration::from_millis(1));
            }
            Err(e) => panic!("hand-over failed for {id}: {e:?}"),
        }
    }
}

// The snapshot (`list`) and "Download with Maglev instead" ran into each other: one held `meta` and waited for the
// job store, the other the reverse. Both run in a loop here; a deadlock fails on the timeout instead of hanging.
#[test]
fn list_and_a_debrid_hand_over_never_deadlock() {
    let (engine, base) = debrid_test_engine("debrid-abba");
    let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let (tx, rx) = std::sync::mpsc::channel();
    let lister = {
        let (e, done) = (engine.clone(), done.clone());
        std::thread::spawn(move || {
            while !done.load(std::sync::atomic::Ordering::SeqCst) {
                e.list().unwrap();
            }
        })
    };
    let hander = {
        let e = engine.clone();
        std::thread::spawn(move || {
            for n in 1..=150 {
                let j = debrid_job(n, crate::debrid::machine::Phase::Ask);
                let id = j.id.clone();
                e.debrid.insert_for_test(j);
                handover_after_poll(&e, &id);
            }
            let _ = tx.send(());
        })
    };
    let finished = rx.recv_timeout(Duration::from_secs(60));
    done.store(true, std::sync::atomic::Ordering::SeqCst);
    assert!(finished.is_ok(), "list and hand_to_torrent deadlocked");
    hander.join().unwrap();
    lister.join().unwrap();
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A .torrent file shows its hash only once read: one a debrid job already fetches is refused like its magnet.
#[test]
fn a_torrent_file_a_debrid_job_owns_is_refused() {
    let (engine, base) = debrid_test_engine("debrid-file-dup");
    let bytes: &[u8] = b"d4:infod6:lengthi16384e4:name5:a.bin12:piece lengthi16384e6:pieces20:01234567890123456789ee";
    let tpath = base.join("a.torrent");
    std::fs::write(&tpath, bytes).unwrap();
    let resolved = engine
        .run(Duration::from_secs(10), engine.resolve_source(&Source::File(tpath.to_string_lossy().into_owned()), "", None))
        .unwrap()
        .unwrap();
    let mut j = debrid_job(1, crate::debrid::machine::Phase::Cloud);
    j.infohash = resolved.info_hash.to_ascii_lowercase();
    engine.debrid.insert_for_test(j);
    let err = match engine.add_torrent(&tpath.to_string_lossy(), r#"{"paused":true}"#) {
        Err(e) => e,
        Ok(_) => panic!("the .torrent file was added beside its debrid job"),
    };
    assert_eq!(err.code, ErrorCode::Duplicate);
    assert_eq!(err.message, EngineError::duplicate_in_debrid("x").message);
    assert!(engine.meta.lock().get(&resolved.info_hash.to_ascii_lowercase()).is_none());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// A single-file `.torrent` whose file is already in `dl`, read-only: an earlier install's file, as this
/// install sees it (it can't be opened for writing). Returns the torrent's path, its id and the file.
#[cfg(unix)]
fn foreign_setup(engine: &Arc<MaglevEngine>, base: &Path) -> (PathBuf, String, PathBuf) {
    use std::os::unix::fs::PermissionsExt;
    let bytes: &[u8] = b"d4:infod6:lengthi16384e4:name5:f.bin12:piece lengthi16384e6:pieces20:ffffffffffffffffffffee";
    let tpath = base.join("f.torrent");
    std::fs::write(&tpath, bytes).unwrap();
    let resolved = engine
        .run(Duration::from_secs(10), engine.resolve_source(&Source::File(tpath.to_string_lossy().into_owned()), "", None))
        .unwrap()
        .unwrap();
    let file = base.join("dl").join("f.bin");
    std::fs::write(&file, b"old").unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o444)).unwrap();
    (tpath, resolved.info_hash.to_ascii_lowercase(), file)
}

#[cfg(unix)]
fn unlock(file: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o644));
}

// An earlier install's file in the torrent's folder: the add holds the torrent for the user's choice. No numbered
// folder, nothing in the session, the file untouched. The same folder is refused; another folder adds it there.
#[cfg(unix)]
#[test]
fn a_foreign_file_holds_the_torrent_until_a_folder_is_picked() {
    let (engine, base) = debrid_test_engine("foreign-hold");
    let (tpath, id, file) = foreign_setup(&engine, &base);
    if can_open_for_write(&file) {
        // Running as root: read-only files are still writable, so there is nothing to check.
        unlock(&file);
        let _ = engine.shutdown();
        let _ = std::fs::remove_dir_all(&base);
        return;
    }
    let dl = base.join("dl");
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    assert_eq!(added.needs_choice.as_deref(), Some(HEALTH_FILES_FOREIGN));
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    assert!(engine.find(hash).is_none(), "a held torrent never enters the session");
    assert!(!dl.join("f.bin (1)").exists(), "no numbered folder");
    assert_eq!(std::fs::read(&file).unwrap(), b"old");
    assert!(held_torrent_path(&engine.session_dir, &id).exists());
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_FOREIGN));
        let p = m.pending.as_ref().unwrap();
        assert!(p.folder_exact && p.total_bytes == 16384);
        let (state, by, _) = pending_view(m.health.as_deref(), m.paused_by.as_deref(), false, None, now_ms());
        assert_eq!((state, by.as_deref()), (TorrentState::Paused, Some(HEALTH_FILES_FOREIGN)));
    }
    // A user Pause (Pause all reaches it the same way) leaves the hold's own tag, so Pick a folder still starts it.
    engine.pause(&id).unwrap();
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(HEALTH_FILES_FOREIGN));
    // Only `folder` answers a held torrent, and its own folder again is refused.
    assert_eq!(engine.resolve_files(&id, "again", "[0]", "").unwrap_err().code, ErrorCode::InvalidArgument);
    let same = engine.resolve_files(&id, "folder", "[]", &dl.to_string_lossy()).unwrap_err();
    assert_eq!(same.code, ErrorCode::Permission);
    assert!(same.message.contains("holds the old files"), "{}", same.message);
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_FOREIGN));
    // The type folder recorded when it was held survives the add that follows the choice.
    engine.meta.lock().update(&id, |m| m.sorted_into = Some("Movies".to_string()));
    // Another folder: the torrent is added there, and the old folder is remembered for the page.
    let other = base.join("other");
    std::fs::create_dir_all(&other).unwrap();
    engine.resolve_files(&id, "folder", "[]", &other.to_string_lossy()).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert_eq!(m.old_folder.as_deref(), Some(dl.to_string_lossy().as_ref()));
    }
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    while engine.find(hash).is_none() && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(50));
    }
    let h = engine.find(hash).expect("added at the picked folder");
    assert_eq!(h.output_folder(), other.as_path());
    assert_eq!(std::fs::read(&file).unwrap(), b"old", "the earlier install's file stays as it was");
    // The record is written right after the add; give it a moment.
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while engine.meta.lock().get(&id).is_some_and(|m| m.pending.is_some()) && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert!(m.pending.is_none());
        assert_eq!(m.sorted_into.as_deref(), Some("Movies"));
        assert_eq!(m.paused_by, None, "nothing left it paused");
    }
    assert!(!held_torrent_path(&engine.session_dir, &id).exists(), "the saved copy is gone once added");
    unlock(&file);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// An add records whether its files were already on disk, before librqbit opens them: a batch's Undo keeps
// them then. A torrent whose file is new says false; one added over a file of its name says true.
#[test]
fn an_add_records_whether_its_files_were_already_on_disk() {
    let (engine, base) = debrid_test_engine("files-were-there");
    let dl = base.join("dl");
    std::fs::create_dir_all(&dl).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let mut seen = Vec::new();
    for (name, there) in [("n.bin", false), ("o.bin", true)] {
        let bytes = format!("d4:infod6:lengthi16384e4:name5:{name}12:piece lengthi16384e6:pieces20:ffffffffffffffffffffee");
        let tpath = base.join(format!("{name}.torrent"));
        std::fs::write(&tpath, bytes).unwrap();
        if there {
            std::fs::write(dl.join(name), vec![7u8; 16384]).unwrap();
        }
        let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
        assert!(added.needs_choice.is_none());
        seen.push(engine.meta.lock().get(&added.id).and_then(|m| m.files_were_there));
        let list = engine.list().unwrap();
        let row = list["torrents"].as_array().unwrap().iter().find(|t| t["id"] == added.id.as_str()).unwrap().clone();
        assert_eq!(row["files_were_there"], serde_json::json!(there), "the list sends it");
    }
    assert_eq!(seen, vec![Some(false), Some(true)]);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A folder in staging mode is added with `keep_missing_files`: librqbit's check ends without making an empty file for a
// file that isn't there, so the user's own copy read into staging afterwards is not turned away by a file librqbit
// just made. Without the option the empty file is made at the add, as before.
#[test]
fn keep_missing_files_leaves_a_missing_file_missing_after_the_check() {
    let (engine, base) = debrid_test_engine("keep-missing");
    let dl = base.join("dl");
    std::fs::create_dir_all(&dl).unwrap();
    for (name, keep) in [("k.bin", true), ("m.bin", false)] {
        let bytes = format!("d4:infod6:lengthi16384e4:name5:{name}12:piece lengthi16384e6:pieces20:kkkkkkkkkkkkkkkkkkkkee");
        let tpath = base.join(format!("{name}.torrent"));
        std::fs::write(&tpath, bytes).unwrap();
        let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false, "keep_missing_files": keep }).to_string();
        let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
        assert!(added.needs_choice.is_none());
        let h = wait_added(&engine, MaglevEngine::parse_id(&added.id).unwrap().1).expect("added");
        engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
        assert_eq!(dl.join(name).exists(), !keep, "{name}");
    }
    // An empty file has no pieces for a write to make it, so it is still created with the option on.
    let multi = b"d4:infod5:filesld6:lengthi16384e4:pathl5:a.bineed6:lengthi0e4:pathl5:e.bineee4:name3:dir12:piece lengthi16384e6:pieces20:aaaaaaaaaaaaaaaaaaaaee";
    let tpath = base.join("dir.torrent");
    std::fs::write(&tpath, multi).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false, "keep_missing_files": true }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    let h = wait_added(&engine, MaglevEngine::parse_id(&added.id).unwrap().1).expect("added");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    assert!(!dl.join("dir").join("a.bin").exists(), "a.bin stays missing");
    assert!(dl.join("dir").join("e.bin").exists(), "empty e.bin is created");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// Waits until the torrent with `hash` is in the session, up to 20 seconds.
fn wait_added(engine: &Arc<MaglevEngine>, hash: Id20) -> Option<Handle20> {
    let deadline = std::time::Instant::now() + Duration::from_secs(20);
    loop {
        if let Some(h) = engine.find(hash) {
            return Some(h);
        }
        if std::time::Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn default_trackers_are_only_installed_once_on_public_files() {
    let (engine, base) = debrid_test_engine("tracker-defaults");
    let path = base.join("public.torrent");
    std::fs::write(&path, b"d4:infod6:lengthi16384e4:name5:h.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllllee").unwrap();
    let opts = serde_json::json!({
        "output_folder": base.join("dl"), "paused": true, "sort": false,
        "default_trackers": ["https://EXAMPLE.org:443/announce", "https://example.org/announce", "bad"]
    });
    let added = engine.add_torrent(&path.to_string_lossy(), &opts.to_string()).unwrap();
    let again = engine.add_torrent(&path.to_string_lossy(), r#"{"default_trackers":["https://other.example/"]}"#);
    assert!(again.is_err());
    let detail = engine.detail(&added.id).unwrap();
    assert_eq!(detail.trackers.len(), 1);
    assert_eq!(detail.trackers[0].url, "https://example.org/announce");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn private_tracker_details_hide_credentials() {
    let (engine, base) = debrid_test_engine("private-tracker");
    let bytes = b"d8:announce44:http://127.0.0.1:1/passkey/announce?key=test4:infod6:lengthi16384e4:name5:h.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllll7:privatei1eee";
    let path = base.join("private.torrent");
    std::fs::write(&path, bytes).unwrap();
    let opts = serde_json::json!({"output_folder": base.join("dl"), "sort": false, "default_trackers": ["https://other.example/"]}).to_string();
    let added = engine.add_torrent(&path.to_string_lossy(), &opts).unwrap();
    let detail = engine.detail(&added.id).unwrap();
    assert!(detail.snapshot.private_discovery);
    assert_eq!(detail.trackers.len(), 1);
    assert_eq!(detail.trackers[0].url, "127.0.0.1");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn private_file_waiting_for_a_folder_stays_out_of_backups() {
    let (engine, base) = debrid_test_engine("private-held");
    let bytes = b"d4:infod6:lengthi16384e4:name5:h.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllll7:privatei1eee";
    let tpath = base.join("private.torrent");
    std::fs::write(&tpath, bytes).unwrap();
    let dl = base.join("dl");
    std::fs::write(dl.join("h.bin"), vec![7u8; 20_000]).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    assert_eq!(added.hold_reason.as_deref(), Some(HOLD_LONGER));
    {
        let meta = engine.meta.lock();
        let m = meta.get(&added.id).unwrap();
        let snap = engine.pending_snapshot(&added.id, m, m.pending.as_ref().unwrap());
        assert!(snap.private_discovery);
    }
    // Older saves have no privacy field. Recover it from the retained metadata on startup.
    engine.meta.lock().update(&added.id, |m| m.private_discovery = false);
    engine.resume_pending_adds();
    assert!(engine.meta.lock().get(&added.id).unwrap().private_discovery);
    // Folder already chosen, with the same retained file. Keep the worker dormant to inspect startup.
    engine.meta.lock().update(&added.id, |m| {
        m.private_discovery = false;
        m.health = Some(HEALTH_NO_PEERS.into());
    });
    engine.resume_pending_adds();
    assert!(engine.detail(&added.id).unwrap().snapshot.private_discovery);
    // Android can reopen the same app directory through a different path.
    engine.meta.lock().update(&added.id, |m| {
        m.private_discovery = false;
        m.pending.as_mut().unwrap().source = format!("/data/data/example/held/{}.torrent", added.id);
    });
    engine.resume_pending_adds();
    assert!(engine.detail(&added.id).unwrap().snapshot.private_discovery);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A file of the same name that is bigger than the torrent's file is never cut: librqbit would set it to the
// torrent's length before checking a piece. The torrent is held for the user's choice instead, with a reason
// the page can show; its own folder is refused again, and a folder without the file adds it there.
#[test]
fn a_longer_file_of_the_same_name_is_never_cut_and_holds_the_torrent() {
    let (engine, base) = debrid_test_engine("longer-hold");
    let bytes: &[u8] = b"d4:infod6:lengthi16384e4:name5:l.bin12:piece lengthi16384e6:pieces20:llllllllllllllllllllee";
    let tpath = base.join("l.torrent");
    std::fs::write(&tpath, bytes).unwrap();
    let dl = base.join("dl");
    let file = dl.join("l.bin");
    let theirs = vec![7u8; 20_000];
    std::fs::write(&file, &theirs).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    assert_eq!(added.needs_choice.as_deref(), Some(HEALTH_FILES_FOREIGN));
    assert_eq!(added.hold_reason.as_deref(), Some(HOLD_LONGER));
    let id = added.id.clone();
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    assert!(engine.find(hash).is_none(), "a held torrent never enters the session");
    assert_eq!(std::fs::read(&file).unwrap(), theirs, "the bigger file is untouched");
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_FOREIGN));
        assert_eq!(hold_reason_of(m).as_deref(), Some(HOLD_LONGER));
    }
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        let snap = engine.pending_snapshot(&id, m, m.pending.as_ref().unwrap());
        assert_eq!(snap.hold_reason.as_deref(), Some(HOLD_LONGER));
    }
    // Its own folder again would cut the same file.
    let same = engine.resolve_files(&id, "folder", "[]", &dl.to_string_lossy()).unwrap_err();
    assert_eq!(same.code, ErrorCode::Permission);
    assert!(same.message.contains("bigger file"), "{}", same.message);
    // Another folder that also has a bigger file of that name is refused the same way.
    let busy = base.join("busy");
    std::fs::create_dir_all(&busy).unwrap();
    std::fs::write(busy.join("l.bin"), vec![1u8; 16_385]).unwrap();
    let err = engine.resolve_files(&id, "folder", "[]", &busy.to_string_lossy()).unwrap_err();
    assert_eq!((err.code, err.message.clone()), (ErrorCode::Permission, longer_folder_error().message));
    assert_eq!(std::fs::read(busy.join("l.bin")).unwrap().len(), 16_385);
    // An empty folder: added there, and the reason goes with the hold.
    let other = base.join("other");
    std::fs::create_dir_all(&other).unwrap();
    engine.resolve_files(&id, "folder", "[]", &other.to_string_lossy()).unwrap();
    assert!(engine.meta.lock().get(&id).unwrap().hold_reason.is_none());
    let h = wait_added(&engine, hash).expect("added at the picked folder");
    assert_eq!(h.output_folder(), other.as_path());
    assert_eq!(std::fs::read(&file).unwrap(), theirs, "the bigger file stays as it was");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A file of the same length, or a shorter one, is added as before: growing a file loses nothing, and librqbit
// checks the pieces already in it. A bigger file the user skipped is never opened, so it doesn't hold the torrent.
#[test]
fn equal_or_shorter_files_and_skipped_files_add_as_before() {
    let (engine, base) = debrid_test_engine("longer-fine");
    let dl = base.join("dl");
    let add = |tname: &str, bytes: &[u8], extra: serde_json::Value| {
        let tpath = base.join(tname);
        std::fs::write(&tpath, bytes).unwrap();
        let mut opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false });
        for (k, v) in extra.as_object().unwrap() {
            opts[k] = v.clone();
        }
        engine.add_torrent(&tpath.to_string_lossy(), &opts.to_string()).unwrap()
    };
    // Same length.
    std::fs::write(dl.join("e.bin"), vec![0u8; 16_384]).unwrap();
    let eq = add(
        "e.torrent",
        b"d4:infod6:lengthi16384e4:name5:e.bin12:piece lengthi16384e6:pieces20:eeeeeeeeeeeeeeeeeeeeee",
        serde_json::json!({}),
    );
    assert!(eq.needs_choice.is_none() && eq.hold_reason.is_none());
    assert!(wait_added(&engine, MaglevEngine::parse_id(&eq.id).unwrap().1).is_some());
    // Shorter.
    std::fs::write(dl.join("s.bin"), b"short").unwrap();
    let short = add(
        "s.torrent",
        b"d4:infod6:lengthi16384e4:name5:s.bin12:piece lengthi16384e6:pieces20:ssssssssssssssssssssee",
        serde_json::json!({}),
    );
    assert!(short.needs_choice.is_none());
    assert!(wait_added(&engine, MaglevEngine::parse_id(&short.id).unwrap().1).is_some());
    // Two files; the bigger `b.bin` sits in the folder but only `a.bin` is downloaded.
    let pack = dl.join("pack");
    std::fs::create_dir_all(&pack).unwrap();
    let theirs = vec![9u8; 40_000];
    std::fs::write(pack.join("b.bin"), &theirs).unwrap();
    let multi: &[u8] = b"d4:infod5:filesld6:lengthi16384e4:pathl5:a.bineed6:lengthi16384e4:pathl5:b.bineee4:name4:pack12:piece lengthi16384e6:pieces40:aaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbee";
    let skipped = add("p.torrent", multi, serde_json::json!({ "only_files": [0] }));
    assert!(skipped.needs_choice.is_none(), "a skipped file never holds the torrent");
    assert!(wait_added(&engine, MaglevEngine::parse_id(&skipped.id).unwrap().1).is_some());
    assert_eq!(std::fs::read(pack.join("b.bin")).unwrap(), theirs, "the skipped file is untouched");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A torrent named with spaces around it, added without a folder: the folder the check looked at is the one it
// is written in, not a spaced twin librqbit would pick for itself.
#[test]
fn a_name_with_spaces_is_written_where_it_was_checked() {
    let (engine, base) = debrid_test_engine("longer-spaced");
    let dl = base.join("dl");
    let multi: &[u8] = b"d4:infod5:filesld6:lengthi16384e4:pathl5:a.bineed6:lengthi16384e4:pathl5:b.bineee4:name6: Pack 12:piece lengthi16384e6:pieces40:aaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbee";
    let tpath = base.join("sp.torrent");
    std::fs::write(&tpath, multi).unwrap();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &serde_json::json!({ "sort": false }).to_string()).unwrap();
    assert!(added.needs_choice.is_none());
    let h = wait_added(&engine, MaglevEngine::parse_id(&added.id).unwrap().1).expect("added");
    assert_eq!(h.output_folder(), dl.join("Pack").as_path());
    // No name at all: librqbit would write under the longest file's name, the check looked at `Unnamed torrent`.
    let unnamed: &[u8] = b"d4:infod5:filesld6:lengthi16384e4:pathl5:c.bineed6:lengthi16384e4:pathl5:d.bineee12:piece lengthi16384e6:pieces40:ccccccccccccccccccccddddddddddddddddddddee";
    let upath = base.join("un.torrent");
    std::fs::write(&upath, unnamed).unwrap();
    let added = engine.add_torrent(&upath.to_string_lossy(), &serde_json::json!({ "sort": false }).to_string()).unwrap();
    assert!(added.needs_choice.is_none());
    let h = wait_added(&engine, MaglevEngine::parse_id(&added.id).unwrap().1).expect("added");
    assert_eq!(h.output_folder(), dl.join("Unnamed torrent").as_path());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A second folder answer while the first one's add is still under way says so, instead of "gone".
#[test]
fn a_second_folder_answer_says_the_torrent_already_has_one() {
    let (engine, base) = debrid_test_engine("foreign-twice");
    let id = "1111111111111111111111111111111111111111".to_string();
    let pending = PendingAdd {
        source: held_torrent_path(&engine.session_dir, &id).to_string_lossy().into_owned(),
        name: None,
        only_files: None,
        output_folder: Some(base.join("picked").to_string_lossy().into_owned()),
        sequential: false,
        file_priorities: None,
        error: None,
        sort: Some(false),
        category: None,
        sort_folders: None,
        folder_exact: true,
        keep_missing_files: false,
        foreign_left: Vec::new(),
        total_bytes: 0,
    };
    engine
        .meta
        .lock()
        .insert(&id, TorrentMeta { added_at: now_secs(), pending: Some(pending), ..Default::default() });
    let err = engine.resolve_files(&id, "folder", "[]", &base.to_string_lossy()).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidState);
    assert_eq!(err.message, "This torrent already has a folder.");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Files skipped with per-file choices are never opened, so they don't count in a held torrent's checks.
#[test]
fn held_torrent_files_leave_out_skipped_files() {
    let bytes: &[u8] = b"d4:infod5:filesld6:lengthi8e4:pathl5:a.bineed6:lengthi8e4:pathl5:b.bineee4:name1:x12:piece lengthi16384e6:pieces20:01234567890123456789ee";
    let mut p = PendingAdd {
        source: String::new(),
        name: None,
        only_files: None,
        output_folder: None,
        sequential: false,
        file_priorities: Some(vec![crate::priority::FilePriorityEntry {
            index: 1,
            priority: crate::priority::FilePriority::Skip,
        }]),
        error: None,
        sort: None,
        category: None,
        sort_folders: None,
        folder_exact: true,
        keep_missing_files: false,
        foreign_left: Vec::new(),
        total_bytes: 0,
    };
    let (name, count, rel) = torrent_files(bytes, &p).unwrap();
    assert_eq!((name.as_str(), count, rel), ("x", 2, vec![("a.bin".to_string(), 8)]));
    p.file_priorities = None;
    p.only_files = Some(vec![1]);
    assert_eq!(torrent_files(bytes, &p).unwrap().2, vec![("b.bin".to_string(), 8)]);
    p.only_files = None;
    assert_eq!(torrent_files(bytes, &p).unwrap().2.len(), 2);
}

// Saved `.torrent` copies that no record reads any more are deleted at start; one still waiting stays.
#[test]
fn orphaned_held_copies_are_swept_at_start() {
    let base = std::env::temp_dir().join(format!("maglev-held-sweep-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let held = base.join("held");
    std::fs::create_dir_all(&held).unwrap();
    let mut meta = MetaStore::load(&base);
    let kept = held_torrent_path(&base, "aaaa");
    let orphan = held_torrent_path(&base, "bbbb");
    std::fs::write(&kept, b"x").unwrap();
    std::fs::write(&orphan, b"x").unwrap();
    meta.insert(
        "aaaa",
        TorrentMeta {
            pending: Some(PendingAdd {
                source: kept.to_string_lossy().into_owned(),
                name: None,
                only_files: None,
                output_folder: None,
                sequential: false,
                file_priorities: None,
                error: None,
                sort: None,
                category: None,
                sort_folders: None,
                folder_exact: true,
                keep_missing_files: false,
                foreign_left: Vec::new(),
                total_bytes: 0,
            }),
            ..Default::default()
        },
    );
    sweep_held_torrents(&base, &meta);
    assert!(kept.exists() && !orphan.exists());
    let _ = std::fs::remove_dir_all(&base);
}

// "Download directly" on a debrid job that meets an earlier install's files is a background add: held, no
// answer that asks (the hand-over returns only the id), and the folder can then be chosen, because the job
// that handed it over no longer owns it.
#[cfg(unix)]
#[test]
fn a_debrid_hand_over_onto_foreign_files_is_held() {
    let (engine, base) = debrid_test_engine("foreign-debrid");
    let (tpath, id, file) = foreign_setup(&engine, &base);
    if can_open_for_write(&file) {
        unlock(&file);
        let _ = engine.shutdown();
        let _ = std::fs::remove_dir_all(&base);
        return;
    }
    let mut j = debrid_job(7, crate::debrid::machine::Phase::Cloud);
    j.source = tpath.to_string_lossy().into_owned();
    j.infohash = id.clone();
    j.folder = base.join("dl").to_string_lossy().into_owned();
    let job_id = j.id.clone();
    engine.debrid.insert_for_test(j);
    assert!(engine.debrid.owns_hash(&id));
    assert_eq!(handover_after_poll(&engine, &job_id), id);
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    assert!(engine.find(hash).is_none());
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_FOREIGN));
    assert!(!engine.debrid.owns_hash(&id), "the job handed the torrent over");
    let other = base.join("other");
    std::fs::create_dir_all(&other).unwrap();
    engine.resolve_files(&id, "folder", "[]", &other.to_string_lossy()).unwrap();
    unlock(&file);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A torrent a debrid job still fetches keeps its folder.
#[test]
fn a_folder_change_is_refused_while_a_debrid_job_owns_the_torrent() {
    let (engine, base) = debrid_test_engine("foreign-owned");
    let j = debrid_job(9, crate::debrid::machine::Phase::Cloud);
    let hash = j.infohash.clone();
    engine.debrid.insert_for_test(j);
    let err = engine.resolve_files(&hash, "folder", "[]", &base.to_string_lossy()).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidState);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn magnet_keeps_type_folder_name_from_add_time() {
    let base = std::env::temp_dir().join(format!("maglev-magnet-folder-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();

    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"sort_by_type":{"enabled":true}}"#;
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    let added = engine
        .add_torrent("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567", r#"{"paused":true}"#)
        .unwrap();
    let renamed = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"sort_by_type":{"enabled":true,"folders":{"videos":"Films"}}}"#;
    engine.apply_config(renamed).unwrap();
    assert_eq!(engine.config.lock().sort_by_type.folders.videos, "Films");

    let frozen = engine
        .meta
        .lock()
        .get(&added.id)
        .and_then(|m| m.pending.as_ref().and_then(|p| p.sort_folders.clone()))
        .expect("folder names are kept with the pending add");
    let files = vec![crate::sort::PreviewFile { name: "clip.mp4".into(), size: 1 << 30 }];
    assert_eq!(pick_type_folder(&frozen, None, &files).as_deref(), Some("Videos"));
    assert_eq!(pick_type_folder(&frozen, Some("videos"), &files).as_deref(), Some("Videos"));
    let live = engine.config.lock().sort_by_type.folders.clone();
    assert_eq!(pick_type_folder(&live, None, &files).as_deref(), Some("Films"));

    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// ---- files that were already Maglev's when the torrent was added -------------------------------------------------

/// SHA-1 of `data`, to build a torrent whose pieces really match the bytes written next to it.
fn sha1_of(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for chunk in msg.chunks(64) {
        let mut w = [0u32; 80];
        for (i, b) in chunk.chunks(4).enumerate() {
            w[i] = u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = t;
        }
        for (x, y) in h.iter_mut().zip([a, b, c, d, e]) {
            *x = x.wrapping_add(y);
        }
    }
    let mut out = [0u8; 20];
    for (i, x) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&x.to_be_bytes());
    }
    out
}

#[test]
fn the_test_sha1_matches_the_known_answer() {
    let hex: String = sha1_of(b"abc").iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(hex, "a9993e364706816aba3e25717850c26c9cd0d89d");
}

/// Three files of one piece each (16 KiB), named `a.bin`, `b.bin`, `c.bin`, in a torrent called `Show`.
pub(super) fn three_file_torrent(pieces: &[Vec<u8>; 3]) -> Vec<u8> {
    let mut t = b"d4:infod5:filesl".to_vec();
    for name in ["a.bin", "b.bin", "c.bin"] {
        t.extend_from_slice(format!("d6:lengthi16384e4:pathl5:{name}ee").as_bytes());
    }
    t.extend_from_slice(b"e4:name4:Show12:piece lengthi16384e6:pieces60:");
    for p in pieces {
        t.extend_from_slice(&sha1_of(p));
    }
    t.extend_from_slice(b"ee");
    t
}

/// Adds the three-file torrent over what is already in `dl/Show`, and waits for the gate to be judged.
fn add_over_existing(
    name: &str,
    existing: &[(&str, Vec<u8>)],
) -> (Arc<MaglevEngine>, std::path::PathBuf, String, std::path::PathBuf) {
    let (engine, base) = debrid_test_engine(name);
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    let dl = base.join("dl");
    let dir = dl.join("Show");
    std::fs::create_dir_all(&dir).unwrap();
    for (f, bytes) in existing {
        std::fs::write(dir.join(f), bytes).unwrap();
    }
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, three_file_torrent(&pieces)).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    assert!(added.needs_choice.is_none(), "Maglev's own files never hold the add");
    let (_, hash) = MaglevEngine::parse_id(&added.id).unwrap();
    wait_added(&engine, hash).expect("added");
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let judged = engine.meta.lock().get(&added.id).is_some_and(|m| m.gate.is_empty());
        if judged {
            break;
        }
        assert!(Instant::now() < deadline, "the check never ended");
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
    (engine, base, added.id, dir)
}

// Files of Maglev's own that all match continue with no question; the card counts them as ready.
#[test]
fn own_files_that_match_continue_without_a_question() {
    let right = vec![1u8; 16_384];
    let (engine, base, id, _) = add_over_existing("own-match", &[("a.bin", right)]);
    let meta = engine.meta.lock();
    let m = meta.get(&id).unwrap();
    assert_eq!(m.health, None);
    assert_eq!(m.ready, Some(ReadyFiles { ready: 1, of: 3 }));
    assert!(m.mismatch.is_empty());
    drop(meta);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A file that is there, holds data and matches no piece is never written over: the torrent waits for Skip them or
// Replace. A file of zeros (what a torrent leaves when it never wrote to it) is not a question.
#[test]
fn a_file_that_matches_nothing_holds_the_torrent_and_skip_leaves_it_alone() {
    let theirs = vec![9u8; 16_384];
    let (engine, base, id, dir) = add_over_existing(
        "own-mismatch-skip",
        &[("a.bin", vec![1u8; 16_384]), ("b.bin", theirs.clone()), ("c.bin", vec![0u8; 16_384])],
    );
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_MISMATCH));
        assert_eq!(m.mismatch, vec![1]);
        assert_eq!(m.ready, Some(ReadyFiles { ready: 1, of: 3 }));
        let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
        assert!(!is_running(rq_state(&h.stats())), "nothing is written before the answer");
        assert_eq!(mismatch_of(m), vec![1]);
    }
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), theirs);
    // Resume doesn't get around the question.
    assert_eq!(engine.resume(&id).unwrap_err().code, ErrorCode::Unsupported);
    // Another action is refused for a torrent that is not waiting.
    engine.resolve_files(&id, "skip_mismatch", "[]", "").unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert!(m.mismatch.is_empty());
    }
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert!(!h.only_files().unwrap().contains(&1), "the skipped file is left out");
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), theirs, "byte for byte as it was");
    assert_eq!(
        engine.resolve_files(&id, "skip_mismatch", "[]", "").unwrap_err().code,
        ErrorCode::InvalidState
    );
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn replace_deletes_the_file_that_matched_nothing_so_it_downloads_fresh() {
    let theirs = vec![9u8; 16_384];
    let (engine, base, id, dir) = add_over_existing("own-mismatch-replace", &[("b.bin", theirs.clone())]);
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_MISMATCH));
    engine.resolve_files(&id, "replace_mismatch", "[]", "").unwrap();
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert_eq!(m.health, None);
    assert!(std::fs::read(dir.join("b.bin")).map(|b| b != theirs).unwrap_or(true), "the old bytes are gone");
    let h = engine.find(MaglevEngine::parse_id(&id).unwrap().1).unwrap();
    assert!(h.only_files().is_none_or(|o| o.contains(&1)), "it downloads again");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Kotlin knows that a second torrent took the file as its saved copy.
#[test]
fn replace_leaves_a_file_another_download_needs() {
    let theirs = vec![9u8; 16_384];
    let (engine, base, id, dir) = add_over_existing("own-mismatch-shared", &[("b.bin", theirs.clone())]);
    let mut bytes = three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]));
    let at = bytes.windows(6).position(|w| w == b"4:Show").unwrap();
    drop(bytes.splice(at..at + 6, *b"5:Other"));
    let file = base.join("second.torrent");
    std::fs::write(&file, bytes).unwrap();
    let opts = serde_json::json!({ "output_folder": base.join("other"), "sort": false, "paused": true }).to_string();
    let second = engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
    let saved = SavedElsewhere::from([(second, vec![dir.join("b.bin")])]);
    let err = engine.resolve_unshared_files(&id, "replace_mismatch", "[]", "", &saved).unwrap_err();
    assert_eq!(err.code, ErrorCode::Permission);
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), theirs);
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_MISMATCH), "it still waits for an answer");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// ---- another app's files, taken over through the folder the user allowed ------------------------------------------

/// Stands in for Kotlin's provider side: opens read-only and deletes by path, as the provider's own process can.
struct PathIo;
impl ProviderIo for PathIo {
    fn open(&mut self, path: &str) -> Option<std::fs::File> {
        std::fs::File::open(path).ok()
    }
    fn delete(&mut self, path: &str) -> bool {
        std::fs::remove_file(path).is_ok()
    }
}

/// Adds the three-file torrent over files this process can read but not write (another app's, as Android sees it).
fn add_over_foreign(name: &str, theirs: &[(&str, Vec<u8>)]) -> (Arc<MaglevEngine>, std::path::PathBuf, String, std::path::PathBuf) {
    use std::os::unix::fs::PermissionsExt;
    let (engine, base) = debrid_test_engine(name);
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    let dl = base.join("dl");
    let dir = dl.join("Show");
    std::fs::create_dir_all(&dir).unwrap();
    for (f, bytes) in theirs {
        std::fs::write(dir.join(f), bytes).unwrap();
        std::fs::set_permissions(dir.join(f), std::fs::Permissions::from_mode(0o444)).unwrap();
    }
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, three_file_torrent(&pieces)).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    while engine.meta.lock().get(&added.id).and_then(|m| m.health.clone()).as_deref() != Some(HEALTH_FILES_FOREIGN) {
        assert!(Instant::now() < deadline, "never held");
        std::thread::sleep(Duration::from_millis(50));
    }
    (engine, base, added.id, dir)
}

// Continue: a matching file of another app's becomes Maglev's with the same bytes; one that matches nothing stays
// exactly as it was and is asked about once the torrent is added; no copy or journal is left behind.
#[test]
fn continue_takes_over_matching_files_and_leaves_the_rest_for_the_question() {
    let theirs = vec![9u8; 16_384];
    let (engine, base, id, dir) = add_over_foreign("take-over", &[("a.bin", vec![1u8; 16_384]), ("b.bin", theirs.clone())]);
    // Before anything is read the sheet's counts are there and the page can list the files.
    let detail = engine.detail(&id).unwrap();
    assert_eq!(detail.files.len(), 3);
    assert_eq!(detail.snapshot.existing.as_ref().map(|e| (e.files, e.foreign)), Some((2, 2)));
    let end = engine.take_over(&id, &mut PathIo).unwrap();
    assert_eq!(end, TakeoverEnd::Done { taken: 1, different: 1 });
    assert!(can_open_for_write(&dir.join("a.bin")), "now Maglev's own");
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![1u8; 16_384]);
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), theirs, "byte for byte as it was");
    assert!(!crate::takeover::temp_path(&dir.join("a.bin"), &crate::takeover::run_tag(&id)).exists());
    assert!(!crate::takeover::journal_path(&engine.session_dir, &id).exists());
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    wait_added(&engine, hash).expect("added after the take-over");
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let m = engine.meta.lock().get(&id).cloned().unwrap();
        if m.gate.is_empty() && m.health.as_deref() == Some(HEALTH_FILES_MISMATCH) {
            assert_eq!(m.mismatch, vec![1], "the file that matched nothing is the question");
            break;
        }
        assert!(Instant::now() < deadline, "the check never ended");
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
    let h = engine.find(hash).unwrap();
    assert!(!h.only_files().unwrap().contains(&1), "kept out of the torrent: never opened");
    assert!(!is_running(rq_state(&h.stats())), "nothing is written before the answer");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Every file of another app's differs from the torrent's: nothing is Maglev's to check, so the question is asked at
// once and the torrent never shows as finished with nothing selected. The files stay as they were.
#[test]
fn continue_with_no_matching_file_asks_and_never_finishes_with_nothing_selected() {
    let a = vec![8u8; 16_384];
    let b = vec![9u8; 16_384];
    let (engine, base, id, dir) = add_over_foreign("take-over-none", &[("a.bin", a.clone()), ("b.bin", b.clone())]);
    let end = engine.take_over(&id, &mut PathIo).unwrap();
    assert_eq!(end, TakeoverEnd::Done { taken: 0, different: 2 });
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    wait_added(&engine, hash).expect("added after the take-over");
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_MISMATCH), "the question is kept");
    assert_eq!(m.mismatch, vec![0, 1]);
    let h = engine.find(hash).unwrap();
    assert!(!is_running(rq_state(&h.stats())), "not started, not finished");
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), a, "byte for byte as it was");
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), b, "byte for byte as it was");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Another app makes a file again at a name right after Maglev deleted its original there, and a later file can't be
// deleted, so the run stops. Maglev's copy (the only one of the deleted file) is put beside the new file, and Continue
// again never writes over it.
#[test]
fn a_file_made_again_at_its_name_never_costs_the_only_copy() {
    use std::os::unix::fs::PermissionsExt;
    struct ComesBack;
    impl ProviderIo for ComesBack {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            std::fs::File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            if path.ends_with("a.bin") {
                std::fs::remove_file(path).unwrap();
                std::fs::write(path, vec![5u8; 16_384]).unwrap();
                std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o444)).unwrap();
                return true;
            }
            false
        }
    }
    let theirs_a = vec![1u8; 16_384];
    let (engine, base, id, dir) =
        add_over_foreign("take-over-back", &[("a.bin", theirs_a.clone()), ("b.bin", vec![2u8; 16_384])]);
    let end = engine.take_over(&id, &mut ComesBack).unwrap();
    assert_eq!(end, TakeoverEnd::Failed(crate::takeover::TakeoverFailed::new("access", 0)));
    // Continue again, with the provider working as it should.
    let _ = engine.take_over(&id, &mut PathIo);
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![5u8; 16_384], "the new file is left as it is");
    assert_eq!(std::fs::read(dir.join("a (1).bin")).unwrap(), theirs_a, "Maglev's copy kept beside it");
    assert_eq!(engine.meta.lock().get(&id).unwrap().kept_aside, vec!["a (1).bin".to_string()]);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// The storage turned read-only: the provider deletes nothing, and Maglev can't delete its copy either. The copy stays in
// the record, or nobody would ever remove a file no file manager shows.
#[test]
fn a_copy_that_cannot_be_deleted_stays_in_the_record() {
    use std::os::unix::fs::PermissionsExt;
    struct ReadOnly;
    impl ProviderIo for ReadOnly {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            std::fs::File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            let dir = std::path::Path::new(path).parent().unwrap();
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o555)).unwrap();
            false
        }
    }
    let (engine, base, id, dir) = add_over_foreign("take-over-read-only", &[("a.bin", vec![1u8; 16_384])]);
    let end = engine.take_over(&id, &mut ReadOnly).unwrap();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(end, TakeoverEnd::Failed(crate::takeover::TakeoverFailed::new("access", 0)));
    let temp = crate::takeover::temp_path(&dir.join("a.bin"), &crate::takeover::run_tag(&id));
    let listed = crate::takeover::Journal::load(&crate::takeover::journal_path(&engine.session_dir, &id));
    assert!(temp.exists());
    assert_eq!(listed.files.get(&0).map(|e| e.step), Some(crate::takeover::Step::Copied));
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 1, different: 0 });
    assert!(!temp.exists());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// The provider fails to open a matching file again just before its delete: the file isn't called different, the run
// stops as "No access", and no copy is left behind.
#[test]
fn a_provider_that_fails_on_the_second_look_never_marks_the_file_different() {
    struct SecondOpenFails(u32);
    impl ProviderIo for SecondOpenFails {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            self.0 += 1;
            (self.0 < 2).then(|| std::fs::File::open(path).ok()).flatten()
        }
        fn delete(&mut self, path: &str) -> bool {
            std::fs::remove_file(path).is_ok()
        }
    }
    let (engine, base, id, dir) = add_over_foreign("take-over-look", &[("a.bin", vec![1u8; 16_384])]);
    let end = engine.take_over(&id, &mut SecondOpenFails(0)).unwrap();
    assert_eq!(end, TakeoverEnd::Failed(crate::takeover::TakeoverFailed::new("access", 0)));
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_FOREIGN), "still waits for a choice");
    assert!(m.pending.unwrap().foreign_left.is_empty(), "never called different");
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![1u8; 16_384]);
    assert!(!crate::takeover::temp_path(&dir.join("a.bin"), &crate::takeover::run_tag(&id)).exists());
    assert!(!crate::takeover::journal_path(&engine.session_dir, &id).exists());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Another run (a second torrent, or a file link) is taking over the same file: this one waits, touching nothing.
#[test]
fn one_file_is_taken_over_by_one_run_at_a_time() {
    let (engine, base, id, dir) = add_over_foreign("take-over-shared", &[("a.bin", vec![1u8; 16_384])]);
    let other = crate::takeover::claim(vec![crate::takeover::claim_key(&dir.join("a.bin"))]).unwrap();
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap_err().code, ErrorCode::InvalidState);
    assert!(!can_open_for_write(&dir.join("a.bin")), "still the other app's");
    assert!(!crate::takeover::temp_path(&dir.join("a.bin"), &crate::takeover::run_tag(&id)).exists());
    assert!(engine.meta.lock().get(&id).unwrap().takeover.is_empty(), "not shown as checking");
    drop(other);
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 1, different: 0 });
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A take-over (of another torrent, or a file link) is working on a file: a new torrent with that file is refused and
// none of its files is made; once the take-over ends, the same add goes through.
#[test]
fn an_add_waits_while_a_take_over_works_on_its_files() {
    let (engine, base) = debrid_test_engine("take-over-busy-add");
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 7; 16_384]);
    let dl = base.join("dl");
    let dir = dl.join("Show");
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, three_file_torrent(&pieces)).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let other = crate::takeover::claim(vec![crate::takeover::claim_key(&dir.join("b.bin"))]).unwrap();
    let Err(err) = engine.add_torrent(&tpath.to_string_lossy(), &opts) else { panic!("added while a take-over held a file") };
    assert_eq!(err.code, ErrorCode::InvalidState);
    assert!(!dir.join("a.bin").exists() && !dir.join("b.bin").exists(), "none of its files made");
    drop(other);
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    assert!(engine.meta.lock().get(&added.id).is_some());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A file link's Continue claims its download and its file, the way `take_over_part` does, here through a symlinked
// spelling of the folder: a torrent with that file is still refused, so the claim is on the file, not on how its path
// was written.
#[test]
fn a_file_link_take_over_keeps_a_torrent_add_off_its_file() {
    let (engine, base) = debrid_test_engine("take-over-link-add");
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 9; 16_384]);
    let dl = base.join("dl");
    let dir = dl.join("Show");
    std::fs::create_dir_all(&dir).unwrap();
    std::os::unix::fs::symlink(&dl, base.join("dl-link")).unwrap();
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, three_file_torrent(&pieces)).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let link = crate::takeover::claim(vec![
        "download:dl_test".to_string(),
        crate::takeover::claim_key(&base.join("dl-link/Show/c.bin/")),
    ])
    .unwrap();
    let Err(err) = engine.add_torrent(&tpath.to_string_lossy(), &opts) else { panic!("added while a file link held a file") };
    assert_eq!((err.code, err.message.as_str()), (ErrorCode::InvalidState, "Another transfer is using these files."));
    assert!(!dir.join("c.bin").exists(), "the file link's file untouched");
    drop(link);
    assert!(engine.add_torrent(&tpath.to_string_lossy(), &opts).is_ok());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A magnet's metadata (or a debrid hand-over) arrives while a take-over holds one of its files: the pending add waits
// with no error on its row and goes through on its own once the take-over lets go.
#[test]
fn a_pending_add_waits_for_a_take_over_then_goes_through() {
    let (engine, base) = debrid_test_engine("take-over-pending-add");
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 11; 16_384]);
    let dl = base.join("dl");
    let dir = dl.join("Show");
    let bytes = three_file_torrent(&pieces);
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, &bytes).unwrap();
    let id = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash.as_string();
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let pending = PendingAdd {
        source: tpath.to_string_lossy().into_owned(),
        name: None,
        only_files: None,
        output_folder: Some(dl.to_string_lossy().into_owned()),
        sequential: false,
        file_priorities: None,
        error: None,
        sort: Some(false),
        category: None,
        sort_folders: None,
        folder_exact: false,
        keep_missing_files: false,
        foreign_left: Vec::new(),
        total_bytes: 0,
    };
    engine.meta.lock().insert(&id, TorrentMeta { pending: Some(pending.clone()), ..Default::default() });
    let other = crate::takeover::claim(vec![crate::takeover::claim_key(&dir.join("a.bin"))]).unwrap();
    engine.spawn_pending(id.clone(), pending);
    std::thread::sleep(Duration::from_millis(1_500));
    assert!(engine.find(hash).is_none(), "added while a take-over held a file");
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert!(m.pending.as_ref().is_some_and(|p| p.error.is_none()), "waits with no error");
    drop(other);
    assert!(wait_added(&engine, hash).is_some(), "went through once the take-over let go");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// The last look at the original and its delete follow each other with nothing saved between: the journal already says
// "deleting" when the original is looked at, so Android closing Maglev in between sends start-up to look again.
#[test]
fn the_journal_says_deleting_before_the_last_look() {
    struct Watch {
        journal: std::path::PathBuf,
        opens: u32,
        seen: Option<crate::takeover::Step>,
    }
    impl ProviderIo for Watch {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            self.opens += 1;
            if self.opens == 2 {
                self.seen = crate::takeover::Journal::load(&self.journal).files.get(&0).map(|e| e.step);
            }
            std::fs::File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            std::fs::remove_file(path).is_ok()
        }
    }
    let (engine, base, id, _dir) = add_over_foreign("take-over-order", &[("a.bin", vec![1u8; 16_384])]);
    let mut io = Watch { journal: crate::takeover::journal_path(&engine.session_dir, &id), opens: 0, seen: None };
    assert_eq!(engine.take_over(&id, &mut io).unwrap(), TakeoverEnd::Done { taken: 1, different: 0 });
    assert_eq!(io.seen, Some(crate::takeover::Step::Deleting));
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Android closed Maglev after a delete and right after the real name was reserved: the next Continue finds an empty file
// there. It is not the other app's file, and the copy is the only one left.
#[test]
fn a_continue_after_a_stop_on_a_reserved_name_keeps_the_only_copy() {
    use crate::takeover::{journal_path, run_tag, temp_path, Entry, Journal, Stamp, Step};
    for step in [Step::Copied, Step::Deleting, Step::Gone] {
        let theirs = vec![1u8; 16_384];
        let (engine, base, id, dir) = add_over_foreign("take-over-reserved", &[("a.bin", theirs.clone())]);
        let real = dir.join("a.bin");
        std::fs::remove_file(&real).unwrap();
        std::fs::write(&real, b"").unwrap();
        std::fs::write(temp_path(&real, &run_tag(&id)), &theirs).unwrap();
        let mut j = Journal::default();
        let stamp = Stamp { size: theirs.len() as u64, mtime_s: 1, mtime_ns: 0 };
        j.files.insert(0, Entry { path: real.to_string_lossy().into_owned(), step, stamp });
        j.save(&journal_path(&engine.session_dir, &id)).unwrap();
        let _ = engine.take_over(&id, &mut PathIo);
        assert!(std::fs::read(&real).unwrap() == theirs, "{step:?}: the bytes are at the real name");
        let _ = engine.shutdown();
        let _ = std::fs::remove_dir_all(&base);
    }
}

// Removing a torrent whose take-over Android cut short leaves nothing behind: a copy whose original is gone is put in
// place first, one whose original is there is deleted, and the record goes.
#[test]
fn removing_a_torrent_clears_its_take_over() {
    use crate::takeover::{journal_path, run_tag, temp_path, Entry, Journal, Stamp, Step};
    let (engine, base, id, dir) = add_over_foreign("take-over-remove", &[("a.bin", vec![1u8; 16_384])]);
    let tag = run_tag(&id);
    std::fs::write(temp_path(&dir.join("a.bin"), &tag), vec![1u8; 16_384]).unwrap();
    std::fs::write(temp_path(&dir.join("b.bin"), &tag), vec![2u8; 16_384]).unwrap();
    let entry = |n: &str, step| Entry { path: dir.join(n).to_string_lossy().into_owned(), step, stamp: Stamp::default() };
    let mut j = Journal::default();
    j.files.insert(0, entry("a.bin", Step::Copied));
    j.files.insert(1, entry("b.bin", Step::Gone));
    j.save(&journal_path(&engine.session_dir, &id)).unwrap();
    // A record left after a run ended counts as waiting, so the next start runs it again.
    assert_eq!(engine.take_overs_waiting(), vec![id.clone()]);
    engine.delete(&id, false).unwrap();
    assert!(!journal_path(&engine.session_dir, &id).exists());
    assert!(!temp_path(&dir.join("a.bin"), &tag).exists());
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![1u8; 16_384]);
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), vec![2u8; 16_384], "the only copy put in place");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Android closed Maglev between a removal and the end of its cleaning up. No run comes for that torrent any more, so the
// next start is what gives the copy its name.
#[test]
fn a_start_leaves_nothing_owed_by_a_removed_torrent() {
    use crate::takeover::{journal_path, run_tag, temp_path, Entry, Journal, Stamp, Step};
    let (engine, base) = debrid_test_engine("take-over-removed");
    let (session, dl) = (engine.session_dir.clone(), base.join("dl"));
    let _ = engine.shutdown();
    drop(engine);
    let id = "ab".repeat(20);
    std::fs::create_dir_all(&dl).unwrap();
    let real = dl.join("a.bin");
    std::fs::write(temp_path(&real, &run_tag(&id)), b"the only copy").unwrap();
    let mut j = Journal::default();
    let stamp = Stamp { size: 13, mtime_s: 1, mtime_ns: 0 };
    j.files.insert(0, Entry { path: real.to_string_lossy().into_owned(), step: Step::Copied, stamp });
    j.save(&journal_path(&session, &id)).unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    assert_eq!(std::fs::read(&real).unwrap(), b"the only copy");
    assert!(!journal_path(&session, &id).exists());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A saved list that can't be read says nothing about which torrents are in it. The records of files being taken over then
// wait: clearing them up as if every torrent had been removed would delete copies that are still needed.
#[test]
fn a_start_that_cannot_read_its_list_clears_nothing_up() {
    use crate::takeover::{journal_path, run_tag, temp_path, Entry, Journal, Stamp, Step};
    let (engine, base) = debrid_test_engine("take-over-unread");
    let (session, dl) = (engine.session_dir.clone(), base.join("dl"));
    let _ = engine.shutdown();
    drop(engine);
    let id = "cd".repeat(20);
    std::fs::create_dir_all(&dl).unwrap();
    let real = dl.join("a.bin");
    let temp = temp_path(&real, &run_tag(&id));
    std::fs::write(&real, b"theirs, whole").unwrap();
    std::fs::write(&temp, b"theirs, whole").unwrap();
    let mut j = Journal::default();
    let stamp = Stamp { size: 13, mtime_s: 1, mtime_ns: 0 };
    j.files.insert(0, Entry { path: real.to_string_lossy().into_owned(), step: Step::Copied, stamp });
    j.save(&journal_path(&session, &id)).unwrap();
    std::fs::write(session.join("maglev_meta.json"), b"{ cut short").unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, session.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    assert_eq!(std::fs::read(&temp).unwrap(), b"theirs, whole");
    assert!(journal_path(&session, &id).exists());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Android closed Maglev after the copy got the real name and before the record was saved: the file is Maglev's own and
// finished, and Continue must not call it different.
#[test]
fn a_continue_after_a_stop_past_the_rename_finds_the_file_finished() {
    use crate::takeover::{journal_path, Entry, Journal, Stamp, Step};
    for step in [Step::Deleting, Step::Gone] {
        let bytes = vec![1u8; 16_384];
        let (engine, base, id, dir) = add_over_foreign("take-over-renamed", &[("a.bin", bytes.clone())]);
        let real = dir.join("a.bin");
        std::fs::remove_file(&real).unwrap();
        std::fs::write(&real, &bytes).unwrap();
        let mut j = Journal::default();
        let stamp = Stamp { size: bytes.len() as u64, mtime_s: 1, mtime_ns: 0 };
        j.files.insert(0, Entry { path: real.to_string_lossy().into_owned(), step, stamp });
        j.save(&journal_path(&engine.session_dir, &id)).unwrap();
        assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 0, different: 0 }, "{step:?}");
        assert!(!journal_path(&engine.session_dir, &id).exists(), "{step:?}");
        assert!(std::fs::read(&real).unwrap() == bytes, "{step:?}");
        let _ = engine.shutdown();
        let _ = std::fs::remove_dir_all(&base);
    }
}

// No access through the provider: nothing changes and the sheet can say why.
#[test]
fn continue_without_access_changes_nothing() {
    struct NoAccess;
    impl ProviderIo for NoAccess {
        fn open(&mut self, _: &str) -> Option<std::fs::File> {
            None
        }
        fn delete(&mut self, _: &str) -> bool {
            false
        }
    }
    let (engine, base, id, dir) = add_over_foreign("take-over-denied", &[("a.bin", vec![1u8; 16_384])]);
    let end = engine.take_over(&id, &mut NoAccess).unwrap();
    assert_eq!(end, TakeoverEnd::Failed(crate::takeover::TakeoverFailed::new("access", 0)));
    let snap = engine.detail(&id).unwrap().snapshot;
    assert_eq!(snap.health.as_deref(), Some(HEALTH_FILES_FOREIGN), "still waits for a choice");
    assert_eq!(snap.take_over_failed.map(|f| f.reason), Some("access".to_string()));
    assert!(!snap.taking_over);
    assert!(!can_open_for_write(&dir.join("a.bin")), "still the other app's");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// An error after `m.takeover` is persisted (such as journal persistence failing) clears `m.takeover`, leaves the
// torrent in its held choice state (not stuck in Checking), and lets a subsequent retry succeed.
#[test]
fn take_over_error_clears_checking_state_and_allows_retry() {
    struct BlockJournalOnOpen {
        jpath: std::path::PathBuf,
    }
    impl ProviderIo for BlockJournalOnOpen {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            // Creating a directory at the journal file path after the initial empty save makes `save(&journal)` fail
            // once `m.takeover` has been persisted.
            std::fs::create_dir_all(&self.jpath).unwrap();
            std::fs::File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            std::fs::remove_file(path).is_ok()
        }
    }
    let (engine, base, id, dir) = add_over_foreign("take-over-err-clear", &[("a.bin", vec![1u8; 16_384])]);
    let jpath = crate::takeover::journal_path(&engine.session_dir, &id);
    let mut io = BlockJournalOnOpen { jpath: jpath.clone() };
    assert!(engine.take_over(&id, &mut io).is_err(), "journal save failure returns Err");
    let snap = engine.detail(&id).unwrap().snapshot;
    assert!(!snap.taking_over, "not stuck in taking_over");
    assert_ne!(snap.state, TorrentState::Checking, "exited Checking state");
    assert_eq!(snap.health.as_deref(), Some(HEALTH_FILES_FOREIGN), "still waits for a choice");
    assert!(snap.take_over_failed.is_none(), "no TakeoverFailed modal state on internal Err");
    assert!(engine.meta.lock().get(&id).unwrap().takeover.is_empty(), "persisted takeover list cleared");
    assert!(!crate::takeover::temp_path(&dir.join("a.bin"), &crate::takeover::run_tag(&id)).exists());
    // Unblock the journal path and verify a retry completes normally.
    std::fs::remove_dir(&jpath).unwrap();
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 1, different: 0 });
    assert!(can_open_for_write(&dir.join("a.bin")));
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), vec![1u8; 16_384]);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// If journal persistence fails after a provider delete, unswapped `Copied` temp files are dropped and `m.takeover` is
// cleared, while the `Deleting`/`Gone` copy whose original was deleted stays intact for recovery on retry.
#[test]
fn take_over_error_after_delete_drops_unswapped_copies_and_keeps_gone_copy() {
    use std::os::unix::fs::PermissionsExt;
    struct FreezeJournalOnDelete {
        jdir: std::path::PathBuf,
    }
    impl ProviderIo for FreezeJournalOnDelete {
        fn open(&mut self, path: &str) -> Option<std::fs::File> {
            std::fs::File::open(path).ok()
        }
        fn delete(&mut self, path: &str) -> bool {
            let ok = std::fs::remove_file(path).is_ok();
            if ok && path.ends_with("a.bin") {
                // Make the journal directory read-only so `save(&journal)` for `Step::Gone` fails while the on-disk
                // journal retains `a.bin` at `Step::Deleting`.
                std::fs::set_permissions(&self.jdir, std::fs::Permissions::from_mode(0o555)).unwrap();
            }
            ok
        }
    }
    let a_bytes = vec![1u8; 16_384];
    let b_bytes = vec![2u8; 16_384];
    let (engine, base, id, dir) =
        add_over_foreign("take-over-err-gone", &[("a.bin", a_bytes.clone()), ("b.bin", b_bytes.clone())]);
    let jdir = crate::takeover::journal_dir(&engine.session_dir);
    let tag = crate::takeover::run_tag(&id);
    let mut io = FreezeJournalOnDelete { jdir: jdir.clone() };
    let res = engine.take_over(&id, &mut io);
    // Restore permissions right away so cleanup always succeeds even if an assertion fails.
    std::fs::set_permissions(&jdir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(res.is_err(), "journal save after delete returns Err");
    let snap = engine.detail(&id).unwrap().snapshot;
    assert!(!snap.taking_over, "not stuck in taking_over");
    assert_ne!(snap.state, TorrentState::Checking, "exited Checking state");
    assert_eq!(snap.health.as_deref(), Some(HEALTH_FILES_FOREIGN), "still waits for a choice");
    assert!(snap.take_over_failed.is_none());
    assert!(crate::takeover::temp_path(&dir.join("a.bin"), &tag).exists(), "only copy of deleted a.bin kept");
    assert!(!crate::takeover::temp_path(&dir.join("b.bin"), &tag).exists(), "unswapped copy of b.bin dropped");
    assert_eq!(engine.take_overs_waiting(), vec![id.clone()], "saved journal keeps torrent eligible for recovery");
    // Retry recovers a.bin from its preserved copy and swaps b.bin cleanly.
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 1, different: 0 });
    assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), a_bytes, "a.bin bytes preserved");
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), b_bytes, "b.bin bytes preserved");
    assert!(can_open_for_write(&dir.join("a.bin")));
    assert!(can_open_for_write(&dir.join("b.bin")));
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Removing every file of a torrent keeps it with nothing selected. Empty must stay empty across a restart
// (a missing selection would mean "every file" and the torrent would download it all again), and the torrent
// must stay stopped: not downloading, not finished, no seeding.
#[test]
fn a_torrent_with_every_file_removed_stays_empty_and_stopped_after_a_restart() {
    let files: Vec<(&str, Vec<u8>)> = vec![
        ("a.bin", vec![1u8; 16_384]),
        ("b.bin", vec![2u8; 16_384]),
        ("c.bin", vec![3u8; 16_384]),
    ];
    let (engine, base, id, dir) = add_over_existing("remove-all-restart", &files);
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let h = engine.find(hash).expect("added");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    let snapshot = engine.detail(&id).unwrap().snapshot;
    engine.remove_files(&id, r#"[{"index":0,"path":"a.bin"},{"index":1,"path":"b.bin"},{"index":2,"path":"c.bin"}]"#,
        snapshot.transfer_instance.as_deref().unwrap(), &SavedElsewhere::new()).unwrap();
    assert_eq!(h.only_files(), Some(vec![]));
    assert!(!dir.join("a.bin").exists() && !dir.join("b.bin").exists() && !dir.join("c.bin").exists());
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    let stats = h.stats();
    assert!(!is_running(rq_state(&stats)), "nothing selected, nothing to run");
    assert!(!real_finished(&h, &stats), "nothing selected is not a finished download");
    let _ = engine.shutdown();
    drop(h);
    drop(engine);

    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let sess = base.join("session");
    let dl = base.join("dl");
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    let h = wait_added(&engine, hash).expect("restored after the restart");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(h.only_files(), Some(vec![]), "an empty selection must not come back as every file");
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    let stats = h.stats();
    assert_eq!(stats.total_bytes, 0, "no piece is selected");
    assert!(!is_running(rq_state(&stats)), "the torrent must not start downloading");
    assert!(!real_finished(&h, &stats));
    assert!(!dir.join("a.bin").exists(), "nothing was downloaded again");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn ticking_a_file_back_on_in_a_finished_torrent_asks_the_trackers_again() {
    assert!(trackers::reopened(true, false), "finished, now has a file to fetch");
    assert!(!trackers::reopened(true, true), "a file turned off: still finished");
    assert!(!trackers::reopened(false, false), "it was still downloading: trackers already know");
    assert!(!trackers::reopened(false, true));
}

// ---- files deleted while Maglev is open ----------------------------------------------------------------------------

/// The three-file torrent, finished from files already in its folder, then `b.bin` deleted and the scan run: held as
/// `files_missing` with one file counted.
fn finished_then_b_deleted(name: &str) -> (Arc<MaglevEngine>, std::path::PathBuf, String, std::path::PathBuf, Id20) {
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    let files: Vec<(&str, Vec<u8>)> = ["a.bin", "b.bin", "c.bin"].into_iter().zip(pieces).collect();
    let (engine, base, id, dir) = add_over_existing(name, &files);
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let hash = MaglevEngine::parse_id(&id).unwrap().1;
    // The tick records the verified bytes the scan needs to tell a delete from a torrent that never started.
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        let h = engine.find(hash).unwrap();
        let had = engine.meta.lock().get(&id).is_some_and(|m| m.max_progress_bytes > 0);
        if had && real_finished(&h, &h.stats()) {
            break;
        }
        assert!(Instant::now() < deadline, "never finished from the files on disk");
        std::thread::sleep(Duration::from_millis(100));
    }
    std::fs::remove_file(dir.join("b.bin")).unwrap();
    engine.run(OP_TIMEOUT, engine.scan_file_health()).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_MISSING));
        assert_eq!(missing_of(m), 1, "the card says 1 file missing");
        assert!(m.lost_files.is_empty(), "lost_files stays for files found gone at engine start");
    }
    (engine, base, id, dir, hash)
}

/// Ticks and scans until the planner has started the torrent to download again; it must never be held again.
fn downloads_again(engine: &Arc<MaglevEngine>, id: &str, hash: Id20) {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        engine.run(OP_TIMEOUT, engine.scan_file_health()).unwrap();
        let h = engine.find(hash).unwrap();
        let m = engine.meta.lock().get(id).cloned().unwrap();
        assert_eq!(m.health, None, "held again after the answer");
        let stats = h.stats();
        if is_running(rq_state(&stats)) && !real_finished(&h, &stats) {
            assert_eq!(m.paused_by, None);
            return;
        }
        assert!(Instant::now() < deadline, "never started to download the missing file");
        std::thread::sleep(Duration::from_millis(100));
    }
}

// Recheck on a torrent whose file was deleted while Maglev was open: the tag and the count go as the torrent is added
// back, so neither a long check nor a later scan holds it again, and the deleted file downloads.
#[test]
fn a_recheck_after_a_delete_downloads_the_file_and_is_not_held_again() {
    let (engine, base, id, dir, hash) = finished_then_b_deleted("missing-recheck");
    engine.recheck(&id, true).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert!(m.missing.is_empty());
        assert_eq!(missing_of(m), 0);
    }
    assert!(dir.join("b.bin").exists(), "the add made the deleted file again for its pieces");
    downloads_again(&engine, &id, hash);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Maglev's own check after reading a folder into staging is not the user's answer: it never waives the seed limit.
// The check itself leaves the seed-limit stop in place. A pass after it lets the stop go only because the torrent has
// something to download again (a seed-limit stop is only ever a finished torrent, `release_seed_stops`), and with no
// waiver the limit stops it again once it is finished.
#[test]
fn maglevs_own_recheck_waives_no_seed_limit() {
    let (engine, base, id, _dir, _hash) = finished_then_b_deleted("missing-own-recheck");
    engine.meta.lock().update(&id, |m| m.paused_by = Some(PAUSED_BY_SEED_LIMIT.to_string()));
    engine.recheck(&id, false).unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        let m = engine.meta.lock().get(&id).cloned().unwrap();
        assert!(!m.limits_waived && !m.waiver_until_finished, "Maglev's own check waives nothing");
        if m.paused_by.is_none() {
            break;
        }
        assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT), "only the seed-limit stop holds it");
        assert!(Instant::now() < deadline, "a seed-limit stop with a file to download was never let go");
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// The user had paused the torrent before its file was deleted. Recheck clears the tag and the count but keeps that
// pause: the planner leaves the torrent paused until the user resumes it.
#[test]
fn a_recheck_keeps_the_users_pause() {
    let (engine, base, id, _dir, _hash) = finished_then_b_deleted("missing-user-pause");
    engine.meta.lock().update(&id, |m| m.paused_by = Some(PAUSED_BY_USER.to_string()));
    engine.recheck(&id, true).unwrap();
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER));
        assert!(!m.queued);
        assert_eq!(missing_of(m), 0);
    }
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A seed limit had stopped the torrent before its file was deleted. Use same folder lifts that stop the way Resume
// does, so the missing file really downloads instead of waiting under the seed-limit pause.
#[test]
fn use_same_folder_under_a_seed_limit_stop_downloads_the_missing_file() {
    let (engine, base, id, _dir, hash) = finished_then_b_deleted("missing-seed-limit");
    engine.meta.lock().update(&id, |m| m.paused_by = Some(PAUSED_BY_SEED_LIMIT.to_string()));
    engine.resolve_files(&id, "again", "[1]", "").unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert_eq!(m.paused_by, None);
        assert!(m.limits_waived, "the seed limit is waived like Resume waives it");
        assert!(m.waiver_until_finished, "only until the torrent is finished again");
        assert_eq!(missing_of(m), 0);
    }
    downloads_again(&engine, &id, hash);
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn a_resume_without_room_holds_the_torrent_as_storage_full() {
    let mut m = TorrentMeta::default();
    m.paused_by = Some(PAUSED_BY_USER.to_string());
    m.queued = true;
    let gen = m.user_gen;
    m.last_error = Some(crate::types::ErrorInfo { code: ErrorCode::Internal, message: "x".into() });
    control::hold_for_room(&mut m);
    // Shown as Storage full, never as an error: an error would show first, keep Resume all off the row and keep the
    // planner off it once the room is back.
    assert!(m.last_error.is_none());
    // A health tag: the planner keeps the torrent stopped until Kotlin's poll finds the room and clears it.
    assert_eq!(m.health.as_deref(), Some(HEALTH_STORAGE_FULL));
    assert!(crate::scheduler::is_health_tag(HEALTH_STORAGE_FULL));
    // Shown as Storage full, not as paused by the user, and no longer queued to start.
    assert_eq!(m.paused_by.as_deref(), Some(HEALTH_STORAGE_FULL));
    assert!(!m.queued);
    // A tick planned before the tap doesn't apply its old plan.
    assert_ne!(m.user_gen, gen);
}

// The free-space poll clearing a Storage full hold starts the torrent again: an error the hold sat on must not keep the
// planner off it (the planner never starts a torrent with an error).
#[test]
fn clearing_a_storage_full_hold_drops_the_error_it_sat_on() {
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    let files: Vec<(&str, Vec<u8>)> = ["a.bin", "b.bin", "c.bin"].into_iter().zip(pieces).collect();
    let (engine, base, id, _dir) = add_over_existing("full-clear-error", &files);
    engine.meta.lock().update(&id, |m| {
        m.health = Some(HEALTH_STORAGE_FULL.to_string());
        m.paused_by = Some(HEALTH_STORAGE_FULL.to_string());
        m.last_error = Some(crate::types::ErrorInfo { code: ErrorCode::Internal, message: "x".into() });
    });
    let room = engine.set_health(&id, "").unwrap();
    assert!(!room.held);
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None);
        assert!(m.last_error.is_none());
    }
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// ---- Stop when done --------------------------------------------------------------------------------------------

/// The three-file torrent with every file already on disk and matching, so it is finished once checked.
pub(super) fn finished_torrent(name: &str) -> (Arc<MaglevEngine>, std::path::PathBuf, String, Handle20) {
    let files: Vec<(&str, Vec<u8>)> = vec![
        ("a.bin", vec![1u8; 16_384]),
        ("b.bin", vec![2u8; 16_384]),
        ("c.bin", vec![3u8; 16_384]),
    ];
    let (engine, base, id, _) = add_over_existing(name, &files);
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let h = engine.find(hash).expect("added");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    // Kotlin lifts the start-up hold once its rules are known; the planner does nothing before that.
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    (engine, base, id, h)
}

fn stop_when_done_config(on: bool) -> String {
    format!(r#"{{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false,"stop_when_done":{on}}}"#)
}

// With the switch on, a finished torrent stops as the seed-limit stop, librqbit is told to refuse upload, and Resume
// leaves it stopped without waiving anything. The effective config reports the switch.
#[test]
fn stop_when_done_stops_a_finished_torrent_and_resume_keeps_it_stopped() {
    let (engine, base, id, h) = finished_torrent("stop-when-done-resume");
    engine.apply_config(&stop_when_done_config(true)).unwrap();
    assert!(engine.effective_config().config.stop_when_done);
    for _ in 0..3 {
        let _ = engine.run(OP_TIMEOUT, engine.tick());
    }
    assert!(h.maglev_no_seed(), "librqbit refuses upload for it");
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT));
    assert!(!is_running(rq_state(&h.stats())));

    let gen_before = engine.meta.lock().get(&id).unwrap().user_gen;
    engine.resume(&id).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT), "Resume keeps the finished stop");
        assert!(!m.queued);
        assert!(!m.limits_waived, "nothing is waived");
        assert_ne!(m.user_gen, gen_before, "a pass planned before the tap is dropped");
    }
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    assert!(!is_running(rq_state(&h.stats())), "it never starts seeding");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A torrent's own choice is saved with its metadata and outlives a restart; an unknown torrent is NOT_FOUND.
#[test]
fn a_torrents_own_stop_when_done_is_saved_and_unknown_ids_are_not_found() {
    let (engine, base, id, h) = finished_torrent("stop-when-done-own");
    let gen_before = engine.meta.lock().get(&id).unwrap().user_gen;
    engine.set_torrent_stop_when_done(&id, "true").unwrap();
    assert_ne!(engine.meta.lock().get(&id).unwrap().user_gen, gen_before);
    assert!(h.maglev_no_seed(), "Settings say off, the torrent's own choice wins");
    assert_eq!(
        engine.set_torrent_stop_when_done(&"0".repeat(40), "true").unwrap_err().code,
        ErrorCode::NotFound
    );
    assert!(engine.set_torrent_stop_when_done(&id, "maybe").is_err());
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let _ = engine.shutdown();
    drop(h);
    drop(engine);

    let sess = base.join("session");
    let dl = base.join("dl");
    let engine = MaglevEngine::new(&stop_when_done_config(false), sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    let h = wait_added(&engine, hash).expect("restored after the restart");
    assert_eq!(engine.meta.lock().get(&id).unwrap().stop_when_done, Some(true));
    assert!(h.maglev_no_seed(), "set again when the engine starts, before any pass");
    engine.set_torrent_stop_when_done(&id, "null").unwrap();
    assert_eq!(engine.meta.lock().get(&id).unwrap().stop_when_done, None);
    assert!(!h.maglev_no_seed());
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// An engine step that starts librqbit's torrent for a moment stops a seed-limit stop again.
#[test]
fn repause_if_held_stops_a_seed_limit_stop_again() {
    let (engine, base, id, h) = finished_torrent("stop-when-done-repause");
    engine.meta.lock().update(&id, |m| {
        m.paused_by = Some(PAUSED_BY_SEED_LIMIT.to_string());
        m.queued = false;
    });
    engine.run(OP_TIMEOUT, engine.ensure_paused(&h)).unwrap();
    engine.run(OP_TIMEOUT, engine.session.unpause(&h)).unwrap().unwrap();
    assert!(is_running(rq_state(&h.stats())));
    engine.run(OP_TIMEOUT, engine.repause_if_held(&id, &h)).unwrap();
    assert!(!is_running(rq_state(&h.stats())), "held torrents never stay running");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// Two of the three files on disk with only those two ticked: finished, then stopped by the switch. The third file
/// was never downloaded, so ticking it gives the torrent something to download.
fn stopped_with_an_untouched_file(name: &str) -> (Arc<MaglevEngine>, std::path::PathBuf, String, Handle20) {
    let files: Vec<(&str, Vec<u8>)> = vec![("a.bin", vec![1u8; 16_384]), ("b.bin", vec![2u8; 16_384])];
    let (engine, base, id, _) = add_over_existing(name, &files);
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let h = engine.find(hash).expect("added");
    engine.run(Duration::from_secs(20), h.wait_until_initialized()).unwrap().unwrap();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    engine.set_included_files(&id, "[0,1]").unwrap();
    engine.apply_config(&stop_when_done_config(true)).unwrap();
    for _ in 0..3 {
        let _ = engine.run(OP_TIMEOUT, engine.tick());
    }
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT));
    (engine, base, id, h)
}

// Ticking that file releases the stop in the pass right after: it is not done any more, so it is queued (and stops
// again once finished). Nothing is waived.
#[test]
fn a_ticked_file_releases_a_seed_limit_stop() {
    let (engine, base, id, _h) = stopped_with_an_untouched_file("stop-when-done-unskip");
    engine.set_included_files(&id, "[0,1,2]").unwrap();
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_ne!(m.paused_by.as_deref(), Some(PAUSED_BY_SEED_LIMIT), "an unfinished torrent is never the finished stop");
        assert_eq!(m.health, None);
        assert!(!m.limits_waived);
    }
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn torrents_the_tick_leaves_out_take_no_writer_slot() {
    use super::control::writer_line_key;
    let meta = |added_at: i64| TorrentMeta { added_at, ..Default::default() };
    // max_active_downloads = 3. The oldest torrent has no file ticked (the tick parks it), the next is moving, the
    // next waits for the check of files already on disk; then three run.
    let parked = meta(1);
    let moving = meta(2);
    let gated = TorrentMeta { gate: vec![0], ..meta(3) };
    let (r1, r2, r3) = (meta(4), meta(5), meta(6));
    let rows = [
        ("parked", Some(&parked), false),
        ("moving", Some(&moving), false),
        ("gated", Some(&gated), true),
        ("r1", Some(&r1), true),
        ("r2", Some(&r2), true),
        ("r3", Some(&r3), true),
    ];
    let mut line: Vec<(i64, &str)> =
        rows.iter().filter_map(|(id, m, planned)| writer_line_key(*m, *planned).map(|k| (k, *id))).collect();
    line.sort();
    let slots = crate::scheduler::download_slots(line, 3, |(_, id)| Some(*id));
    assert_eq!(slots, vec!["r1", "r2", "r3"], "every runner is counted");
    // Not in the meta yet: the newest in line. Paused by you or by a rule, or held by a health tag: out.
    assert_eq!(writer_line_key(None, true), Some(i64::MAX));
    let user = TorrentMeta { paused_by: Some(PAUSED_BY_USER.into()), ..meta(1) };
    let wifi = TorrentMeta { paused_by: Some("wifi_only".into()), ..meta(1) };
    let guard = TorrentMeta { paused_by: Some(crate::scheduler::TAG_STORAGE_FULL.into()), ..meta(1) };
    let held = TorrentMeta { health: Some(HEALTH_STORAGE_FULL.into()), ..guard.clone() };
    assert_eq!(writer_line_key(Some(&user), true), None);
    assert_eq!(writer_line_key(Some(&wifi), true), None);
    assert_eq!(writer_line_key(Some(&guard), true), Some(1), "the guard lets it go at the room a resume checks");
    assert_eq!(writer_line_key(Some(&held), true), None);
    // The startup hold's lift puts it back with no check, so a link download's rule lift checked first counts it.
    let boot = TorrentMeta { paused_by: Some(STARTUP_HOLD.into()), ..meta(1) };
    assert_eq!(writer_line_key(Some(&boot), true), Some(1));
}

#[test]
fn a_rule_lift_is_checked_but_the_startup_hold_is_not() {
    use super::tick::lifts_rule;
    let by = |t: Option<&str>| TorrentMeta { paused_by: t.map(str::to_string), ..Default::default() };
    for t in ["wifi_only", "vpn_required", "schedule", "battery"] {
        assert!(lifts_rule(&by(Some(t))), "{t}");
    }
    for t in [None, Some(PAUSED_BY_USER), Some(crate::scheduler::TAG_STORAGE_FULL), Some(STARTUP_HOLD)] {
        assert!(!lifts_rule(&by(t)), "{t:?}");
    }
    let tagged = TorrentMeta { health: Some(HEALTH_FILES_MISSING.into()), ..by(Some("wifi_only")) };
    assert!(!lifts_rule(&tagged), "a health tag holds it, not the rule");
}

// The same with a downloaded file gone since the stop (a staged copy freed once it was in the user's folder): the
// torrent goes to Needs your choice instead of being queued to download everything again.
#[test]
fn a_ticked_file_with_files_gone_needs_a_choice() {
    let (engine, base, id, h) = stopped_with_an_untouched_file("stop-when-done-unskip-gone");
    std::fs::remove_file(h.output_folder().join("a.bin")).unwrap();
    engine.set_included_files(&id, "[0,1,2]").unwrap();
    let _ = engine.run(OP_TIMEOUT, engine.tick());
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health.as_deref(), Some(HEALTH_FILES_MISSING));
        assert!(!m.queued);
    }
    assert!(!is_running(rq_state(&h.stats())));
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// One file of one piece (16 KiB), named `one.bin`.
fn single_file_torrent(piece: &[u8]) -> Vec<u8> {
    let mut t = b"d4:infod6:lengthi16384e4:name7:one.bin12:piece lengthi16384e6:pieces20:".to_vec();
    t.extend_from_slice(&sha1_of(piece));
    t.extend_from_slice(b"ee");
    t
}

#[test]
fn new_folder_after_single_file_takeover_mismatch_restores_the_file() {
    use std::os::unix::fs::PermissionsExt;
    let (engine, base) = debrid_test_engine("mismatch-folder-single");
    let right = vec![1u8; 16_384];
    let theirs = vec![9u8; 16_384];
    let dl = base.join("dl");
    std::fs::create_dir_all(&dl).unwrap();
    std::fs::write(dl.join("one.bin"), &theirs).unwrap();
    std::fs::set_permissions(dl.join("one.bin"), std::fs::Permissions::from_mode(0o444)).unwrap();
    let tpath = base.join("one.torrent");
    std::fs::write(&tpath, single_file_torrent(&right)).unwrap();
    let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    while engine.meta.lock().get(&added.id).and_then(|m| m.health.clone()).as_deref() != Some(HEALTH_FILES_FOREIGN) {
        assert!(Instant::now() < deadline, "never held");
        std::thread::sleep(Duration::from_millis(50));
    }
    let id = added.id;
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 0, different: 1 });
    let added = wait_added(&engine, hash).expect("added after take-over");
    // A new folder is refused while the files are still being checked, so wait for the check to end.
    let deadline = Instant::now() + Duration::from_secs(20);
    while matches!(rq_state(&added.stats()), crate::scheduler::RqState::Initializing { .. }) {
        assert!(Instant::now() < deadline, "never checked");
        std::thread::sleep(Duration::from_millis(50));
    }
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    engine.meta.lock().update(&id, |m| {
        m.paused_by = Some(HEALTH_FILES_MISMATCH.to_string());
        m.kept_aside = vec!["one (1).bin".into()];
    });
    assert_eq!(engine.find(hash).unwrap().only_files(), Some(vec![]));

    // Same folder is refused without touching the old file or clearing the tag.
    assert_eq!(
        engine.resolve_files(&id, "folder", "[]", dl.to_str().unwrap()).unwrap_err().code,
        ErrorCode::Permission,
    );
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_MISMATCH));
    assert_eq!(std::fs::read(dl.join("one.bin")).unwrap(), theirs);

    // A target folder with a foreign or longer file for the restored index fails cleanly before deleting the handle.
    let foreign_dir = base.join("foreign");
    std::fs::create_dir_all(&foreign_dir).unwrap();
    std::fs::write(foreign_dir.join("one.bin"), &theirs).unwrap();
    std::fs::set_permissions(foreign_dir.join("one.bin"), std::fs::Permissions::from_mode(0o444)).unwrap();
    assert_eq!(
        engine.resolve_files(&id, "folder", "[]", foreign_dir.to_str().unwrap()).unwrap_err().code,
        ErrorCode::Permission,
    );
    let longer_dir = base.join("longer");
    std::fs::create_dir_all(&longer_dir).unwrap();
    std::fs::write(longer_dir.join("one.bin"), vec![7u8; 20_000]).unwrap();
    assert_eq!(
        engine.resolve_files(&id, "folder", "[]", longer_dir.to_str().unwrap()).unwrap_err().code,
        ErrorCode::Permission,
    );
    assert_eq!(engine.find(hash).unwrap().output_folder(), dl.as_path());
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_FILES_MISMATCH));

    // A clean new folder restores index 0 and clears mismatch metadata and pause state.
    let fresh = base.join("fresh");
    std::fs::create_dir_all(&fresh).unwrap();
    engine.resolve_files(&id, "folder", "[]", fresh.to_str().unwrap()).unwrap();
    let h = engine.find(hash).expect("re-added at fresh folder");
    assert_eq!(h.output_folder(), fresh.as_path());
    assert_eq!(h.only_files(), Some(vec![0]), "mismatched file is restored");
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert_eq!(m.health, None);
    assert!(m.mismatch.is_empty());
    assert!(m.kept_aside.is_empty());
    assert_eq!(m.ready, None);
    assert_eq!(m.paused_by, None);
    assert_eq!(std::fs::read(dl.join("one.bin")).unwrap(), theirs, "old foreign file untouched");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn new_folder_after_multi_file_takeover_mismatch_preserves_skipped_files_and_user_pause() {
    use std::os::unix::fs::PermissionsExt;
    let (engine, base) = debrid_test_engine("mismatch-folder-multi");
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    let theirs = vec![9u8; 16_384];
    let dl = base.join("dl");
    let dir = dl.join("Show");
    std::fs::create_dir_all(&dir).unwrap();
    for (f, bytes) in [("a.bin", vec![1u8; 16_384]), ("b.bin", theirs.clone())] {
        std::fs::write(dir.join(f), bytes).unwrap();
        std::fs::set_permissions(dir.join(f), std::fs::Permissions::from_mode(0o444)).unwrap();
    }
    let tpath = base.join("s.torrent");
    std::fs::write(&tpath, three_file_torrent(&pieces)).unwrap();
    // User skipped c.bin (index 2) at add time.
    let opts = serde_json::json!({
        "output_folder": dl.to_string_lossy(),
        "sort": false,
        "only_files": [0, 1],
    })
    .to_string();
    let added = engine.add_torrent(&tpath.to_string_lossy(), &opts).unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    while engine.meta.lock().get(&added.id).and_then(|m| m.health.clone()).as_deref() != Some(HEALTH_FILES_FOREIGN) {
        assert!(Instant::now() < deadline, "never held");
        std::thread::sleep(Duration::from_millis(50));
    }
    let id = added.id;
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    assert_eq!(engine.take_over(&id, &mut PathIo).unwrap(), TakeoverEnd::Done { taken: 1, different: 1 });
    wait_added(&engine, hash).expect("added after take-over");
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let m = engine.meta.lock().get(&id).cloned().unwrap();
        if m.gate.is_empty() && m.health.as_deref() == Some(HEALTH_FILES_MISMATCH) {
            break;
        }
        assert!(Instant::now() < deadline, "gate never judged");
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
    assert_eq!(engine.find(hash).unwrap().only_files(), Some(vec![0]));
    engine.meta.lock().update(&id, |m| {
        m.paused_by = Some(PAUSED_BY_USER.to_string());
        m.kept_aside = vec!["a (1).bin".into()];
    });

    // Picking either the parent or the torrent folder itself is rejected while files_mismatch is active.
    assert_eq!(
        engine.resolve_files(&id, "folder", "[]", dl.to_str().unwrap()).unwrap_err().code,
        ErrorCode::Permission,
    );
    assert_eq!(
        engine.resolve_files(&id, "folder", "[]", dir.to_str().unwrap()).unwrap_err().code,
        ErrorCode::Permission,
    );

    let fresh = base.join("fresh");
    std::fs::create_dir_all(&fresh).unwrap();
    engine.resolve_files(&id, "folder", "[]", fresh.to_str().unwrap()).unwrap();
    let h = engine.find(hash).expect("re-added at fresh folder");
    assert_eq!(h.output_folder(), fresh.join("Show").as_path());
    assert_eq!(h.only_files(), Some(vec![0, 1]), "mismatched b.bin restored and user-skipped c.bin stays excluded");
    let m = engine.meta.lock().get(&id).cloned().unwrap();
    assert_eq!(m.health, None);
    assert!(m.mismatch.is_empty());
    assert!(m.kept_aside.is_empty());
    assert_eq!(m.ready, None);
    assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER), "user pause stays");
    assert_eq!(std::fs::read(dir.join("b.bin")).unwrap(), theirs, "old foreign file untouched");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// A governance or file health pass blocks its thread on folder reads, stats and flushes. It runs on the blocking pool,
// so even a runtime with a single worker keeps serving other tasks (transfers, the stream server) meanwhile, and the
// pass can still use timers and spawn on the runtime.
#[test]
fn a_blocking_pass_leaves_the_runtime_workers_free() {
    use std::sync::atomic::AtomicU64;
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
    let beats = Arc::new(AtomicU64::new(0));
    let b = beats.clone();
    let beater = rt.spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(5)).await;
            b.fetch_add(1, Ordering::SeqCst);
        }
    });
    let seen = beats.clone();
    let (during, spawned) = rt.block_on(async {
        super::tick::off_workers(&Handle::current(), move || async move {
            let before = seen.load(Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(300));
            let during = seen.load(Ordering::SeqCst) - before;
            tokio::time::sleep(Duration::from_millis(1)).await;
            (during, tokio::spawn(async { 7 }).await.unwrap())
        })
        .await
        .unwrap()
    });
    beater.abort();
    assert_eq!(spawned, 7);
    assert!(during >= 10, "the worker stood still while the pass blocked: {during} beats");
}

// The loop itself must hand both passes to `off_workers`: a plain spawn would put their file IO back on a worker. The
// loop runs every second for the engine's whole life, so this reads its source rather than waiting on one.
#[test]
fn the_tick_loop_runs_both_passes_through_off_workers() {
    let src = include_str!("tick.rs");
    let start = src.find("fn start_tick_loop").expect("start_tick_loop");
    let body = &src[start..start + src[start..].find("\n    }\n").expect("its end")];
    let flat: String = body.split_whitespace().collect::<Vec<_>>().join(" ");
    assert!(flat.contains("off_workers(&handle, move || async move { e.tick().await })"), "the governance pass: {flat}");
    assert!(flat.contains("off_workers(&handle, move || async move { e.settle_move_ons(); e.scan_file_health().await; })"), "the file health scan: {flat}");
    assert!(!flat.contains("tokio::spawn"), "a pass spawned on the workers: {flat}");
}

#[test]
fn torrent_snapshots_expose_boost_mobile_bytes_separately_from_regular_mobile() {
    let (engine, base) = debrid_test_engine("boost-snap");
    let id = "1111111111111111111111111111111111111111";
    let mut m = TorrentMeta {
        added_at: now_secs(),
        timing: Timing::new(),
        ..Default::default()
    };
    // Simulate torrent tick accounting: 20_000 verified bytes, 6_000 from Boost mobile peers on Wi-Fi, plus 2_000 on cellular.
    let mut seen = (0u64, 0u64);
    let boosted = crate::timing::mobile_share(&mut seen, 6_000, 20_000);
    m.timing.add_down(20_000 - boosted, false);
    m.timing.add_boost_down(boosted);
    m.timing.add_down(2_000, true);
    assert_eq!(m.timing.session_bytes, 22_000);
    assert_eq!(m.timing.bytes_wifi, 14_000);
    assert_eq!(m.timing.bytes_mobile, 8_000);
    assert_eq!(m.timing.boost_mobile_bytes, 6_000);

    let pending = PendingAdd {
        source: String::new(),
        name: Some("boosted.bin".into()),
        only_files: None,
        output_folder: None,
        sequential: false,
        file_priorities: None,
        error: None,
        sort: None,
        category: None,
        sort_folders: None,
        folder_exact: false,
        keep_missing_files: false,
        total_bytes: 22_000,
        foreign_left: vec![],
    };
    let psnap = engine.pending_snapshot(id, &m, &pending);
    assert_eq!(psnap.boost_mobile_bytes, 6_000);
    assert_eq!(psnap.bytes_mobile, 8_000);
    let json = serde_json::to_value(&psnap).unwrap();
    assert_eq!(json["boost_mobile_bytes"].as_u64(), Some(6_000));
    assert_eq!(json["bytes_mobile"].as_u64(), Some(8_000));

    let moving = MoveEntry {
        private_discovery: true,
        name: "boosted.bin".into(),
        folder: base.to_string_lossy().into_owned(),
        progress_bytes: 22_000,
        total_bytes: 22_000,
        finished: true,
        progress: Arc::new(MoveProgress::new(22_000)),
    };
    let msnap = engine.moving_snapshot(id, &m, &moving);
    assert!(msnap.private_discovery);
    assert_eq!(msnap.boost_mobile_bytes, 6_000);

    // Non-boosted cellular torrent keeps boost_mobile_bytes at 0.
    let mut plain = TorrentMeta {
        added_at: now_secs(),
        timing: Timing::new(),
        ..Default::default()
    };
    plain.timing.add_down(10_000, true);
    let plain_snap = engine.pending_snapshot(id, &plain, &pending);
    assert_eq!(plain_snap.bytes_mobile, 10_000);
    assert_eq!(plain_snap.boost_mobile_bytes, 0);

    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn live_expansion_checks_original_card_before_reconnecting() {
    let (engine, base, id, h) = finished_torrent("live-expansion-card");
    let snapshot = engine.detail(&id).unwrap().snapshot;
    engine.remove_files(&id, r#"[{"index":1,"path":"b.bin"}]"#, snapshot.transfer_instance.as_deref().unwrap(), &SavedElsewhere::new()).unwrap();
    let before = h.only_files().unwrap();
    assert!(!before.contains(&1));
    let folder = h.output_folder();
    let key = format!("{id}|{}", folder.display());
    let snapshot = serde_json::from_value(serde_json::json!({
        "free": {}, "drives": {"": "b"}, "staging": folder,
        "reopened": {(key.clone()): "a"}, "reopened_free": {(key): 0}
    })).unwrap();
    engine.set_target_free(80_i64 << 30, snapshot);
    let error = engine.set_file_priorities(&id, "[]").unwrap_err();
    assert_eq!(error.code, ErrorCode::DiskFull);
    assert_eq!(h.only_files().unwrap(), before);
    let legacy = engine.set_included_files(&id, "[0,1,2]").unwrap_err();
    assert_eq!(legacy.code, ErrorCode::DiskFull);
    assert_eq!(h.only_files().unwrap(), before);
    // Reordering without adding bytes remains possible while the card is full.
    engine.set_file_priorities(&id, r#"[{"index":1,"priority":"skip"},{"index":2,"priority":"first"}]"#).unwrap();
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(base);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn startup_restore_missing_metadata_does_not_wait_for_a_peer() {
    let dir = std::env::temp_dir().join(format!("maglev-startup-restore-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let tracker = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let hash = "1111111111111111111111111111111111111111";
    let db = serde_json::json!({"torrents":{"7":{
        "info_hash": hash, "trackers":[format!("http://{}/announce", tracker.local_addr().unwrap())],
        "output_folder": dir.join("files"), "only_files":[0], "is_paused":true
    }}});
    std::fs::write(dir.join("session.json"), db.to_string()).unwrap();
    tracker.set_nonblocking(true).unwrap();
    let bitfield = dir.join(format!("{hash}.bitv"));
    std::fs::write(&bitfield, [0x80]).unwrap();
    for _ in 0..2 {
        let options = SessionOptions {
            dht: None,
            disable_local_service_discovery: true,
            persistence: Some(SessionPersistenceConfig::Json { folder: Some(dir.clone()) }),
            ..Default::default()
        };
        let result = tokio::time::timeout(Duration::from_secs(3), Session::new_with_opts(dir.clone(), options)).await;
        let contacted = tracker.accept().is_ok();
        let session = result
            .unwrap_or_else(|_| panic!("restore still waiting after 3 seconds, tracker contacted: {contacted}"))
            .unwrap();
        assert!(contacted, "expected a fresh tracker lookup on each boot");
        assert!(session.is_restore_deferred(hash));
        session.stop().await;
        let saved = std::fs::read(dir.join("session.json")).unwrap();
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&saved).unwrap(), db);
        assert_eq!(std::fs::read(&bitfield).unwrap(), [0x80]);
        assert!(!dir.join("files").exists());
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn startup_restore_preserves_missing_row_until_metadata_returns() {
    let dir = std::env::temp_dir().join(format!("maglev-restore-retry-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let dl = dir.join("files");
    std::fs::create_dir(&dl).unwrap();
    let payload = vec![42; 16_384];
    std::fs::write(dl.join("one.bin"), &payload).unwrap();
    let bytes = single_file_torrent(&payload);
    let hash = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash;
    let id = hash.as_string();
    let row = serde_json::json!({
        "info_hash": id, "trackers":[], "output_folder": dl, "only_files":[0], "is_paused":true
    });
    // A healthy neighbour forces the whole database to be flushed during restore.
    let other = single_file_torrent(&[11; 16_384]);
    let other_hash = librqbit::torrent_from_bytes(&other).unwrap().info_hash;
    let mut healthy = row.clone();
    healthy["info_hash"] = other_hash.as_string().into();
    healthy["output_folder"] = serde_json::json!(dir.join("other"));
    std::fs::write(dir.join(format!("{}.torrent", other_hash.as_string())), other).unwrap();
    let db = dir.join("session.json");
    std::fs::write(&db, serde_json::json!({"torrents":{"7":row, "8":healthy}}).to_string()).unwrap();
    let mut meta = MetaStore::load(&dir);
    meta.insert(&id, TorrentMeta { added_at: 1, paused_by: Some(PAUSED_BY_USER.into()), ..Default::default() });
    meta.save().unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let start = || MaglevEngine::new(cfg, dir.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    let sidecar = dir.join(format!("{id}.torrent"));
    for _ in 0..2 {
        let engine = start();
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert!(engine.find(hash).is_none());
        assert_eq!(engine.find(other_hash).unwrap().id(), 8);
        assert!(engine.session.is_restore_deferred(&id));
        assert!(engine.init_result().config_warning.unwrap().contains("Retry"));
        let magnet = format!("magnet:?xt=urn:btih:{id}");
        let error = engine.add_torrent(&magnet, "{}").err().expect("duplicate accepted");
        assert_eq!(error.code, ErrorCode::Duplicate);
        assert!(engine.meta.lock().contains(&id), "lost settings during cleanup");
        assert!(engine.is_known(&id, hash));
        assert!(engine.delete(&id, true).is_err());
        engine.shutdown().unwrap();
        let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&db).unwrap()).unwrap();
        assert_eq!(saved["torrents"]["7"], row);
        assert_eq!(std::fs::read(dl.join("one.bin")).unwrap(), payload);
        std::fs::write(&sidecar, []).unwrap();
    }
    std::fs::write(&sidecar, bytes).unwrap();
    for _ in 0..2 {
        let engine = start();
        assert!(!engine.session.has_deferred_restores());
        let h = engine.find(hash).unwrap();
        assert_eq!(h.id(), 7);
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        assert!(h.is_paused());
        assert_eq!(h.only_files(), Some(vec![0]));
        assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        engine.shutdown().unwrap();
        assert_eq!(std::fs::read(dl.join("one.bin")).unwrap(), payload);
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn startup_restore_denied_member_keeps_selection_and_allows_retry_or_keep() {
    use std::os::unix::fs::PermissionsExt;
    for keep in [false, true] {
        let dir = std::env::temp_dir().join(format!("maglev-member-denied-{keep}-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let dl = dir.join("Show");
        std::fs::create_dir(&dl).unwrap();
        let pieces = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
        let bytes = three_file_torrent(&pieces);
        let hash = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash;
        let id = hash.as_string();
        std::fs::write(dir.join(format!("{id}.torrent")), bytes).unwrap();
        let row = serde_json::json!({
            "info_hash":id, "trackers":[], "output_folder":dl, "only_files":[1], "is_paused":true
        });
        std::fs::write(dir.join("session.json"), serde_json::json!({"torrents":{"7":row}}).to_string()).unwrap();
        let mut meta = MetaStore::load(&dir);
        meta.insert(&id, TorrentMeta { added_at: 1, paused_by: Some(PAUSED_BY_USER.into()), ..Default::default() });
        meta.save().unwrap();
        let foreign = vec![9; 16_384];
        let selected = dl.join("b.bin");
        for file in [&selected, &dl.join("c.bin")] {
            std::fs::write(file, &foreign).unwrap();
            std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o444)).unwrap();
        }
        // Privileged hosts can bypass these mode bits.
        if std::fs::OpenOptions::new().write(true).open(&selected).is_ok() {
            std::fs::remove_dir_all(dir).unwrap();
            return;
        }
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, dir.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
        assert_eq!(engine.list().unwrap()["torrents"][0]["error"]["code"], "MEMBER_ACCESS_DENIED");
        assert_eq!(engine.detail(&id).unwrap().snapshot.error.unwrap().code, ErrorCode::MemberAccessDenied);
        assert_eq!(engine.set_health(&id, "").unwrap_err().code, ErrorCode::MemberAccessDenied);
        assert_eq!(engine.retry_saved(&id, hash, None).err().unwrap().code, ErrorCode::MemberAccessDenied);
        assert!(engine.delete(&id, true).is_err());
        assert!(engine.session.is_restore_deferred(&id));
        assert_eq!(std::fs::read(&selected).unwrap(), foreign);
        if keep {
            engine.delete(&id, false).unwrap();
            assert_eq!(std::fs::read(&selected).unwrap(), foreign);
        } else {
            std::fs::rename(&selected, dir.join("foreign.bin")).unwrap();
            std::fs::write(&selected, &pieces[1]).unwrap();
            engine.retry_saved(&id, hash, None).unwrap();
            let h = engine.find(hash).unwrap();
            engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
            assert_eq!(h.only_files(), Some(vec![1]));
            assert!(h.is_paused());
            assert_eq!(std::fs::read(&selected).unwrap(), pieces[1]);
            assert_eq!(std::fs::read(dir.join("foreign.bin")).unwrap(), foreign);
        }
        assert!(!engine.session.is_restore_deferred(&id));
        assert_eq!(std::fs::read(dl.join("c.bin")).unwrap(), foreign);
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[test]
fn startup_restore_failed_rows_are_visible_and_recoverable() {
    for cause in ["corrupt", "wrong", "storage", "forget", "replace"] {
        let dir = std::env::temp_dir().join(format!("maglev-restore-{cause}-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let dl = dir.join("files");
        let payload = vec![9; 16_384];
        let bytes = single_file_torrent(&payload);
        let hash = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash;
        let id = hash.as_string();
        let wrong = single_file_torrent(&[10; 16_384]);
        let other = librqbit::torrent_from_bytes(&wrong).unwrap().info_hash;
        let sidecar = dir.join(format!("{id}.torrent"));
        if cause == "storage" {
            std::fs::write(&dl, b"occupied").unwrap();
            std::fs::write(&sidecar, &bytes).unwrap();
        } else {
            std::fs::create_dir(&dl).unwrap();
            std::fs::write(dl.join("one.bin"), &payload).unwrap();
            std::fs::write(&sidecar, if cause == "wrong" { wrong.as_slice() } else { b"bad" }).unwrap();
        }
        let row = serde_json::json!({
            "info_hash": id, "trackers":[], "output_folder": dl, "only_files":[0], "is_paused":true
        });
        let db = dir.join("session.json");
        std::fs::write(&db, serde_json::json!({"torrents":{"7":row}}).to_string()).unwrap();
        let mut meta = MetaStore::load(&dir);
        meta.insert(&id, TorrentMeta { added_at: 1, paused_by: Some(PAUSED_BY_USER.into()), ..Default::default() });
        meta.save().unwrap();
        if cause == "forget" {
            std::fs::remove_file(dir.join(crate::meta::META_FILE)).unwrap();
        }
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let start = || MaglevEngine::new(cfg, dir.to_str().unwrap(), dir.to_str().unwrap()).unwrap();
        let engine = start();
        assert!(engine.session.is_restore_deferred(&id), "{cause} lost ownership");
        assert!(engine.find(other).is_none());
        assert_eq!(engine.meta.lock().contains(&id), cause != "forget");
        let list = engine.list().unwrap();
        assert_eq!(list["torrents"][0]["id"], id);
        assert_eq!(list["torrents"][0]["state"], "ERROR");
        assert_eq!(engine.detail(&id).unwrap().snapshot.output_folder, dl.to_string_lossy());
        assert!(engine.resume(&id).is_err());
        assert!(engine.session.is_restore_deferred(&id));
        let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&db).unwrap()).unwrap();
        assert_eq!(saved["torrents"]["7"], row);
        if cause == "forget" {
            assert!(engine.delete(&id, true).is_err());
            let blocked = dir.join("session.json.tmp");
            std::fs::create_dir(&blocked).unwrap();
            assert!(engine.delete(&id, false).is_err());
            assert!(engine.detail(&id).is_ok());
            assert!(sidecar.exists());
            std::fs::remove_dir(&blocked).unwrap();
            engine.delete(&id, false).unwrap();
            assert!(engine.list().unwrap()["torrents"].as_array().unwrap().is_empty());
        } else {
            if cause == "storage" {
                assert_eq!(std::fs::read(&dl).unwrap(), b"occupied");
                std::fs::remove_file(&dl).unwrap();
                std::fs::create_dir(&dl).unwrap();
                std::fs::write(dl.join("one.bin"), &payload).unwrap();
            }
            if cause == "replace" {
                let path = dir.join("replacement.torrent");
                std::fs::write(&path, &bytes).unwrap();
                let confirm = serde_json::json!({"repair_info_hash": id}).to_string();
                assert_eq!(engine.add_torrent(&path.to_string_lossy(), &confirm).unwrap().id, id);
            } else {
                std::fs::write(&sidecar, &bytes).unwrap();
                engine.resume(&id).unwrap();
            }
            let h = engine.find(hash).unwrap();
            engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
            assert_eq!(h.id(), 7);
            assert_eq!(h.only_files(), Some(vec![0]));
            assert_eq!(engine.list().unwrap()["torrents"].as_array().unwrap().len(), 1);
        }
        engine.shutdown().unwrap();
        let again = start();
        assert_eq!(again.find(hash).is_some(), cause != "forget");
        assert!(!again.session.has_deferred_restores());
        again.shutdown().unwrap();
        assert_eq!(std::fs::read(dl.join("one.bin")).unwrap(), payload);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn startup_restore_late_rows_skip_discovery() {
    let opts = SessionOptions { dht: None, disable_local_service_discovery: true, ..Default::default() };
    let session = Session::new_with_opts(std::env::temp_dir(), opts).await.unwrap();
    let deadline = tokio::time::Instant::now();
    for n in 1..=3 {
        tokio::time::sleep(Duration::from_millis(2)).await;
        let add = AddTorrent::from_url(format!("magnet:?xt=urn:btih:{n:040x}"));
        let opts = AddTorrentOptions { restore_deadline: Some(deadline), ..Default::default() };
        let err = session.add_torrent(add, Some(opts)).await.err().unwrap();
        assert!(err.to_string().contains("expired before discovery"), "{err:#}");
    }
}

#[test]
fn startup_restore_wrong_sidecar_cannot_mark_unrelated_files_missing() {
    let dir = std::env::temp_dir().join(format!("maglev-restore-check-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let bytes = single_file_torrent(&[1; 16_384]);
    let id = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash.as_string();
    let row = serde_json::json!({"info_hash":id, "output_folder":dir, "only_files":[0]});
    std::fs::write(dir.join("session.json"), serde_json::json!({"torrents":{"7":row}}).to_string()).unwrap();
    std::fs::write(dir.join(format!("{id}.bitv")), [0x80]).unwrap();
    let mut meta = MetaStore::load(&dir);
    meta.insert(&id, TorrentMeta { max_progress_bytes: 16_384, ..Default::default() });
    let path = dir.join(format!("{id}.torrent"));
    std::fs::write(&path, &bytes).unwrap();
    assert_eq!(lost_while_closed_all(&dir, &meta).len(), 1);
    std::fs::write(&path, single_file_torrent(&[2; 16_384])).unwrap();
    let wrong = lost_while_closed_all(&dir, &meta);
    std::fs::remove_dir_all(&dir).unwrap();
    assert!(wrong.is_empty());
}

#[test]
fn startup_holds_only_torrents_in_folders_that_must_wait() {
    let dir = std::env::temp_dir().join(format!("maglev-folder-wait-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let row = |n: u8, folder: &str| serde_json::json!({"info_hash": format!("{n:040x}"), "output_folder": folder});
    let root = "/storage/emulated/0";
    let db = serde_json::json!({"torrents": {
        "1": {"info_hash": format!("{:040x}", 1), "output_folder": format!("{root}/Download"), "read_only_files":true, "is_paused":false},
        "2": row(2, &format!("{root}/Torrents")),
        "3": row(3, &format!("{root}/Films/A")),
        "4": row(4, &format!("{root}/Films/B")),
        "5": row(5, &format!("{root}/Download/Maglev/C")),
    }});
    std::fs::write(dir.join("session.json"), db.to_string()).unwrap();
    let asked = std::cell::Cell::new(0);
    let mut hold = HashSet::new();
    let mut held: Vec<String> = waiting_for_folder(&dir, &mut hold, |f| {
        asked.set(asked.get() + 1);
        crate::folder_access::needs_access(f).then_some(())
    })
    .into_iter()
    .map(|(id, ..)| id)
    .collect();
    held.sort();
    std::fs::remove_dir_all(&dir).unwrap();
    assert_eq!(hold, HashSet::from([Id20::from_str(&format!("{:040x}", 1)).unwrap()]));
    assert_eq!(held, [2u8, 3, 4].map(|n| format!("{n:040x}")));
    assert_eq!(asked.get(), 4, "two torrents in one folder are asked once");
}

fn deferred_fixture(label: &str) -> (Arc<MaglevEngine>, PathBuf, Id20, Vec<u8>) {
    deferred_with_pause(label, true)
}

fn deferred_with_pause(label: &str, paused: bool) -> (Arc<MaglevEngine>, PathBuf, Id20, Vec<u8>) {
    let dir = std::env::temp_dir().join(format!("maglev-retry-{label}-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let dl = dir.join("files");
    std::fs::create_dir(&dl).unwrap();
    let bytes = single_file_torrent(&[9; 16_384]);
    let hash = librqbit::torrent_from_bytes(&bytes).unwrap().info_hash;
    let id = hash.as_string();
    let row = serde_json::json!({
        "info_hash":id, "trackers":[], "output_folder":dl, "only_files":[0], "is_paused":paused
    });
    std::fs::write(dir.join("session.json"), serde_json::json!({"torrents":{"0":row}}).to_string()).unwrap();
    std::fs::write(dir.join(format!("{id}.torrent")), b"bad").unwrap();
    let mut meta = MetaStore::load(&dir);
    meta.insert(&id, TorrentMeta { added_at: 1, paused_by: paused.then(|| PAUSED_BY_USER.into()), ..Default::default() });
    meta.save().unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, dir.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    assert!(engine.session.is_restore_deferred(&id));
    (engine, dir, hash, bytes)
}

#[test]
fn startup_restore_keep_files_serializes_with_retry_and_leaves_the_hash_reusable() {
    let (engine, dir, hash, bytes) = deferred_fixture("remove-and-readd");
    let id = hash.as_string();
    let payload = dir.join("files/one.bin");
    std::fs::write(&payload, vec![9; 16_384]).unwrap();
    let file = dir.join("metadata.torrent");
    std::fs::write(&file, bytes).unwrap();
    let source = file.to_str().unwrap();
    let repair = serde_json::json!({"repair_info_hash": id}).to_string();

    let retry = engine.runtime.lock();
    assert_eq!(engine.delete(&id, false).unwrap_err().code, ErrorCode::Internal);
    assert!(engine.session.is_restore_deferred(&id));
    assert!(engine.meta.lock().contains(&id));
    drop(retry);

    assert_eq!(engine.delete(&id, true).unwrap_err().code, ErrorCode::Unsupported);
    engine.delete(&id, false).unwrap();
    assert_eq!(std::fs::read(&payload).unwrap(), vec![9; 16_384]);
    assert!(!engine.session.is_restore_deferred(&id));
    assert!(!engine.meta.lock().contains(&id));
    assert!(!engine.admitting.lock().contains_key(&id));

    let fresh = dir.join("fresh");
    std::fs::create_dir(&fresh).unwrap();
    let opts = serde_json::json!({"output_folder": fresh, "paused": true, "sort": false});
    assert!(!engine.add_torrent(source, &opts.to_string()).unwrap().repaired);
    assert_eq!(engine.add_torrent(source, &repair).err().unwrap().code, ErrorCode::InvalidState);
    assert_eq!(engine.find(hash).unwrap().output_folder(), fresh);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_retry_preserves_longer_replacement() {
    let (engine, dir, hash, bytes) = deferred_fixture("longer");
    let id = hash.as_string();
    let path = dir.join("files/one.bin");
    let replacement = vec![5; 32_768];
    std::fs::write(&path, &replacement).unwrap();
    std::fs::write(dir.join(format!("{id}.torrent")), bytes).unwrap();
    let result = engine.resume(&id);
    if let Some(h) = engine.find(hash) {
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    }
    let actual = std::fs::read(&path).unwrap();
    assert_eq!(actual.len(), replacement.len());
    assert_eq!(actual, replacement);
    assert_eq!(result.unwrap_err().code, ErrorCode::Permission);
    assert!(engine.session.is_restore_deferred(&id));
    assert!(engine.find(hash).is_none());
    engine.shutdown().unwrap();

    // The repaired sidecar now exists. A cold start must respect the same conflict.
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, dir.to_str().unwrap(), dir.join("files").to_str().unwrap()).unwrap();
    assert!(engine.session.is_restore_deferred(&id));
    assert_eq!(std::fs::read(&path).unwrap(), replacement);
    std::fs::write(&path, [9; 16_384]).unwrap();
    engine.resume(&id).unwrap();
    assert!(engine.find(hash).is_some());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_tick_before_retry_keeps_settings() {
    let (engine, dir, hash, bytes) = deferred_fixture("sweep");
    let id = hash.as_string();
    let guard = engine.run(OP_TIMEOUT, engine.tick_lock.lock()).unwrap();
    let before = engine.handles();
    assert!(before.is_empty());
    engine.retry_saved(&id, hash, Some(bytes.into())).unwrap();
    assert!(engine.find(hash).is_some());
    assert!(!engine.session.is_restore_deferred(&id));
    engine.run(OP_TIMEOUT, engine.tick_from_snapshot(before, Duration::ZERO, true)).unwrap();
    assert_eq!(engine.meta.lock().get(&id).map(|m| m.added_at), Some(1));
    drop(guard);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_late_update_cannot_replace_reused_id() {
    let (engine, dir, hash, bytes) = deferred_fixture("reuse");
    let id = hash.as_string();
    engine.retry_saved(&id, hash, Some(bytes.into())).unwrap();
    let old = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
    engine.delete(&id, false).unwrap();
    // A stale write before reuse must not resurrect the removed row either.
    let saved = || -> serde_json::Value {
        serde_json::from_slice(&std::fs::read(dir.join("session.json")).unwrap()).unwrap()
    };
    engine.run(OP_TIMEOUT, engine.session.add_web_seed(&old, "https://example.invalid/gone")).unwrap().unwrap();
    assert!(saved()["torrents"]["0"].is_null());
    let opts = AddTorrentOptions {
        paused: true,
        output_folder: Some(dir.join("other").to_string_lossy().into_owned()),
        ..Default::default()
    };
    let add = AddTorrent::TorrentFileBytes(single_file_torrent(&[3; 16_384]).into());
    let new = engine.run(OP_TIMEOUT, engine.session.add_torrent(add, Some(opts))).unwrap().unwrap().into_handle().unwrap();
    assert_eq!(old.id(), new.id());
    assert_ne!(old.info_hash(), new.info_hash());
    engine.run(OP_TIMEOUT, new.wait_until_initialized()).unwrap().unwrap();
    let url = "https://example.invalid/current";
    engine.run(OP_TIMEOUT, engine.session.add_web_seed(&new, url)).unwrap().unwrap();
    let current = saved();
    assert_eq!(current["torrents"]["0"]["info_hash"], new.info_hash().as_string());
    assert_eq!(current["torrents"]["0"]["web_seeds"][0], url);
    engine.run(OP_TIMEOUT, engine.session.add_web_seed(&old, "https://example.invalid/late")).unwrap().unwrap();
    assert_eq!(saved(), current);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_same_hash_move_rejects_old_handle() {
    let (engine, dir, hash, bytes) = deferred_fixture("same-hash");
    let id = hash.as_string();
    let bytes = Bytes::from(bytes);
    engine.retry_saved(&id, hash, Some(bytes.clone())).unwrap();
    let old = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(old.only_files(), Some(vec![0]));

    // Use the same delete and re-add as a folder move, keeping the old handle alive.
    let folder = dir.join("moved").to_string_lossy().into_owned();
    engine.run(OP_TIMEOUT, async {
        let _tick = engine.tick_lock.lock().await;
        engine.session.delete(TorrentIdOrHash::Hash(hash), false).await.unwrap();
        engine.readd_at(&id, bytes, Some(vec![]), folder.clone(), None, false).await.unwrap();
    }).unwrap();
    let new = engine.find(hash).unwrap();
    assert_eq!(old.id(), new.id());
    assert_eq!(old.info_hash(), new.info_hash());
    assert!(!Arc::ptr_eq(&old, &new));
    engine.run(OP_TIMEOUT, new.wait_until_initialized()).unwrap().unwrap();

    let saved = || -> serde_json::Value {
        serde_json::from_slice(&std::fs::read(dir.join("session.json")).unwrap()).unwrap()
    };
    let url = "https://example.invalid/moved";
    engine.run(OP_TIMEOUT, engine.session.add_web_seed(&new, url)).unwrap().unwrap();
    let current = saved();
    let row = &current["torrents"]["0"];
    assert_eq!(row["output_folder"], folder);
    assert_eq!(row["only_files"], serde_json::json!([]));
    assert_eq!(row["web_seeds"][0], url);
    engine.run(OP_TIMEOUT, engine.session.add_web_seed(&old, "https://example.invalid/late")).unwrap().unwrap();
    assert_eq!(saved(), current);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn metadata_restore_holds_a_full_destination_before_resume() {
    let (engine, dir, hash, bytes) = deferred_with_pause("restore-full", false);
    let id = hash.as_string();
    engine.set_target_free(0, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    assert!(engine.meta.lock().get(&id).unwrap().paused_by.is_none());
    engine.retry_saved(&id, hash, Some(bytes.into())).unwrap();
    // No Resume or scheduler pass can mask a missed admission during repair.
    {
        let meta = engine.meta.lock();
        let row = meta.get(&id).unwrap();
        assert_eq!(row.health.as_deref(), Some(HEALTH_STORAGE_FULL));
        assert_eq!(row.paused_by.as_deref(), Some(HEALTH_STORAGE_FULL));
        assert!(!row.queued);
    }
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_retry_admits_incomplete_active_row() {
    let (engine, dir, hash, bytes) = deferred_with_pause("admit", false);
    let id = hash.as_string();
    engine.set_target_free(0, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    assert!(engine.meta.lock().get(&id).unwrap().paused_by.is_none());
    std::fs::write(dir.join(format!("{id}.torrent")), bytes).unwrap();
    let admission = engine.resume(&id).unwrap();
    let h = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(admission.held, "Retry bypassed the full staged destination");
    assert!(h.is_paused());
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_STORAGE_FULL));
    engine.set_target_free(80_i64 << 30, Default::default());
    assert!(!engine.resume(&id).unwrap().held);
    assert!(engine.meta.lock().get(&id).unwrap().health.is_none());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_repair_keeps_saved_tree_and_pause_intent() {
    for (paused, missing_meta) in [(true, false), (false, false), (true, true), (false, true)] {
        let (engine, dir, hash, bytes) = deferred_with_pause(&format!("repair-{paused}-{missing_meta}"), paused);
        let id = hash.as_string();
        if missing_meta {
            engine.meta.lock().remove(&id);
            engine.save_meta();
        }
        engine.set_target_free(0, Default::default());
        engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
        let path = dir.join("metadata.torrent");
        std::fs::write(&path, bytes).unwrap();
        let other = dir.join("another-tree");
        let opts = serde_json::json!({
            "repair_info_hash": id,
            "output_folder": other, "paused": false, "only_files": []
        });
        let add = engine.add_torrent(path.to_str().unwrap(), &opts.to_string()).unwrap();
        let h = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert_eq!(h.output_folder(), dir.join("files"));
        assert_eq!(h.only_files(), Some(vec![0]));
        assert!(!other.exists());
        assert_eq!(serde_json::to_value(add).unwrap()["repaired"], true);
        assert!(h.is_paused());
        let m = engine.meta.lock().get(&id).unwrap().clone();
        assert!(m.host_ticket.is_none());
        if paused {
            assert_eq!(m.paused_by.as_deref(), Some(PAUSED_BY_USER));
            assert!(m.health.is_none());
        } else {
            assert_eq!(m.health.as_deref(), Some(HEALTH_STORAGE_FULL));
        }
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }
}

#[test]
fn startup_restore_tick_cannot_start_installing_handle() {
    let (engine, dir, hash, bytes) = deferred_with_pause("installing", false);
    let id = hash.as_string();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    engine.set_target_free(0, Default::default());
    // Stop after librqbit has installed the paused handle, before the engine admits it.
    engine.handle.block_on(engine.session.retry_restore(hash, Some(bytes.into()))).unwrap();
    let h = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(h.is_paused(), "tick started the handle before admission");
    assert!(engine.session.is_restore_deferred(&id));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_checking_bytes_are_not_verified() {
    use crate::http_dl::rules::{resume_room, Space};
    let (engine, dir, hash, bytes) = deferred_fixture("checking");
    std::fs::write(dir.join("files/one.bin"), [5; 16_384]).unwrap();
    engine.retry_saved(&hash.as_string(), hash, Some(bytes.into())).unwrap();
    let h = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    let mut stats = h.stats();
    let total = 64_u64 << 30;
    let space = Space { total, free: crate::storage_guard::reserve_bytes(total) + 4096 };
    let admit = |stats: &TorrentStats| {
        let need = control::torrent_remaining(&h, stats);
        resume_room(Some(need), 0, 0, Some(space), false)
    };
    // The local payload failed verification. Recreate the earlier scan snapshot
    // deterministically, without racing a disk read or allocating a large file.
    assert_eq!(stats.progress_bytes, 0);
    assert!(admit(&stats).held);
    stats.file_progress.clear();
    for paused in [true, false] {
        stats.state = TorrentStatsState::Initializing { paused };
        stats.progress_bytes = 12_288;
        assert!(admit(&stats).held, "scan progress credited as verified bytes");
        stats.progress_bytes = 16_384;
        assert!(admit(&stats).held, "the last piece has not been verified yet");
    }
    // Equal progress after verification really does fit in the positive headroom.
    stats.state = TorrentStatsState::Paused;
    stats.progress_bytes = 12_288;
    stats.file_progress = vec![12_288];
    assert!(!admit(&stats).held);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_unconfirmed_queue_cannot_restart_an_active_torrent() {
    let (engine, dir, hash, bytes) = deferred_with_pause("early-queue", false);
    let id = hash.as_string();
    engine.set_target_free(80_i64 << 30, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let file = dir.join("shared.torrent");
    std::fs::write(&file, bytes).unwrap();
    let source = file.to_str().unwrap();
    let sidecar = dir.join(format!("{id}.torrent"));
    let session = std::fs::read(dir.join("session.json")).unwrap();
    // Quick Share before inspection, an ordinary add, and a handover without a preview.
    let magnet = format!("magnet:?xt=urn:btih:{id}&tr=https%3A%2F%2Ftracker.example.org%2Fannounce");
    for (src, opts, handover) in [
        (source, r#"{"paused":true,"host_ticket":"ignored","stats":{"via":"share"}}"#, false),
        (source, "{}", false),
        (source, "{}", true),
        (magnet.as_str(), "{}", false),
    ] {
        let result = if handover {
            engine.add_torrent_unchecked(src, opts)
        } else {
            engine.add_torrent(src, opts)
        };
        let error = result.err().expect("deferred row accepted an ordinary add");
        assert_eq!(error.code, ErrorCode::Duplicate);
        assert_eq!(error.merged_trackers, None, "duplicate reached tracker merging");
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert!(engine.find(hash).is_none());
        assert!(engine.session.is_restore_deferred(&id));
        assert_eq!(std::fs::read(&sidecar).unwrap(), b"bad");
        assert_eq!(std::fs::read(dir.join("session.json")).unwrap(), session);
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert!(m.paused_by.is_none() && m.stats.is_none() && m.host_ticket.is_none());
    }
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_interactive_metadata_only_offers_deferred_matches() {
    let (engine, dir, hash, bytes) = deferred_fixture("interactive");
    let original = dir.join("original.torrent");
    std::fs::write(&original, bytes).unwrap();
    let other = dir.join("other.torrent");
    std::fs::write(&other, single_file_torrent(&[2; 16_384])).unwrap();
    let metadata = |file: &Path| {
        serde_json::to_value(engine.resolve_metadata(file.to_str().unwrap(), 2000).unwrap()).unwrap()
    };
    assert!(metadata(&other).get("can_repair").is_none());
    assert_eq!(metadata(&original)["can_repair"], true);
    let source = original.to_str().unwrap();
    let confirm = serde_json::json!({"repair_info_hash": hash.as_string()}).to_string();
    let repaired = engine.add_torrent(source, &confirm).unwrap();
    assert_eq!(engine.add_torrent(source, &confirm).err().unwrap().code, ErrorCode::InvalidState);
    assert!(repaired.repaired);
    assert_eq!(repaired.id, hash.as_string());
    assert!(metadata(&original).get("can_repair").is_none());
    assert_eq!(engine.add_torrent(source, "{}").err().unwrap().code, ErrorCode::Duplicate);
    assert!(engine.find(hash).unwrap().is_paused());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_confirm_changed_source_or_removed_row_never_adds() {
    let (engine, dir, hash, bytes) = deferred_fixture("confirm");
    let id = hash.as_string();
    let file = dir.join("preview.torrent");
    let source = file.to_str().unwrap();
    std::fs::write(&file, &bytes).unwrap();
    let preview = engine.resolve_metadata(source, 2000).unwrap();
    let opts = serde_json::json!({
        "repair_info_hash": preview.info_hash, "stats": {"via":"share"},
        "paused":true, "queued":true, "output_folder":dir.join("wrong")
    }).to_string();
    let reject = |src: &str| {
        assert_eq!(engine.add_torrent(src, &opts).err().map(|e| e.code), Some(ErrorCode::InvalidState));
        assert!(!dir.join("wrong").exists());
    };
    assert!(engine.add_torrent(source, r#"{"repair_info_hash":null}"#).is_err());
    assert!(engine.session.is_restore_deferred(&id));
    let other = single_file_torrent(&[2; 16_384]);
    let changed = librqbit::torrent_from_bytes(&other).unwrap().info_hash;
    std::fs::write(&file, other).unwrap();
    reject(source);
    reject(&format!("magnet:?xt=urn:btih:{}", changed.as_string()));
    assert!(engine.find(changed).is_none());
    assert!(!engine.meta.lock().contains(&changed.as_string()));
    assert!(engine.session.is_restore_deferred(&id));
    std::fs::write(&file, bytes).unwrap();
    engine.delete(&id, false).unwrap();
    reject(source);
    assert!(engine.find(hash).is_none());
    assert!(!engine.meta.lock().contains(&id));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn startup_restore_confirm_recheck_cleanup_respects_storage() {
    let (engine, dir, hash, bytes) = deferred_with_pause("check-held", false);
    let id = hash.as_string();
    engine.set_target_free(0, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    std::fs::write(dir.join(format!("{id}.torrent")), bytes).unwrap();
    assert!(engine.resume(&id).unwrap().held);
    let h = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    engine.resolve_files(&id, "recheck", "[]", "").unwrap();
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_STORAGE_FULL));
    // A late ClearMissing callback uses the same metadata update.
    engine.set_meta_health(&id, None);
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert_eq!(engine.meta.lock().get(&id).unwrap().health.as_deref(), Some(HEALTH_STORAGE_FULL));
    assert!(engine.find(hash).unwrap().is_paused());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

mod recheck_publication;

#[test]
fn news_legacy_restore_verifies_existing_selection_without_credit() {
    let (engine, base, id, h) = finished_torrent("news-legacy-check");
    engine.shutdown().unwrap();
    drop(h);
    drop(engine);

    let session = base.join("session");
    // Simulate an installation predating both receipts and finish timestamps.
    let mut meta = crate::meta::MetaStore::load(&session);
    meta.get_mut(&id).unwrap().timing.finished_at = 0;
    meta.save().unwrap();
    drop(meta);
    for file in [crate::file_health::SIDECAR_FILE, "maglev-news-torrents.json", "maglev-news-recovery.json"] {
        let path = session.join(file);
        if path.exists() {
            std::fs::remove_file(path).unwrap();
        }
    }
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, session.to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let restored = wait_added(&engine, hash).unwrap();
    engine.run(Duration::from_secs(20), restored.wait_until_initialized()).unwrap().unwrap();
    assert!(real_finished(&restored, &restored.stats()));
    let snapshot = engine.news_pending();
    assert_eq!(snapshot["settled"], serde_json::json!([id]));
    assert_eq!(snapshot["receipts"], serde_json::json!([]));
    assert_eq!(snapshot["staged"], serde_json::json!([]));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn news_staged_recheck_settles_import_without_credit() {
    let base = std::env::temp_dir().join(format!("maglev-news-import-{}-{}", std::process::id(), now_ms()));
    let session = base.join("session");
    let stage = base.join("Staging");
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new_with_staging(
        cfg, session.to_str().unwrap(), stage.to_str().unwrap(), crate::news::Staging::Root(stage.clone()),
    ).unwrap();
    let pieces = std::array::from_fn(|i| vec![i as u8 + 1; 16_384]);
    let torrent = base.join("import.torrent");
    std::fs::write(&torrent, three_file_torrent(&pieces)).unwrap();
    let opts = r#"{"paused":true,"sort":false,"keep_missing_files":true}"#;
    let id = engine.add_torrent(torrent.to_str().unwrap(), opts).unwrap().id;
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let handle = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
    assert!(!real_finished(&handle, &handle.stats()));
    let dir = handle.output_folder().to_path_buf();
    drop(handle);
    std::fs::create_dir_all(&dir).unwrap();

    // The Android tree import fills staging before calling nativeRecheck.
    std::fs::write(dir.join("a.bin"), &pieces[0]).unwrap();
    engine.recheck(&id, false).unwrap();
    assert_eq!(engine.news_pending()["settled"], serde_json::json!([]));
    std::fs::write(dir.join("b.bin"), &pieces[1]).unwrap();
    std::fs::write(dir.join("c.bin"), &pieces[2]).unwrap();
    engine.recheck(&id, false).unwrap();
    let checked = engine.find(hash).unwrap();
    assert!(real_finished(&checked, &checked.stats()));
    let snapshot = engine.news_pending();
    assert_eq!(snapshot["receipts"], serde_json::json!([]));
    assert_eq!(snapshot["staged"], serde_json::json!([]));
    assert_eq!(snapshot["settled"], serde_json::json!([id]), "verified import cannot release staging");
    engine.shutdown().unwrap();
    drop(checked);
    drop(engine);
    std::fs::remove_dir_all(base).unwrap();
}

// Clearing `no_peers` starts a magnet's lookup again (Keep trying, the hourly retry), but not for a magnet the user
// paused: a paused one never gives up, so it would look for peers without end. Resume starts its lookup instead.
#[test]
fn a_paused_magnet_that_gave_up_looks_again_only_on_resume() {
    let (engine, base) = debrid_test_engine("paused-lookup");
    let id = engine.add_torrent("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567", "{}").unwrap().id;
    // Gave up ten minutes in, with its lookup stopped.
    let give_up = || {
        engine.set_health(&id, HEALTH_NO_PEERS).unwrap();
        std::thread::sleep(Duration::from_millis(50));
        engine.meta.lock().update(&id, |m| {
            m.resolving_since_ms = Some(1);
            m.pending.as_mut().unwrap().error = None;
        });
    };
    let looked_since = || engine.meta.lock().get(&id).unwrap().resolving_since_ms.unwrap();

    give_up();
    engine.set_health(&id, "").unwrap();
    assert!(looked_since() > 1, "a magnet nobody paused looks again");

    engine.pause(&id).unwrap();
    give_up();
    engine.set_health(&id, "").unwrap();
    assert_eq!(looked_since(), 1, "a paused magnet does not look again by itself");
    assert!(!engine.pending_tasks.lock().contains_key(&id));
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!((m.health.as_deref(), m.paused_by.as_deref()), (None, Some(PAUSED_BY_USER)));
    }

    engine.resume(&id).unwrap();
    assert!(looked_since() > 1, "Resume starts the lookup, with a fresh clock");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

// Resume starts the ten minutes over: the clock kept running while the magnet was paused, and the next pass would
// say `no_peers` at once. A lookup still running goes on, and one that failed (Retry) starts again.
#[test]
fn resume_gives_a_pending_magnet_a_fresh_clock_and_retries_a_failed_one() {
    let (engine, base) = debrid_test_engine("pending-resume");
    // A tracker that takes the connection and never answers keeps the lookup running.
    let tracker = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = tracker.local_addr().unwrap().port();
    let magnet = format!(
        "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&tr=http%3A%2F%2F127.0.0.1%3A{port}%2Fannounce"
    );
    let id = engine.add_torrent(&magnet, "{}").unwrap().id;
    let task = || engine.pending_tasks.lock().get(&id).map(|t| t.id());
    let first = task().expect("the lookup runs");

    engine.pause(&id).unwrap();
    engine.meta.lock().update(&id, |m| m.resolving_since_ms = Some(1));
    engine.resume(&id).unwrap();
    engine.run(OP_TIMEOUT, engine.tick_soon()).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert_eq!(m.health, None, "the pass after Resume does not give up");
        assert!(m.resolving_since_ms.unwrap() > 1, "a fresh clock");
    }
    assert_eq!(task(), Some(first), "no second lookup beside the one that runs");

    // The lookup failed and its task is just ending: it has written its error and is still registered.
    engine.meta.lock().update(&id, |m| {
        m.pending.as_mut().unwrap().error = Some(ErrorInfo { code: ErrorCode::Network, message: "x".into() });
        m.resolving_since_ms = Some(1);
    });
    engine.resume(&id).unwrap();
    {
        let meta = engine.meta.lock();
        let m = meta.get(&id).unwrap();
        assert!(m.pending.as_ref().unwrap().error.is_none(), "Retry clears the error");
        assert!(m.resolving_since_ms.unwrap() > 1);
    }
    assert!(task().is_some_and(|t| t != first), "Retry starts a new lookup");
    let _ = engine.shutdown();
    let _ = std::fs::remove_dir_all(&base);
}

/// Every save of the session ends like on a phone without a free byte. The rest of the folder can be written.
#[cfg(target_os = "linux")]
fn fill_up(session_dir: &Path) -> PathBuf {
    let blocked = session_dir.join("session.json.tmp");
    std::os::unix::fs::symlink("/dev/full", &blocked).unwrap();
    blocked
}

#[cfg(target_os = "linux")]
#[test]
fn a_torrent_is_removed_with_its_files_on_a_full_phone_and_stays_removed() {
    // What is left of the torrent's own files: none for a torrent that never got its metadata saved.
    for left in ["torrent", "bitfield", "nothing"] {
        admission_fixture(&format!("full-remove-{left}"), |engine, resolved| {
            let id = &resolved.info_hash;
            let (_, hash) = MaglevEngine::parse_id(id).unwrap();
            let payload = vec![9; 16_384];
            std::fs::write(engine.session_dir.parent().unwrap().join("dl/a.bin"), &payload).unwrap();
            engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
            let h = engine.find(hash).unwrap();
            engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
            let other = engine.run(OP_TIMEOUT, engine.session.add_torrent(
                AddTorrent::from_bytes(single_file_torrent(&[9; 16_384])),
                Some(AddTorrentOptions { paused: true, overwrite: true, ..Default::default() }),
            )).unwrap().unwrap().into_handle().unwrap().info_hash();
            let file = h.output_folder().join("a.bin");
            assert_eq!(std::fs::read(&file).unwrap(), payload);
            let (sess, dl) = (engine.session_dir.clone(), h.output_folder().to_path_buf());
            drop(h);
            let bitfield = sess.join(format!("{id}.bitv"));
            if left != "torrent" { std::fs::remove_file(sess.join(format!("{id}.torrent"))).unwrap(); }
            if left == "bitfield" { std::fs::write(&bitfield, [0u8]).unwrap(); } else { let _ = std::fs::remove_file(&bitfield); }

            let blocked = fill_up(&sess);
            engine.delete(id, true).unwrap();
            assert!(!file.exists(), "{left}");
            assert!(engine.find(hash).is_none() && engine.find(other).is_some(), "{left}");
            assert!(session_row_saved(engine, id), "{left}: the session couldn't be saved again");

            let start = || {
                let options = SessionOptions {
                    dht: None, disable_local_service_discovery: true,
                    persistence: Some(SessionPersistenceConfig::Json { folder: Some(sess.clone()) }),
                    ..Default::default()
                };
                engine.run(OP_TIMEOUT, Session::new_with_opts(dl.clone(), options)).unwrap().unwrap()
            };
            let notes = || std::fs::read_dir(&sess).unwrap().filter(|e| {
                e.as_ref().unwrap().file_name().to_string_lossy().ends_with(".removed")
            }).count();
            // Closed right after, twice, with the phone still full.
            for _ in 0..2 {
                let again = start();
                assert!(again.get(TorrentIdOrHash::Hash(hash)).is_none(), "{left}: a removed torrent came back");
                assert!(!again.is_restore_deferred(id), "{left}");
                // Without room it waits for a retry, as any torrent does at such a start.
                assert!(again.get(TorrentIdOrHash::Hash(other)).is_some() || again.is_restore_deferred(&other.as_string()),
                    "{left}: another torrent is lost");
                assert_eq!(notes(), 1, "{left}");
                engine.run(OP_TIMEOUT, again.stop()).unwrap();
            }
            // With room again the start saves the session without it.
            std::fs::remove_file(blocked).unwrap();
            let again = start();
            assert!(again.get(TorrentIdOrHash::Hash(hash)).is_none(), "{left}");
            assert!(again.get(TorrentIdOrHash::Hash(other)).is_some(), "{left}");
            assert!(!session_row_saved(engine, id), "{left}");
            assert_eq!(notes(), 0, "{left}");
            engine.run(OP_TIMEOUT, again.stop()).unwrap();
        });
    }
}

// Added again, and Android closes Maglev after the save and before the note of the earlier removal is deleted.
#[cfg(target_os = "linux")]
#[test]
fn a_note_of_an_earlier_removal_never_takes_the_torrent_added_again() {
    admission_fixture("full-remove-again", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let source = local_pending(engine).source;
        let add = || {
            engine.add_torrent(&source, r#"{"paused":true}"#).unwrap();
            let h = engine.find(hash).unwrap();
            engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        };
        add();
        let sess = engine.session_dir.clone();
        let blocked = fill_up(&sess);
        engine.delete(id, true).unwrap();
        std::fs::remove_file(blocked).unwrap();
        let note = std::fs::read_dir(&sess).unwrap().map(|e| e.unwrap().path())
            .find(|p| p.to_string_lossy().ends_with(".removed")).unwrap();
        add();
        assert!(!note.exists());
        std::fs::write(&note, b"").unwrap();
        let options = SessionOptions {
            dht: None, disable_local_service_discovery: true,
            persistence: Some(SessionPersistenceConfig::Json { folder: Some(sess.clone()) }),
            ..Default::default()
        };
        let again = engine.run(OP_TIMEOUT, Session::new_with_opts(sess.clone(), options)).unwrap().unwrap();
        assert!(again.get(TorrentIdOrHash::Hash(hash)).is_some());
        assert!(!note.exists());
        engine.run(OP_TIMEOUT, again.stop()).unwrap();
    });
}

// A move takes the torrent out of the session and puts it back: with nothing saved it must stay as it was.
#[cfg(target_os = "linux")]
#[test]
fn only_remove_goes_on_without_a_saved_session() {
    admission_fixture("full-detach", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let blocked = fill_up(&engine.session_dir);
        assert!(engine.run(OP_TIMEOUT, engine.session.delete(TorrentIdOrHash::Hash(hash), false)).unwrap().is_err());
        assert!(engine.find(hash).is_some());
        assert!(engine.session_dir.join(format!("{id}.torrent")).exists());
        std::fs::remove_file(blocked).unwrap();
    });
}

#[cfg(target_os = "linux")]
#[test]
fn a_torrent_that_couldnt_load_is_removed_on_a_full_phone_and_stays_removed() {
    let (engine, dir, hash, _) = deferred_fixture("full-remove");
    let id = hash.as_string();
    let payload = dir.join("files/one.bin");
    std::fs::write(&payload, vec![9; 16_384]).unwrap();
    let notes = || std::fs::read_dir(&dir).unwrap()
        .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().ends_with(".removed")).count();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let start = || MaglevEngine::new(cfg, dir.to_str().unwrap(), dir.join("files").to_str().unwrap()).unwrap();
    let gone = |engine: &MaglevEngine| {
        assert!(!engine.session.is_restore_deferred(&id) && engine.find(hash).is_none());
        assert!(!engine.meta.lock().contains(&id));
        assert_eq!(std::fs::read(&payload).unwrap(), vec![9; 16_384]);
    };

    let blocked = fill_up(&dir);
    engine.delete(&id, false).unwrap();
    gone(&engine);
    assert!(session_row_saved(&engine, &id), "the session couldn't be saved again");
    assert_eq!(notes(), 1);
    engine.shutdown().unwrap();
    // Opened again with the phone still full, and then with room.
    let engine = start();
    gone(&engine);
    assert_eq!(notes(), 1);
    engine.shutdown().unwrap();
    std::fs::remove_file(blocked).unwrap();
    let engine = start();
    gone(&engine);
    assert!(!session_row_saved(&engine, &id));
    assert_eq!(notes(), 0);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

// A magnet still looking for its torrent has a row in Maglev's own list only.
#[test]
fn a_waiting_magnet_removed_while_the_list_cant_be_saved_stays_removed() {
    admission_fixture("full-remove-magnet", |engine, _| {
        let (id, other) = ("11".repeat(20), "22".repeat(20));
        for id in [&id, &other] {
            // Model current rows so loading them cannot save a legacy identity and settle the removal note.
            engine.meta.lock().insert(id, TorrentMeta {
                pending: Some(local_pending(engine)),
                added_at: 7,
                backup_instance_id: Some(crate::meta::backup_instance_id().unwrap()),
                ..Default::default()
            });
        }
        engine.save_meta();
        let path = engine.session_dir.join(crate::meta::META_FILE);
        let note = engine.session_dir.join(format!("{id}.7.dropped"));
        // A folder at its name stops the save, and nothing else in there.
        let saved = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        engine.delete(&id, false).unwrap();
        assert!(note.exists());
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, &saved).unwrap();

        // Closed before any other save, twice.
        for _ in 0..2 {
            let again = MetaStore::load(&engine.session_dir);
            assert!(!again.contains(&id) && again.contains(&other) && again.is_dirty());
            assert!(note.exists());
        }
        // Added again and saved, and closed before the note went.
        let mut again = MetaStore::load(&engine.session_dir);
        again.insert(&id, TorrentMeta { added_at: 8, ..Default::default() });
        again.save().unwrap();
        assert!(!note.exists());
        std::fs::write(&note, b"").unwrap();
        assert!(MetaStore::load(&engine.session_dir).contains(&id));
        assert!(!note.exists());
    });
}

#[test]
fn backup_download_admission_never_refreshes_a_waiting_link() {
    let base = std::env::temp_dir().join(format!("maglev-backup-link-{}-{}", std::process::id(), now_ms()));
    let sess = base.join("session");
    let dl = base.join("dl");
    std::fs::create_dir_all(&sess).unwrap();
    std::fs::create_dir_all(&dl).unwrap();
    let previous = "dl_0123456789ab";
    let waiting = serde_json::json!({"version":1, "downloads":[{
        "id":previous, "url":"https://files.example/file", "folder":dl,
        "state":"NeedsLink", "needs_login":true, "resume_paused":true
    }]});
    std::fs::write(sess.join("maglev-downloads.json"), waiting.to_string()).unwrap();
    let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
    let engine = MaglevEngine::new(cfg, sess.to_str().unwrap(), dl.to_str().unwrap()).unwrap();
    engine.tick_task.lock().take().unwrap().abort();
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let incoming = "https://files.example/file?id=2";
    assert!(engine.add_download(incoming, r#"{"paused":true}"#).unwrap().refresh_link);
    let options = r#"{"paused":true,"restore_from_backup":true}"#;
    match engine.add_download(incoming, options) {
        Err(e) => {
            assert_eq!(e.code, ErrorCode::Duplicate);
            assert_eq!(e.id.as_deref(), Some(previous));
        }
        Ok(_) => panic!("restore admitted a link for an existing download"),
    }
    for paused in [true, false] {
        let options = serde_json::json!({"paused": paused, "skip_waiting_link_refresh": true});
        let error = engine.add_download(incoming, &options.to_string()).unwrap_err();
        assert_eq!(error.code, ErrorCode::Duplicate);
        assert_eq!(error.id.as_deref(), Some(previous));
    }
    assert!(engine.downloads.is_needs_link(previous));

    let incoming = "https://files.example/another";
    let added = engine.add_download(incoming, options).unwrap();
    assert!(!added.refresh_link);
    let token = added.id.strip_prefix("dl_").unwrap();
    assert_eq!(token.len(), 32);
    assert!(token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    engine.remove_download_instance(&added.id, false, added.transfer_instance.as_deref().unwrap(), false, false, &SavedElsewhere::new()).unwrap();
    let readded = engine.add_download(incoming, options).unwrap();
    assert_ne!(added.id, readded.id);
    assert_eq!(engine.resume_download(&added.id).unwrap_err().code, ErrorCode::NotFound);
    assert!(engine.downloads.snapshots().iter().any(|row| {
        row["id"].as_str() == Some(readded.id.as_str()) && row["state"] == "paused"
    }));

    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(base);
}

#[test]
fn transfer_instance_torrent_readd_rejects_the_original_confirmation() {
    admission_fixture("instance-readd", |engine, resolved| {
        let id = &resolved.info_hash;
        let pending = local_pending(engine);
        let add = || {
            engine.add_torrent(&pending.source, r#"{"paused":true}"#).unwrap().transfer_instance.unwrap()
        };
        let original = add();
        assert_eq!(engine.detail(id).unwrap().snapshot.transfer_instance.as_deref(), Some(original.as_str()));
        assert_eq!(MetaStore::load(&engine.session_dir).get(id).unwrap().transfer_instance.as_deref(), Some(original.as_str()));
        engine.delete_instance(id, false, &original, false, &SavedElsewhere::new()).unwrap();
        let current = add();
        assert_ne!(original, current);
        assert_eq!(engine.delete_instance(id, true, &original, false, &SavedElsewhere::new()).unwrap_err().code, ErrorCode::StaleTransfer);
        assert_eq!(engine.detail(id).unwrap().snapshot.transfer_instance.as_deref(), Some(current.as_str()));
        engine.delete_instance(id, false, &current, false, &SavedElsewhere::new()).unwrap();
    });
}

#[test]
fn transfer_instance_notice_refuses_native_completion_before_metadata_observes_it() {
    let (engine, base, id, handle) = finished_torrent("instance-native-finish");
    engine.tick_task.lock().take().map(|tick| tick.abort());
    assert!(real_finished(&handle, &handle.stats()));
    engine.meta.lock().get_mut(&id).unwrap().timing.finished_at = 0;
    let original = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    assert_eq!(engine.delete_instance(&id, false, &original, true, &SavedElsewhere::new()).unwrap_err().code, ErrorCode::NotActive);
    assert_eq!(engine.detail(&id).unwrap().snapshot.transfer_instance.as_deref(), Some(original.as_str()));
    engine.shutdown().unwrap();
    drop(handle);
    drop(engine);
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn transfer_instance_revocation_survives_a_crash_before_metadata_checkpoint() {
    admission_fixture("instance-marker", |engine, resolved| {
        let id = &resolved.info_hash;
        let pending = local_pending(engine);
        let first = engine.add_torrent(&pending.source, r#"{"paused":true}"#).unwrap().transfer_instance.unwrap();
        let _pending = engine.meta.lock().stage_revocation(id).unwrap().unwrap();
        engine.meta.lock().save().unwrap();
        let mut restored = MetaStore::load(&engine.session_dir);
        assert!(restored.get(id).unwrap().transfer_instance.is_none());
        restored.assign_instances([id.clone()]);
        let replacement = restored.get(id).unwrap().transfer_instance.as_ref().unwrap();
        assert_ne!(replacement, &first);
        assert_eq!(MetaStore::load(&engine.session_dir).get(id).unwrap().transfer_instance.as_ref(), Some(replacement));
    });
}

#[cfg(unix)]
#[test]
fn transfer_instance_torrent_reports_partial_when_an_unlink_fails() {
    use std::os::unix::fs::PermissionsExt;

    let (engine, base, id, handle) = finished_torrent("instance-partial");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let folder = handle.output_folder();
    let original = std::fs::metadata(folder).unwrap().permissions();
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o500)).unwrap();
    let result = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new());
    std::fs::set_permissions(folder, original).unwrap();

    assert_eq!(result.unwrap()["files_unconfirmed"], true);
    assert_eq!(std::fs::read(folder.join("a.bin")).unwrap(), vec![1; 16_384]);
    assert!(!engine.owns_handle(&handle));
    assert!(!engine.meta.lock().contains(&id));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn whole_delete_preserves_the_preexisting_output_folder() {
    let (engine, base, id, handle) = finished_torrent("preserve-output-folder");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let folder = handle.output_folder();
    assert_eq!(folder, base.join("dl").join("Show"));

    let result = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap();
    assert_ne!(result["files_unconfirmed"], true);
    assert!(!engine.owns_handle(&handle));
    assert!(std::fs::read_dir(folder).unwrap().next().is_none());

    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn whole_delete_refuses_directory_replacement() {
    admission_fixture("instance-partial", |engine, resolved| {
        let id = &resolved.info_hash;
        let pending = local_pending(engine);
        let added = engine.add_torrent(&pending.source, r#"{"paused":true}"#).unwrap();
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
        let payload = handle.output_folder().join("a.bin");
        if payload.is_file() {
            std::fs::remove_file(&payload).unwrap();
        }
        std::fs::create_dir(&payload).unwrap();
        let instance = added.transfer_instance.as_deref().unwrap();
        let error = engine.delete_instance(id, true, instance, false, &SavedElsewhere::new()).unwrap_err();
        assert_eq!(error.code, ErrorCode::StaleTransfer);
        assert!(payload.is_dir());
        assert!(engine.owns_handle(&handle));
        assert!(session_row_saved(engine, id));
        engine.delete_instance(id, false, instance, false, &SavedElsewhere::new()).unwrap();
        assert!(payload.is_dir());
    });
}

fn confirm_file_removal(
    engine: &MaglevEngine, id: &str, files: serde_json::Value, instance: &str,
) -> Result<serde_json::Value, EngineError> {
    engine.remove_files(id, &files.to_string(), instance, &SavedElsewhere::new())
}

/// Only the engine creates the two descendants of user and the directory beside it.
fn check_nested_torrent_pruning(name: &str, whole: bool) {
    let (engine, base) = debrid_test_engine(name);
    let folder = base.join("dl/Show");
    let user = folder.join("user");
    std::fs::create_dir_all(&user).unwrap();
    assert!(!user.join("owned").try_exists().unwrap());
    assert!(!folder.join("keep").try_exists().unwrap());

    let mut torrent = b"d4:infod5:filesld6:lengthi16384e4:pathl4:user5:owned4:deep5:a.binee\
        d6:lengthi16384e4:pathl4:keep5:b.bineed6:lengthi16384e4:pathl8:stay.bineee\
        4:name4:Show12:piece lengthi16384e6:pieces60:".to_vec();
    for byte in 1..=3 {
        torrent.extend_from_slice(&sha1_of(&vec![byte; 16_384]));
    }
    torrent.extend_from_slice(b"ee");
    let source = base.join("nested.torrent");
    std::fs::write(&source, torrent).unwrap();
    let added = engine.add_torrent(&source.to_string_lossy(), r#"{"sort":false,"paused":true}"#).unwrap();
    let (_, hash) = MaglevEngine::parse_id(&added.id).unwrap();
    let h = wait_added(&engine, hash).expect("nested torrent added");
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(h.output_folder(), folder.as_path());
    let a = user.join("owned/deep/a.bin");
    let b = folder.join("keep/b.bin");
    let stay = folder.join("stay.bin");
    assert!(a.is_file() && b.is_file() && stay.is_file());
    let retained = std::fs::read(&stay).unwrap();
    let sibling = folder.join("keep/personal.txt");
    std::fs::write(&sibling, b"mine").unwrap();

    let instance = engine.detail(&added.id).unwrap().snapshot.transfer_instance.unwrap();
    if whole {
        let result = engine.delete_instance(&added.id, true, &instance, false, &SavedElsewhere::new()).unwrap();
        assert_eq!(result["files_unconfirmed"], false);
        assert!(!stay.try_exists().unwrap());
    } else {
        confirm_file_removal(&engine, &added.id, serde_json::json!([
            {"index": 0, "path": "user/owned/deep/a.bin"},
            {"index": 1, "path": "keep/b.bin"}
        ]), &instance).unwrap();
        assert_eq!(h.only_files().unwrap(), vec![2]);
        assert_eq!(std::fs::read(&stay).unwrap(), retained);
    }
    assert!(!a.try_exists().unwrap() && !b.try_exists().unwrap());
    assert_eq!(std::fs::read(sibling).unwrap(), b"mine");
    assert!(user.is_dir(), "pre-existing user directory was removed");
    let leftovers: Vec<_> = ["owned/deep", "owned"].into_iter()
        .filter(|path| user.join(path).try_exists().unwrap()).collect();
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
    assert!(leftovers.is_empty(), "empty engine-created directories left under user: {leftovers:?}");
}

#[test]
fn whole_torrent_removal_prunes_only_empty_engine_directories() {
    check_nested_torrent_pruning("whole-nested-prune", true);
}

#[test]
fn selected_torrent_removal_prunes_only_empty_engine_directories() {
    check_nested_torrent_pruning("selected-nested-prune", false);
}

#[test]
fn selected_file_removal_refuses_the_replacement_before_deleting_bytes() {
    admission_fixture("selected-files-replaced", |engine, resolved| {
        let id = &resolved.info_hash;
        let source = local_pending(engine).source;
        let add = || engine.add_torrent(&source, r#"{"paused":true}"#).unwrap().transfer_instance.unwrap();
        let first = add();
        engine.delete_instance(id, false, &first, false, &SavedElsewhere::new()).unwrap();
        let second = add();
        assert_ne!(first, second);
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let h = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
        let file = h.output_folder().join("a.bin");
        std::fs::write(&file, b"replacement payload").unwrap();
        let selected = serde_json::json!([{ "index": 0, "path": "a.bin" }]);

        let err = confirm_file_removal(engine, id, selected.clone(), &first).unwrap_err();
        assert_eq!(err.code, ErrorCode::StaleTransfer);
        assert_eq!(std::fs::read(&file).unwrap(), b"replacement payload");
        let edited = confirm_file_removal(engine, id, selected, &second).unwrap_err();
        assert_eq!(edited.code, ErrorCode::StaleTransfer);
        assert_eq!(std::fs::read(&file).unwrap(), b"replacement payload");
    });
}

#[test]
fn selected_file_removal_rejects_a_stale_index_without_removing_the_valid_subset() {
    let (engine, base, id, h) = finished_torrent("selected-files-stale-index");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let before = h.only_files();
    let selected = serde_json::json!([
        { "index": 0, "path": "a.bin" },
        { "index": 1, "path": "c.bin" },
    ]);
    let err = confirm_file_removal(&engine, &id, selected, &instance).unwrap_err();
    assert_eq!(err.code, ErrorCode::StaleTransfer);
    assert_eq!(h.only_files(), before);
    assert_eq!(std::fs::read(h.output_folder().join("a.bin")).unwrap(), vec![1; 16_384]);
    assert_eq!(std::fs::read(h.output_folder().join("b.bin")).unwrap(), vec![2; 16_384]);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn selected_file_removal_stop_requires_confirmed_absent_files() {
    let (engine, base, id, h) = finished_torrent("selected-files-stop");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let selected = serde_json::json!({
        "transferInstance": instance,
        "files": [{ "index": 0, "path": "a.bin" }],
    }).to_string();
    let file = h.output_folder().join("a.bin");
    let err = engine.resolve_files_checked(&id, "stop", "[0]", "", &selected, &SavedElsewhere::new()).unwrap_err();
    assert_eq!(err.code, ErrorCode::StaleTransfer);
    assert_eq!(std::fs::read(&file).unwrap(), vec![1; 16_384]);

    let alias = base.join("original-a.bin");
    std::fs::hard_link(&file, &alias).unwrap();
    std::fs::remove_file(&file).unwrap();
    assert_eq!(engine.resolve_files_checked(&id, "stop", "[0]", "", "null", &SavedElsewhere::new()).unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(engine.resolve_files_checked(&id, "stop", "[1]", "", &selected, &SavedElsewhere::new()).unwrap_err().code, ErrorCode::StaleTransfer);
    engine.resolve_files_checked(&id, "stop", "[0]", "", &selected, &SavedElsewhere::new()).unwrap();
    assert!(!h.only_files().unwrap().contains(&0));
    assert!(h.output_folder().join("b.bin").exists());
    assert_eq!(std::fs::read(alias).unwrap(), vec![1; 16_384]);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

fn changed_selected_file_keeps_entire_batch(
    name: &str, change: impl FnOnce(&std::path::Path, &std::path::Path),
) {
    let (engine, base, id, h) = finished_torrent(name);
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let before = h.only_files();
    let unchanged = h.output_folder().join("a.bin");
    let changed = h.output_folder().join("b.bin");
    let archived = base.join("archived-b.bin");
    change(&changed, &archived);
    let selected = serde_json::json!([
        { "index": 0, "path": "a.bin" },
        { "index": 1, "path": "b.bin" },
    ]);

    let result = confirm_file_removal(&engine, &id, selected, &instance);
    let intact = |path, byte| std::fs::read(path).is_ok_and(|bytes| bytes == vec![byte; 16_384]);
    assert_eq!(
        (intact(&unchanged, 1), intact(&changed, 9), !archived.exists() || intact(&archived, 2)),
        (true, true, true),
        "{result:?}",
    );
    assert_eq!(result.unwrap_err().code, ErrorCode::StaleTransfer);
    assert_eq!(h.only_files(), before);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn selected_file_removal_bytes_renamed_original_keeps_entire_batch() {
    changed_selected_file_keeps_entire_batch("selected-files-renamed-original", |path, archived| {
        std::fs::rename(path, archived).unwrap();
        std::fs::write(path, vec![9; 16_384]).unwrap();
    });
}

#[test]
fn selected_file_removal_bytes_same_length_edit_keeps_entire_batch() {
    changed_selected_file_keeps_entire_batch("selected-files-edited-bytes", |path, _| {
        let modified = std::fs::metadata(path).unwrap().modified().unwrap();
        std::fs::write(path, vec![9; 16_384]).unwrap();
        std::fs::File::open(path).unwrap().set_modified(modified).unwrap();
    });
}


#[test]
fn selected_file_removal_bytes_unchanged_payload_is_unlinked() {
    let (engine, base, id, h) = finished_torrent("selected-files-unchanged-payload");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let file = h.output_folder().join("a.bin");
    let open_before_removal = std::fs::File::open(&file).unwrap();
    let selected = serde_json::json!([{ "index": 0, "path": "a.bin" }]);
    assert_eq!(
        confirm_file_removal(&engine, &id, selected, &instance).unwrap()["freed_bytes"],
        16_384,
    );
    assert!(!file.exists());
    assert_eq!(open_before_removal.metadata().unwrap().len(), 0);
    assert!(!h.only_files().unwrap().contains(&0));
    assert!(h.output_folder().join("b.bin").is_file());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[cfg(unix)]
#[test]
fn whole_delete_preserves_foreign_file_at_skipped_path() {
    let (engine, base, id, h) = finished_torrent("whole-remove-skipped-foreign");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    engine.set_included_files(&id, "[0,2]").unwrap();
    let skipped = h.output_folder().join("b.bin");
    std::fs::remove_file(&skipped).unwrap();
    std::fs::write(&skipped, b"unrelated contents").unwrap();

    let result = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap();
    assert_eq!(result["files_unconfirmed"], false);
    assert_eq!(std::fs::read(&skipped).unwrap(), b"unrelated contents");
    assert!(!h.output_folder().join("a.bin").exists());
    assert!(!h.output_folder().join("c.bin").exists());
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[cfg(unix)]
#[test]
fn selected_file_unlink_failure_keeps_selection_and_progress() {
    use std::os::unix::fs::PermissionsExt;

    let (engine, base, id, h) = finished_torrent("selected-remove-denied");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let before = h.only_files();
    let progress = h.stats().file_progress;
    let folder = h.output_folder();
    let original = std::fs::metadata(folder).unwrap().permissions();
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o500)).unwrap();
    let result = confirm_file_removal(
        &engine, &id, serde_json::json!([{ "index": 0, "path": "a.bin" }]), &instance,
    );
    std::fs::set_permissions(folder, original).unwrap();

    assert!(result.is_err());
    assert_eq!(h.only_files(), before);
    assert_eq!(h.stats().file_progress, progress);
    assert_eq!(std::fs::read(folder.join("a.bin")).unwrap(), vec![1; 16_384]);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[cfg(unix)]
#[test]
fn whole_delete_refuses_changed_selected_file_before_revoking_instance() {
    let (engine, base, id, h) = finished_torrent("whole-remove-edited");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let path = h.output_folder().join("b.bin");
    std::fs::write(&path, vec![9; 16_384]).unwrap();

    let error = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap_err();
    assert_eq!(error.code, ErrorCode::StaleTransfer);
    assert_eq!(engine.detail(&id).unwrap().snapshot.transfer_instance.as_deref(), Some(instance.as_str()));
    assert_eq!(std::fs::read(&path).unwrap(), vec![9; 16_384]);
    assert_eq!(std::fs::read(h.output_folder().join("a.bin")).unwrap(), vec![1; 16_384]);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

/// Android's media scanner gives every finished file in a shared folder a new change time. The bytes and their date stay.
#[cfg(unix)]
#[test]
fn whole_delete_goes_on_after_the_media_scanner_touched_a_file() {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let (engine, base, id, h) = finished_torrent("whole-remove-scanned");
    let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
    let path = h.output_folder().join("b.bin");
    let before = std::fs::metadata(&path).unwrap();
    let scanned = (0..1000).any(|_| {
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let now = std::fs::metadata(&path).unwrap();
        let moved = (now.ctime(), now.ctime_nsec()) != (before.ctime(), before.ctime_nsec());
        if !moved {
            std::thread::sleep(Duration::from_millis(5));
        }
        moved
    });
    assert!(scanned, "the change time did not move");
    assert_eq!(std::fs::metadata(&path).unwrap().modified().unwrap(), before.modified().unwrap());

    let result = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap();
    assert_eq!(result["files_unconfirmed"], false);
    for name in ["a.bin", "b.bin", "c.bin"] {
        assert!(!h.output_folder().join(name).exists(), "{name}");
    }
    assert!(!engine.meta.lock().contains(&id));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

/// Moves only the change time of the first path. The second gets other bytes of the same length, and its old date back.
#[cfg(unix)]
fn touch_and_edit(touched: &std::path::Path, edited: Option<&std::path::Path>) {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let changed = |path: &std::path::Path| std::fs::metadata(path).map(|m| (m.ctime(), m.ctime_nsec())).unwrap();
    let before = [Some(touched), edited].map(|path| path.map(changed));
    if let Some(path) = edited {
        let date = std::fs::metadata(path).unwrap().modified().unwrap();
        std::fs::write(path, vec![9; 16_384]).unwrap();
        std::fs::File::options().write(true).open(path).unwrap().set_modified(date).unwrap();
    }
    // The clock of a file system can tick slowly.
    for (path, before) in [Some(touched), edited].into_iter().zip(before) {
        let Some(path) = path else { continue };
        while Some(changed(path)) == before {
            std::thread::sleep(Duration::from_millis(2));
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
    }
}

#[cfg(unix)]
#[test]
fn a_batch_goes_when_only_change_times_moved() {
    for whole in [false, true] {
        let (engine, base, id, h) = finished_torrent(if whole { "touched-batch-whole" } else { "touched-batch-selected" });
        let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
        let [a, b, c] = ["a.bin", "b.bin", "c.bin"].map(|name| h.output_folder().join(name));
        touch_and_edit(&a, None);
        touch_and_edit(&b, None);
        if whole {
            // What Kotlin asks before it takes its locks. The removal then has nothing left to read.
            assert_eq!(h.files_to_prove(None, &HashSet::new()).unwrap(), [0, 1]);
            engine.prove_files(&id, "null", &instance, &SavedElsewhere::new()).unwrap();
            assert!(h.files_to_prove(None, &HashSet::new()).unwrap().is_empty());
            let result = engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap();
            assert_eq!(result["files_unconfirmed"], false);
        } else {
            let selected = serde_json::json!([{ "index": 0, "path": "a.bin" }, { "index": 1, "path": "b.bin" }]);
            confirm_file_removal(&engine, &id, selected, &instance).unwrap();
        }
        assert!(!a.exists() && !b.exists());
        assert_eq!(c.exists(), !whole);
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
    }
}

#[cfg(unix)]
#[test]
fn an_edit_that_keeps_length_and_date_keeps_the_whole_batch() {
    for whole in [false, true] {
        let (engine, base, id, h) = finished_torrent(if whole { "dated-edit-whole" } else { "dated-edit-selected" });
        let instance = engine.detail(&id).unwrap().snapshot.transfer_instance.unwrap();
        let before = h.only_files();
        let files = ["a.bin", "b.bin", "c.bin"].map(|name| h.output_folder().join(name));
        // The first file alone would be proved, and has to stay all the same.
        touch_and_edit(&files[0], Some(&files[1]));
        let selected = serde_json::json!([{ "index": 0, "path": "a.bin" }, { "index": 1, "path": "b.bin" }]);
        let asked = if whole { "null".to_owned() } else { selected.to_string() };
        let early = engine.prove_files(&id, &asked, &instance, &SavedElsewhere::new()).unwrap_err();
        assert_eq!(early.code, ErrorCode::StaleTransfer);
        let error = if whole {
            engine.delete_instance(&id, true, &instance, false, &SavedElsewhere::new()).unwrap_err()
        } else {
            confirm_file_removal(&engine, &id, selected, &instance).unwrap_err()
        };
        assert_eq!(error.code, ErrorCode::StaleTransfer);
        for (path, byte) in files.iter().zip([1, 9, 3]) {
            assert_eq!(std::fs::read(path).unwrap(), vec![byte; 16_384]);
        }
        assert_eq!(h.only_files(), before);
        assert_eq!(engine.detail(&id).unwrap().snapshot.transfer_instance.as_deref(), Some(instance.as_str()));
        engine.shutdown().unwrap();
        std::fs::remove_dir_all(base).unwrap();
    }
}

#[cfg(unix)]
#[test]
fn selected_file_unlink_failure_commits_only_the_removed_prefix() {
    use std::os::unix::fs::PermissionsExt;

    let (engine, base) = debrid_test_engine("selected-partial-denied");
    let folder = base.join("dl/Show");
    let denied = folder.join("locked");
    std::fs::create_dir_all(&denied).unwrap();
    let pieces: [Vec<u8>; 3] = std::array::from_fn(|n| vec![n as u8 + 1; 16_384]);
    for (name, bytes) in ["a.bin", "locked/b.bin", "c.bin"].iter().zip(&pieces) {
        std::fs::write(folder.join(name), bytes).unwrap();
    }
    let mut torrent = three_file_torrent(&pieces);
    let offset = torrent.windows(7).position(|window| window == b"5:b.bin").unwrap();
    torrent.splice(offset..offset, b"6:locked".iter().copied());
    let source = base.join("partial.torrent");
    std::fs::write(&source, torrent).unwrap();
    let added = engine.add_torrent(&source.to_string_lossy(), r#"{"sort":false,"paused":true}"#).unwrap();
    let (_, hash) = MaglevEngine::parse_id(&added.id).unwrap();
    let h = wait_added(&engine, hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(h.stats().file_progress, vec![16_384; 3]);
    let instance = engine.detail(&added.id).unwrap().snapshot.transfer_instance.unwrap();
    let permissions = std::fs::metadata(&denied).unwrap().permissions();
    std::fs::set_permissions(&denied, std::fs::Permissions::from_mode(0o500)).unwrap();
    let result = confirm_file_removal(&engine, &added.id, serde_json::json!([
        {"index": 2, "path": "c.bin"},
        {"index": 1, "path": "locked/b.bin"},
        {"index": 0, "path": "a.bin"}
    ]), &instance);
    std::fs::set_permissions(&denied, permissions).unwrap();

    assert!(result.is_err());
    assert!(!folder.join("a.bin").exists());
    assert_eq!(std::fs::read(denied.join("b.bin")).unwrap(), pieces[1]);
    assert_eq!(std::fs::read(folder.join("c.bin")).unwrap(), pieces[2]);
    let mut included = h.only_files().unwrap();
    included.sort_unstable();
    assert_eq!(included, [1, 2]);
    assert_eq!(h.stats().file_progress, [0, 16_384, 16_384]);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn persisted_torrent_identity_is_not_restore_authority() {
    let path = std::env::temp_dir().join(format!("maglev-authority-{}-{}", std::process::id(), now_ms()));
    let mut meta = MetaStore::load(&path);
    meta.insert("synthetic", TorrentMeta { backup_actions_armed: true, ..Default::default() });
    meta.save().unwrap();
    let row = meta.get("synthetic").unwrap();
    assert!(row.backup_actions_armed);
    assert!(row.backup_instance_id.is_some());
    let reopened = MetaStore::load(&path);
    let saved = reopened.get("synthetic").unwrap();
    assert_eq!(saved.backup_instance_id, row.backup_instance_id);
    assert!(!saved.backup_actions_armed);
    std::fs::remove_dir_all(path).unwrap();
}

#[test]
fn failed_manual_pause_checkpoint_cannot_restore_torrent_authority() {
    admission_fixture("pause-receipt-checkpoint", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        let added = engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let token = added.backup_instance_id.unwrap();
        let handle = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
        assert!(engine.meta.lock().get(id).unwrap().backup_actions_armed);

        // Leave the prior snapshot intact while forcing the metadata rename to fail.
        let path = engine.session_dir.join(crate::meta::META_FILE);
        let previous = path.with_extension("armed");
        std::fs::rename(&path, &previous).unwrap();
        std::fs::create_dir(&path).unwrap();
        let _ = engine.pause_by_hand(id);
        assert!(engine.meta.lock().is_dirty());
        assert!(handle.is_paused());
        assert!(!engine.meta.lock().get(id).unwrap().backup_actions_armed);
        assert_eq!(engine.resume_restored(id, &token, false).unwrap_err().code, ErrorCode::NotFound);
        assert_eq!(engine.recheck_restored(id, &token).unwrap_err().code, ErrorCode::NotFound);
        std::fs::remove_dir(&path).unwrap();
        std::fs::rename(previous, path).unwrap();

        let reopened = MetaStore::load(&engine.session_dir);
        let row = reopened.get(id).unwrap();
        assert_eq!(row.backup_instance_id.as_deref(), Some(token.as_str()));
        assert!(!row.backup_actions_armed);
        engine.meta.lock().update(id, |current| *current = row.clone());
        assert_eq!(engine.resume_restored(id, &token, false).unwrap_err().code, ErrorCode::NotFound);
        assert_eq!(engine.recheck_restored(id, &token).unwrap_err().code, ErrorCode::NotFound);
        engine.pause_by_hand(id).unwrap();
        let saved = MetaStore::load(&engine.session_dir);
        assert_eq!(saved.get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        assert!(!saved.get(id).unwrap().backup_actions_armed);
    });
}

mod runtime;
// The access to a torrent's folder is taken away and given back, with Maglev running and across a restart. The torrent
// waits, names the access and goes on by itself. A card that is back with a closed folder is told apart from one that is out.
#[test]
fn a_torrent_waits_for_the_access_to_its_folder() {
    let (engine, base, id, h) = finished_torrent("access-off");
    let folder = h.output_folder().to_path_buf();
    let shared = crate::folder_access::tests::Shared::new(&folder);
    let row = |engine: &Arc<MaglevEngine>| {
        let list = engine.list().unwrap();
        list["torrents"].as_array().unwrap().iter().find(|r| r["id"] == id.as_str()).unwrap().clone()
    };
    if shared.close() {
        engine.set_health(&id, HEALTH_STORAGE_UNAVAILABLE).unwrap();
        assert!(row(&engine)["error"].is_null(), "a card that is out has no error");
        engine.set_health(&id, "").unwrap();
        let held = row(&engine);
        assert_eq!(held["health"], HEALTH_STORAGE_UNAVAILABLE);
        assert_eq!(held["error"]["code"], "ALL_FILES_ACCESS_OFF");
        assert_ne!(held["state"], "ERROR");
        // Resume after a pause of yours gives it back to the wait.
        engine.pause(&id).unwrap();
        assert_eq!(engine.resume(&id).unwrap_err().code, ErrorCode::AllFilesAccessOff);
        assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(HEALTH_STORAGE_UNAVAILABLE));
        shared.open();
        engine.set_health(&id, "").unwrap();
        assert!(row(&engine)["health"].is_null() && row(&engine)["error"].is_null());

        shared.close();
        drop(h);
        engine.shutdown().unwrap();
        drop(engine);
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, base.join("session").to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
        assert_eq!(row(&engine)["error"]["code"], "ALL_FILES_ACCESS_OFF", "held before its files are opened");
        shared.open();
        engine.set_health(&id, "").unwrap();
        assert!(row(&engine)["health"].is_null() && row(&engine)["error"].is_null());
        assert_eq!(std::fs::read(folder.join("a.bin")).unwrap(), vec![1u8; 16_384]);
        engine.shutdown().unwrap();
    } else {
        engine.shutdown().unwrap();
    }
    drop(shared);
    let _ = std::fs::remove_dir_all(&base);
}

/// Runs ticks until the row says what `f` waits for.
fn until_row(engine: &Arc<MaglevEngine>, id: &str, what: &str, f: impl Fn(&serde_json::Value) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let list = engine.list().unwrap();
        let row = list["torrents"].as_array().unwrap().iter().find(|r| r["id"] == id).cloned().unwrap_or_default();
        if f(&row) {
            return;
        }
        assert!(Instant::now() < deadline, "{what}: {row}");
        let _ = engine.run(OP_TIMEOUT, engine.tick());
        std::thread::sleep(Duration::from_millis(100));
    }
}

// Sent straight to a folder that Android keeps closed, a new torrent is taken in and waits. It does not fail.
#[test]
fn a_new_torrent_for_a_closed_folder_waits_for_the_access() {
    let (engine, base) = debrid_test_engine("access-new");
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let dl = base.join("closed");
    std::fs::create_dir_all(&dl).unwrap();
    let shared = crate::folder_access::tests::Shared::new(&dl);
    if shared.close() {
        let file = base.join("s.torrent");
        std::fs::write(&file, three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]))).unwrap();
        let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": false }).to_string();
        let id = engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
        until_row(&engine, &id, "waits", |r| r["error"]["code"] == "ALL_FILES_ACCESS_OFF" && r["state"] != "ERROR");
        assert!(std::fs::read_dir(&dl).unwrap().next().is_none());
        shared.open();
        engine.set_health(&id, "").unwrap();
        // Its files are made by the first bytes, and there is no peer to send any.
        until_row(&engine, &id, "goes on", |r| r["health"].is_null() && r["error"].is_null() && r["state"] == "DOWNLOADING");

        // librqbit makes an empty file with the add itself, and still the torrent waits like the others.
        shared.close();
        let file = base.join("empty.torrent");
        let mut bytes = b"d4:infod5:filesld6:lengthi0e4:pathl5:e.bineed6:lengthi16384e4:pathl5:f.bineee4:name5:Empty12:piece lengthi16384e6:pieces20:".to_vec();
        bytes.extend_from_slice(&sha1_of(&[7; 16_384]));
        bytes.extend_from_slice(b"ee");
        std::fs::write(&file, bytes).unwrap();
        let id = engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
        until_row(&engine, &id, "waits too", |r| r["error"]["code"] == "ALL_FILES_ACCESS_OFF" && r["state"] == "PAUSED" && r["name"] == "Empty");
        engine.set_health(&id, "").unwrap();
        until_row(&engine, &id, "still waits", |r| r["health"] == HEALTH_STORAGE_UNAVAILABLE);
        shared.open();
        engine.set_health(&id, "").unwrap();
        until_row(&engine, &id, "goes on too", |r| r["health"].is_null() && r["error"].is_null() && r["state"] == "DOWNLOADING");
        assert!(dl.join("Empty/e.bin").is_file());
    }
    engine.shutdown().unwrap();
    drop(shared);
    let _ = std::fs::remove_dir_all(&base);
}

// The wait must not change what an add does: the type folder is chosen, and a file that is there by then is asked about.
#[test]
fn a_torrent_that_waited_is_sorted_and_asks_about_files_like_any_other() {
    let (engine, base) = debrid_test_engine("access-sorted");
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let dl = base.join("closed");
    std::fs::create_dir_all(&dl).unwrap();
    let shared = crate::folder_access::tests::Shared::new(&dl);
    if shared.close() {
        let opts = serde_json::json!({ "output_folder": dl.to_string_lossy(), "sort": true, "category": "videos" }).to_string();
        let add = |n: u8| {
            let file = base.join(format!("{n}.torrent"));
            std::fs::write(&file, three_file_torrent(&std::array::from_fn(|i| vec![n + i as u8; 16_384]))).unwrap();
            let id = engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id;
            until_row(&engine, &id, "waits", |r| r["error"]["code"] == "ALL_FILES_ACCESS_OFF" && r["state"] == "PAUSED");
            id
        };
        let (first, second) = (add(1), add(11));
        shared.open();
        engine.set_health(&first, "").unwrap();
        until_row(&engine, &first, "goes on", |r| r["health"].is_null() && r["state"] == "DOWNLOADING");
        let (_, hash) = MaglevEngine::parse_id(&first).unwrap();
        let folder = engine.find(hash).unwrap().output_folder().to_path_buf();
        assert!(folder.ends_with("Show") && folder.parent() != Some(dl.as_path()), "sorted: {}", folder.display());
        engine.delete(&first, true).unwrap();

        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("b.bin"), vec![99u8; 20_000]).unwrap();
        engine.set_health(&second, "").unwrap();
        until_row(&engine, &second, "asks", |r| r["health"] == HEALTH_FILES_FOREIGN || r["health"] == HEALTH_FILES_MISMATCH);
        assert_eq!(std::fs::read(folder.join("b.bin")).unwrap(), vec![99u8; 20_000]);
    }
    engine.shutdown().unwrap();
    drop(shared);
    let _ = std::fs::remove_dir_all(&base);
}

// Another app can write at a torrent's names while its folder is closed for Maglev. The torrent asks before it writes there.
#[test]
fn a_file_changed_while_the_folder_was_closed_is_asked_about() {
    let (engine, base) = debrid_test_engine("access-turned-up");
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let file = base.join("s.torrent");
    std::fs::write(&file, three_file_torrent(&std::array::from_fn(|n| vec![n as u8 + 1; 16_384]))).unwrap();
    let id = engine.add_torrent(&file.to_string_lossy(), r#"{"sort":false}"#).unwrap().id;
    until_row(&engine, &id, "runs", |r| r["state"] == "DOWNLOADING");
    let (_, hash) = MaglevEngine::parse_id(&id).unwrap();
    let theirs = engine.find(hash).unwrap().output_folder().join("b.bin");
    engine.set_health(&id, HEALTH_STORAGE_UNAVAILABLE).unwrap();
    std::thread::sleep(Duration::from_millis(50));
    std::fs::write(&theirs, vec![99u8; 16_384]).unwrap();
    engine.set_health(&id, "").unwrap();
    until_row(&engine, &id, "asks", |r| r["health"] == HEALTH_FILES_MISMATCH);
    assert_eq!(engine.meta.lock().get(&id).unwrap().mismatch, vec![1]);
    assert_eq!(std::fs::read(&theirs).unwrap(), vec![99u8; 16_384]);
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

// With the card out a torrent waits without an error, over a restart too, and a new one waits with it.
#[test]
fn a_torrent_waits_for_its_card() {
    returned_card("card-torrent", false);
}

#[test]
fn a_larger_member_on_a_returned_card_never_requests_all_files_access() {
    returned_card("card-oversized", true);
}

fn returned_card(name: &str, oversized: bool) {
    use std::os::unix::fs::PermissionsExt;
    let (engine, base) = debrid_test_engine(name);
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let (cards, sd) = (base.join("cards"), base.join("cards/SD"));
    let card = crate::folder_access::tests::Card::new(&sd);
    // Nothing can be made where a card was, as on a phone.
    let mode = |m: u32| std::fs::set_permissions(&cards, std::fs::Permissions::from_mode(m)).unwrap();
    std::fs::create_dir_all(sd.join("Show")).unwrap();
    for (n, name) in ["a.bin", "b.bin", "c.bin"].iter().enumerate() {
        std::fs::write(sd.join("Show").join(name), vec![n as u8 + 1; 16_384]).unwrap();
    }
    let opts = serde_json::json!({ "output_folder": sd.to_string_lossy(), "sort": false }).to_string();
    let add = |engine: &Arc<MaglevEngine>, n: u8| {
        let file = base.join(format!("{n}.torrent"));
        std::fs::write(&file, three_file_torrent(&std::array::from_fn(|i| vec![n + i as u8; 16_384]))).unwrap();
        engine.add_torrent(&file.to_string_lossy(), &opts).unwrap().id
    };
    let old = add(&engine, 1);
    until_row(&engine, &old, "whole", |r| r["progress_bytes"] == 49_152 && r["state"] != "CHECKING");
    engine.shutdown().unwrap();
    drop(engine);
    card.pull();
    mode(0o555);
    if std::fs::create_dir(&sd).is_err() {
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, base.join("session").to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
        engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
        let new = add(&engine, 11);
        for id in [&old, &new] {
            engine.set_health(id, "").unwrap();
            until_row(&engine, id, "waits for the card", |r| {
                r["health"] == HEALTH_STORAGE_UNAVAILABLE && r["error"].is_null() && r["state"] == "PAUSED"
            });
        }
        mode(0o755);
        card.put_back();
        if oversized {
            let file = sd.join("Show/a.bin");
            let other = vec![7u8; 16_385];
            std::fs::write(&file, &other).unwrap();
            let failure = engine.set_health(&old, "").unwrap_err();
            assert_eq!(failure.code, ErrorCode::Permission);
            assert!(failure.message.contains("bigger"));
            let row = engine.detail(&old).unwrap().snapshot;
            assert!(row.health.is_none());
            assert_eq!(row.error.unwrap().message, failure.message);
            assert_eq!(std::fs::read(&file).unwrap(), other);
            std::fs::write(&file, vec![1u8; 16_384]).unwrap();
            let (_, hash) = MaglevEngine::parse_id(&old).unwrap();
            engine.retry_saved(&old, hash, None).unwrap();
        } else {
            engine.set_health(&old, "").unwrap();
        }
        engine.set_health(&new, "").unwrap();
        until_row(&engine, &old, "has its files again", |r| r["health"].is_null() && r["error"].is_null() && r["progress_bytes"] == 49_152);
        // The new one has the same names, so it asks.
        until_row(&engine, &new, "goes on", |r| r["health"] != HEALTH_STORAGE_UNAVAILABLE && r["state"] != "ERROR");
        engine.shutdown().unwrap();
    }
    mode(0o755);
    drop(card);
    let _ = std::fs::remove_dir_all(&base);
}

// Android 11 doesn't open a file again that Maglev made while it had the access, in Download either.
#[test]
fn a_torrent_whose_own_files_are_refused_waits_for_the_access() {
    use std::os::unix::fs::PermissionsExt;
    let (engine, base, id, h) = finished_torrent("access-own-files");
    let own = h.output_folder().join("a.bin");
    drop(h);
    engine.shutdown().unwrap();
    drop(engine);
    let shared = crate::folder_access::tests::Shared::new(&base.join("dl"));
    let mode = |m: u32| std::fs::set_permissions(&own, std::fs::Permissions::from_mode(m)).unwrap();
    mode(0o444);
    if crate::folder_access::file_refused(&own) {
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let engine = MaglevEngine::new(cfg, base.join("session").to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
        engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
        let waits = |r: &serde_json::Value| r["error"]["code"] == "ALL_FILES_ACCESS_OFF" && r["state"] == "PAUSED" && r["name"] == "Show";
        until_row(&engine, &id, "waits under its name", waits);
        engine.set_health(&id, "").unwrap();
        until_row(&engine, &id, "still waits", waits);
        mode(0o644);
        engine.set_health(&id, "").unwrap();
        until_row(&engine, &id, "goes on", |r| r["health"].is_null() && r["error"].is_null() && r["progress_bytes"] == 49_152);
        engine.shutdown().unwrap();
    }
    mode(0o644);
    drop(shared);
    let _ = std::fs::remove_dir_all(&base);
}

// The scan, Remove with files, Delete files and Save .torrent in a closed folder: each is an answer, and nothing is lost.
#[test]
fn a_closed_folder_answers_the_scan_and_every_delete() {
    let (engine, base, id, h) = finished_torrent("access-calls");
    let folder = h.output_folder().to_path_buf();
    let shared = crate::folder_access::tests::Shared::new(&folder);
    std::fs::remove_file(folder.join("b.bin")).unwrap();
    if shared.close() {
        let code = |r: Result<(), EngineError>| r.unwrap_err().code;
        assert_eq!(code(engine.remove_unshared_files(&id, "[0]", &SavedElsewhere::new()).map(|_| ())), ErrorCode::AllFilesAccessOff);
        assert!(h.only_files().is_none_or(|o| o.contains(&0)), "a file that stays keeps its tick");
        assert_eq!(code(engine.export_torrent(&id, &folder.join("x.torrent").to_string_lossy()).map(|_| ())), ErrorCode::AllFilesAccessOff);
        assert_eq!(code(engine.delete(&id, true)), ErrorCode::AllFilesAccessOff);
        assert!(folder.join("a.bin").exists() && engine.meta.lock().contains(&id), "still there to be removed later");
        engine.scan_file_health_now().unwrap();
        until_row(&engine, &id, "waits", |r| r["health"] == HEALTH_STORAGE_UNAVAILABLE && r["error"]["code"] == "ALL_FILES_ACCESS_OFF");
        shared.open();
        // Only now can a file be told to be gone.
        engine.set_health(&id, "").unwrap();
        until_row(&engine, &id, "missing", |r| r["health"] == HEALTH_FILES_MISSING);
        drop(h);
        engine.delete(&id, true).unwrap();
        assert!(!folder.join("a.bin").exists());
    }
    engine.shutdown().unwrap();
    drop(shared);
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn off_lock_meta_save_does_not_block_list_or_meta_reads_and_shutdown_waits() {
    let (engine, base, id, _h) = finished_torrent("off-lock-meta-save");
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let entered_tx = Mutex::new(Some(entered_tx));
    let release_rx = Mutex::new(release_rx);
    *engine.before_meta_write.lock() = Some(Arc::new(move || {
        if let Some(tx) = entered_tx.lock().take() {
            let _ = tx.send(());
        }
        let _ = release_rx.lock().recv();
    }));

    engine.meta.lock().mark_dirty();
    let saver_engine = engine.clone();
    let saver = std::thread::spawn(move || saver_engine.save_meta());

    entered_rx.recv_timeout(Duration::from_secs(5)).expect("save_meta entered disk phase");

    // While save_meta is stalled on simulated slow disk I/O, meta reads, list(), and mutations must not block.
    let list_start = Instant::now();
    let list = engine.list().unwrap();
    let list_elapsed = list_start.elapsed();
    eprintln!("off_lock_meta_save: list() completed in {list_elapsed:?} while save_meta was blocked on disk");
    assert!(
        list["torrents"].as_array().is_some_and(|arr| arr.iter().any(|r| r["id"] == id)),
        "list() must still see the torrent while save_meta is flushing"
    );
    assert!(
        list_elapsed < Duration::from_millis(200),
        "list() should not wait on in-flight disk flush (took {list_elapsed:?})"
    );
    engine.meta.lock().update(&id, |m| m.queued = !m.queued);

    // Shutdown must wait for the in-flight save_meta to finish before writing its final checkpoint.
    let (shutdown_done_tx, shutdown_done_rx) = std::sync::mpsc::channel();
    let shutdown_engine = engine.clone();
    let shutdown_thread = std::thread::spawn(move || {
        shutdown_engine.shutdown().unwrap();
        let _ = shutdown_done_tx.send(());
    });
    assert!(
        shutdown_done_rx.recv_timeout(Duration::from_millis(80)).is_err(),
        "shutdown() must wait for in-flight save_meta()"
    );

    *engine.before_meta_write.lock() = None;
    release_tx.send(()).unwrap();
    saver.join().unwrap();
    shutdown_done_rx.recv_timeout(Duration::from_secs(10)).expect("shutdown completed after save released");
    shutdown_thread.join().unwrap();

    // A late save_meta on the shut-down engine must not overwrite the next session's file.
    let meta_path = base.join("session").join(crate::meta::META_FILE);
    std::fs::write(&meta_path, b"next-session").unwrap();
    engine.save_meta();
    assert_eq!(std::fs::read(&meta_path).unwrap(), b"next-session");
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn off_lock_filehealth_save_does_not_block_reads_or_tick() {
    let (engine, base, id, _h) = finished_torrent("off-lock-filehealth-save");
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let entered_tx = Mutex::new(Some(entered_tx));
    let release_rx = Mutex::new(release_rx);
    *engine.before_filehealth_write.lock() = Some(Arc::new(move || {
        if let Some(tx) = entered_tx.lock().take() {
            let _ = tx.send(());
        }
        let _ = release_rx.lock().recv();
    }));

    let mut stamps = BTreeMap::new();
    stamps.insert(0u32, FileStamp { size: 16_384, mtime_ms: 123_456 });
    let saver_engine = engine.clone();
    let saver_id = id.clone();
    let saver_stamps = stamps.clone();
    let saver = std::thread::spawn(move || saver_engine.save_file_snapshot(&saver_id, &saver_stamps));

    entered_rx.recv_timeout(Duration::from_secs(5)).expect("save_filehealth entered disk phase");

    // Reads on self.filehealth, list(), and a full tick() must proceed without waiting for the disk flush.
    let start = Instant::now();
    assert!(engine.filehealth.lock().has(&id));
    let _ = engine.list().unwrap();
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    let elapsed = start.elapsed();
    assert!(
        elapsed < Duration::from_secs(1),
        "filehealth read + list + tick should not block on filehealth disk flush (took {elapsed:?})"
    );

    *engine.before_filehealth_write.lock() = None;
    release_tx.send(()).unwrap();
    saver.join().unwrap();

    let disk = HealthStore::load(&engine.session_dir);
    assert_eq!(disk.get(&id).unwrap().by_index(), stamps);
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn apply_file_snapshots_batches_multiple_updates_into_one_write() {
    let (engine, base, id, h) = finished_torrent("batch-filehealth");
    let mut old_stamps = BTreeMap::new();
    old_stamps.insert(0u32, FileStamp { size: 1, mtime_ms: 1 });
    {
        let mut store = engine.filehealth.lock();
        store.set("old-1", &old_stamps);
        store.set("old-2", &old_stamps);
        store.remove(&id);
    }

    let writes = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let writes_hook = writes.clone();
    *engine.before_filehealth_write.lock() = Some(Arc::new(move || {
        writes_hook.fetch_add(1, Ordering::SeqCst);
    }));

    engine.apply_file_snapshots(
        &["old-1".to_string(), "old-2".to_string()],
        &[(id.clone(), h.clone())],
    );

    assert_eq!(writes.load(Ordering::SeqCst), 1, "batched snapshot updates should flush once");
    let disk = HealthStore::load(&engine.session_dir);
    assert!(!disk.has("old-1") && !disk.has("old-2") && disk.has(&id));

    *engine.before_filehealth_write.lock() = None;
    engine.shutdown().unwrap();
    let _ = std::fs::remove_dir_all(&base);
}
