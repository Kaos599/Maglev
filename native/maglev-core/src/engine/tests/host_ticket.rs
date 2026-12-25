use super::*;

fn visible(engine: &MaglevEngine, id: &str) -> bool {
    engine.list().unwrap()["torrents"].as_array().unwrap().iter().any(|row| row["id"] == id)
}

#[test]
fn host_ticket_recovers_the_committed_add_receipt() {
    admission_fixture("lost-add-reply", |engine, _| {
        let ticket = "lost-add-reply";
        let add = engine.add_torrent(&local_pending(engine).source, r#"{"paused":true,"host_ticket":"lost-add-reply"}"#).unwrap();
        assert!(!visible(engine, &add.id));
        assert!(engine.recover_torrent_add("unrelated").is_err());

        // Android discarded the add reply. Only the original ticket yields the receipt.
        assert_eq!(engine.recover_torrent_add(ticket).unwrap(), add);
        // A late tap must not take ownership of a torrent already paused by its add options.
        assert_eq!(
            engine.finish_torrent_add_with_epoch(ticket, false, false, || u64::MAX),
            TorrentTicketFinish::Published,
        );
        assert!(visible(engine, &add.id));
        assert!(engine.recover_torrent_add(ticket).is_err());
        assert_eq!(engine.finish_torrent_add(ticket, false, false), TorrentTicketFinish::Failed);
    });
}

#[test]
fn host_ticket_storage_failure_keeps_the_gate_until_safe_abandon() {
    admission_fixture("finish-store", |engine, resolved| {
        let ticket = "finish-store";
        let id = &resolved.info_hash;
        engine.add_torrent(&local_pending(engine).source, r#"{"host_ticket":"finish-store"}"#).unwrap();
        let path = engine.session_dir.join(crate::meta::META_FILE);
        let saved = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap(); // The atomic replacement must fail.
        assert_eq!(engine.finish_torrent_add(ticket, false, false), TorrentTicketFinish::Failed);
        assert!(!visible(engine, id));
        assert!(engine.recover_torrent_add(ticket).is_ok());
        assert_eq!(engine.finish_torrent_add(ticket, false, true), TorrentTicketFinish::Published);
        assert!(visible(engine, id));
        engine.run(OP_TIMEOUT, engine.tick()).unwrap();
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));

        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, saved).unwrap();
        let disk = MetaStore::load(&engine.session_dir);
        assert_eq!(disk.get(id).unwrap().host_ticket.as_deref(), Some(ticket));
    });
}

#[test]
fn host_ticket_restart_exposes_an_unfinished_add_paused() {
    admission_fixture("restart-ticket", |engine, resolved| {
        let id = &resolved.info_hash;
        engine.add_torrent(&local_pending(engine).source, r#"{"host_ticket":"interrupted"}"#).unwrap();
        let folder = engine.session_dir.parent().unwrap().join("dl");
        engine.shutdown().unwrap();

        // An interrupted Restore can still have its earlier active intent in
        // librqbit's saved row. It must stay paused even before the first tick.
        let session_path = engine.session_dir.join("session.json");
        let mut session: serde_json::Value = serde_json::from_slice(&std::fs::read(&session_path).unwrap()).unwrap();
        let saved = session["torrents"].as_object_mut().unwrap().values_mut().next().unwrap();
        saved["is_paused"] = serde_json::Value::Bool(false);
        std::fs::write(&session_path, serde_json::to_vec(&session).unwrap()).unwrap();

        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let restarted = MaglevEngine::new(cfg, engine.session_dir.to_str().unwrap(), folder.to_str().unwrap()).unwrap();
        assert!(visible(&restarted, id));
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        assert!(restarted.find(hash).unwrap().is_paused());
        assert!(restarted.recover_torrent_add("interrupted").is_err());
        restarted.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
        let meta = restarted.meta.lock();
        assert_eq!(meta.get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        drop(meta);
        restarted.shutdown().unwrap();
    });
}

#[test]
fn host_ticket_pending_import_restores_without_creating_a_placeholder() {
    for keep in [false, true] {
        admission_fixture(&format!("pending-import-{keep}"), |engine, resolved| {
            let id = &resolved.info_hash;
            let (_, hash) = MaglevEngine::parse_id(id).unwrap();
            let base = engine.session_dir.parent().unwrap();
            let staging = base.join("Staging/.picked/import");
            let magnet = format!("magnet:?xt=urn:btih:{id}");
            let mut opts = serde_json::json!({
                "host_ticket": "pending-import", "paused": true, "sort": false, "output_folder": staging,
            });
            if keep {
                opts["keep_missing_files"] = true.into();
            }
            engine.add_torrent(&magnet, &opts.to_string()).unwrap();
            assert_eq!(
                engine.finish_torrent_add("pending-import", false, false),
                TorrentTicketFinish::Published,
            );
            engine.shutdown().unwrap();

            let mut disk = MetaStore::load(&engine.session_dir);
            // Supply resolved metainfo locally while keeping the saved pending options.
            // Startup runs the same pending worker and real librqbit installation.
            disk.update(id, |row| {
                let pending = row.pending.as_mut().unwrap();
                assert_eq!(pending.source, magnet);
                pending.source = local_pending(engine).source;
            }).unwrap();
            disk.save().unwrap();

            let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
            let restarted = MaglevEngine::new(cfg, engine.session_dir.to_str().unwrap(), base.join("dl").to_str().unwrap()).unwrap();
            let handle = wait_added(&restarted, hash).expect("pending row should install after restart");
            restarted.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
            restarted.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
            restarted.run(OP_TIMEOUT, restarted.tick()).unwrap();
            let paused = handle.is_paused();
            let exists = staging.join("a.bin").exists();
            assert_eq!(handle.output_folder(), staging);
            restarted.shutdown().unwrap();

            assert!(paused, "installation must leave the pending row paused for the host");
            assert_eq!(exists, !keep, "a SAF import needs an absent destination file");
        });
    }
}

#[test]
fn host_ticket_restore_holds_an_active_saved_torrent_until_pause_all_mark() {
    let (engine, dir, hash, bytes) = deferred_with_pause("host-ticket", false);
    let id = hash.as_string();
    let path = dir.join("metadata.torrent");
    std::fs::write(&path, bytes).unwrap();
    engine.set_target_free(80_i64 << 30, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();
    let options = serde_json::json!({"repair_info_hash": id, "host_ticket": "restore"});
    let result = engine.add_torrent(path.to_str().unwrap(), &options.to_string()).unwrap();
    let h = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, h.wait_until_initialized()).unwrap().unwrap();

    assert!(!visible(&engine, &id));
    assert!(engine.resume(&id).is_err());
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(h.is_paused());
    assert_eq!(engine.recover_torrent_add("restore").unwrap(), result);
    assert!(result.repaired);
    assert_eq!(engine.finish_torrent_add("restore", true, false), TorrentTicketFinish::Published);
    assert!(visible(&engine, &id));
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(h.is_paused());
    assert_eq!(h.output_folder(), dir.join("files"));
    assert_eq!(h.only_files(), Some(vec![0]));
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn host_ticket_active_restore_is_pauseable_after_release_before_its_first_tick() {
    let (engine, dir, hash, bytes) = deferred_with_pause("host-ticket-queued", false);
    let tick_task = engine.tick_task.lock().take().unwrap();
    tick_task.abort();
    let _ = engine.run(OP_TIMEOUT, tick_task).unwrap();
    let id = hash.as_string();
    let path = dir.join("metadata.torrent");
    std::fs::write(&path, bytes).unwrap();
    engine.set_target_free(80_i64 << 30, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    let options = serde_json::json!({"repair_info_hash": id, "host_ticket": "restore-queued"});
    engine.add_torrent(path.to_str().unwrap(), &options.to_string()).unwrap();
    let handle = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
    assert!(handle.is_paused());
    assert_eq!(engine.finish_torrent_add("restore-queued", false, false), TorrentTicketFinish::Published);

    let list = engine.list().unwrap();
    let row = list["torrents"].as_array().unwrap().iter().find(|row| row["id"] == id).unwrap();
    assert_eq!(row["state"], "QUEUED", "Pause all must see the restored torrent as ready to start");
    assert!(row["paused_by"].is_null());
    engine.pause(&id).unwrap();
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(handle.is_paused());
    assert_eq!(engine.meta.lock().get(&id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));

    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn host_ticket_pause_all_waits_for_a_scheduler_resume_in_flight() {
    let (engine, dir, hash, bytes) = deferred_with_pause("resume-handoff", false);
    let tick_task = engine.tick_task.lock().take().unwrap();
    tick_task.abort();
    let _ = engine.run(OP_TIMEOUT, tick_task).unwrap();
    let id = hash.as_string();
    let path = dir.join("metadata.torrent");
    std::fs::write(&path, bytes).unwrap();
    engine.set_target_free(80_i64 << 30, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    let opts = serde_json::json!({"repair_info_hash": id, "host_ticket": "resume-handoff", "host_pause_epoch": 4});
    engine.add_torrent(path.to_str().unwrap(), &opts.to_string()).unwrap();
    let handle = engine.find(hash).unwrap();
    engine.run(OP_TIMEOUT, handle.wait_until_initialized()).unwrap().unwrap();
    assert_eq!(
        engine.finish_torrent_add_with_epoch("resume-handoff", false, false, || 4),
        TorrentTicketFinish::Published,
    );

    let observed = engine.run(OP_TIMEOUT, async {
        let gate = engine.before_scheduler_unpause.lock().await;
        let mut tick = std::pin::pin!(engine.tick());
        assert!(futures::poll!(tick.as_mut()).is_pending());
        assert!(handle.is_paused());

        let list = engine.list().unwrap();
        let row = list["torrents"].as_array().unwrap().iter().find(|row| row["id"] == id).unwrap();
        // Drive the Pause that Kotlin would issue if the list still showed a queued row. Check
        // the completion barrier independently, even when the old list would miss it entirely.
        let mut pause = std::pin::pin!(engine.pause_async(&id));
        let first_poll = futures::poll!(pause.as_mut());
        let waited = first_poll.is_pending();
        drop(gate);
        tick.await;
        match first_poll {
            std::task::Poll::Ready(result) => result.unwrap(),
            std::task::Poll::Pending => pause.await.unwrap(),
        }
        assert!(handle.is_paused());
        (row["state"].as_str().unwrap().to_owned(), waited)
    }).unwrap();

    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
    assert_eq!(observed, ("QUEUED".to_owned(), true), "keep Resume visible and wait for its physical handoff");
}

#[test]
fn host_ticket_old_engine_cannot_write_the_replacement_checkpoint() {
    admission_fixture("stale-finish", |old, _| {
        let ticket = "stale-finish";
        old.add_torrent(&local_pending(old).source, r#"{"host_ticket":"stale-finish"}"#).unwrap();
        old.shutdown().unwrap();

        // A JNI caller still owns the old Arc when another engine opens the same directory.
        let folder = old.session_dir.parent().unwrap().join("dl");
        let cfg = r#"{"listen_port":0,"enable_upnp":false,"enable_dht":false,"enable_lsd":false}"#;
        let current = MaglevEngine::new(cfg, old.session_dir.to_str().unwrap(), folder.to_str().unwrap()).unwrap();
        let tick_task = current.tick_task.lock().take().unwrap();
        tick_task.abort();
        let _ = current.run(OP_TIMEOUT, tick_task).unwrap();
        current.set_transfers_allowed(false, "replacement-checkpoint").unwrap();
        let path = old.session_dir.join(crate::meta::META_FILE);
        let checkpoint = std::fs::read(&path).unwrap();

        assert_eq!(old.finish_torrent_add(ticket, false, false), TorrentTicketFinish::Failed);
        assert_eq!(old.finish_torrent_add(ticket, false, true), TorrentTicketFinish::Failed);
        old.save_meta();
        assert_eq!(std::fs::read(path).unwrap(), checkpoint);

        current.shutdown().unwrap();
    });
}

#[test]
fn host_ticket_closed_engine_rejects_a_new_magnet_before_saving_it() {
    admission_fixture("closed-magnet", |old, _| {
        old.shutdown().unwrap();
        let path = old.session_dir.join(crate::meta::META_FILE);
        let checkpoint = std::fs::read(&path).unwrap();
        let source = "magnet:?xt=urn:btih:1111111111111111111111111111111111111111";

        assert!(old.add_torrent(source, r#"{"host_ticket":"closed-magnet"}"#).is_err());
        assert_eq!(std::fs::read(path).unwrap(), checkpoint);
    });
}

/// Report a tap at the end of the slow checkpoint, before the ticket may be published.
fn pause_during_ticket_checkpoint(engine: &MaglevEngine, id: &str, ticket: &str) {
    use std::sync::{atomic::AtomicU64, mpsc};

    let epoch = AtomicU64::new(4);
    let (at_checkpoint, wait_for_checkpoint) = mpsc::channel();
    let (tap_sent, wait_for_tap) = mpsc::channel();
    std::thread::scope(|scope| {
        let epoch = &epoch;
        scope.spawn(move || {
            wait_for_checkpoint.recv_timeout(Duration::from_secs(5)).unwrap();
            epoch.fetch_max(5, Ordering::SeqCst);
            tap_sent.send(()).unwrap();
        });
        let result = engine.finish_torrent_add_with_epoch(ticket, false, false, || {
            let saved = MetaStore::load(&engine.session_dir);
            at_checkpoint.send(()).unwrap();
            wait_for_tap.recv_timeout(Duration::from_secs(5)).unwrap();
            assert_eq!(saved.get(id).unwrap().host_ticket.as_deref(), Some(ticket));
            epoch.load(Ordering::SeqCst)
        });
        assert_eq!(result, TorrentTicketFinish::PauseRequired);
    });
    assert!(!visible(engine, id));
    assert_eq!(engine.recover_torrent_add(ticket).unwrap().id, id);

    // Kotlin can publish its membership before acknowledging the pause.
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    let handle = engine.find(MaglevEngine::parse_id(id).unwrap().1).unwrap();
    assert!(handle.is_paused());
    assert_eq!(
        engine.finish_torrent_add_with_epoch(ticket, true, false, || 5),
        TorrentTicketFinish::Published,
    );
    assert!(visible(engine, id));
    engine.run(OP_TIMEOUT, engine.tick()).unwrap();
    assert!(handle.is_paused());
    let saved = MetaStore::load(&engine.session_dir);
    assert_eq!(saved.get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
}

#[test]
fn host_ticket_direct_add_waits_for_late_pause_membership() {
    admission_fixture("late-pause-add", |engine, _| {
        let ticket = "late-pause-add";
        let options = r#"{"host_ticket":"late-pause-add","host_pause_epoch":4}"#;
        let result = engine.add_torrent(&local_pending(engine).source, options).unwrap();

        pause_during_ticket_checkpoint(engine, &result.id, ticket);
    });
}

#[test]
fn host_ticket_restore_waits_for_late_pause_membership() {
    let (engine, dir, hash, bytes) = deferred_with_pause("late-pause-restore", false);
    let tick_task = engine.tick_task.lock().take().unwrap();
    tick_task.abort();
    let _ = engine.run(OP_TIMEOUT, tick_task).unwrap();
    let id = hash.as_string();
    let path = dir.join("metadata.torrent");
    std::fs::write(&path, bytes).unwrap();
    engine.set_target_free(80_i64 << 30, Default::default());
    engine.set_transfers_allowed(true, STARTUP_HOLD).unwrap();

    let ticket = "late-pause-restore";
    let options = serde_json::json!({"repair_info_hash": id, "host_ticket": ticket, "host_pause_epoch": 4});
    engine.add_torrent(path.to_str().unwrap(), &options.to_string()).unwrap();
    pause_during_ticket_checkpoint(&engine, &id, ticket);
    engine.shutdown().unwrap();
    std::fs::remove_dir_all(dir).unwrap();
}
