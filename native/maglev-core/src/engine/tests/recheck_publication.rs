use super::*;

fn start_recheck(
    engine: &Arc<MaglevEngine>,
    id: &str,
    hash: Id20,
) -> (tokio::task::JoinHandle<Result<(), EngineError>>, tokio::sync::oneshot::Sender<()>) {
    let (reached, detached) = tokio::sync::oneshot::channel();
    let (release, wait) = tokio::sync::oneshot::channel();
    let old = engine.find(hash).unwrap();
    let checking = engine.clone();
    let id = id.to_owned();
    let recheck = engine.handle.spawn(RECHECK_PAUSE.scope(
        std::cell::RefCell::new(Some((reached, wait))),
        async move { checking.recheck_async(&id, hash, &old, None, None, true).await },
    ));
    engine.run(OP_TIMEOUT, detached).unwrap().unwrap();
    (recheck, release)
}

#[test]
fn recheck_publication_cancel_keeps_the_original_saved_row() {
    admission_fixture("recheck-cancel", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        let (recheck, _release) = start_recheck(engine, id, hash);
        recheck.abort();
        assert!(engine.run(OP_TIMEOUT, recheck).unwrap().unwrap_err().is_cancelled());
        assert!(session_row_saved(engine, id), "cancelled recheck lost its saved torrent");
        engine.retry_saved(id, hash, None).unwrap();
        assert_eq!(engine.find(hash).unwrap().id(), old.id());
    });
}

#[test]
fn recheck_publication_failed_save_keeps_the_original_saved_row() {
    admission_fixture("recheck-failed-save", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        let (recheck, release) = start_recheck(engine, id, hash);
        let blocked = engine.session_dir.join("session.json.tmp");
        std::fs::create_dir(&blocked).unwrap();
        release.send(()).unwrap();
        let result = engine.run(OP_TIMEOUT, recheck).unwrap().unwrap();
        std::fs::remove_dir(blocked).unwrap();

        assert!(result.is_err());
        assert!(session_row_saved(engine, id), "failed recheck lost its saved torrent");
        assert!(engine.find(hash).is_none());
        engine.retry_saved(id, hash, None).unwrap();
        assert_eq!(engine.find(hash).unwrap().id(), old.id());
    });
}

#[test]
fn recheck_publication_pause_all_can_reach_the_detached_row() {
    admission_fixture("recheck-pause-all", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        engine.meta.lock().update(id, |m| { m.paused_by = None; m.queued = true; });
        let (recheck, release) = start_recheck(engine, id, hash);
        let list = engine.list().unwrap();
        let row = list["torrents"].as_array().unwrap().iter().find(|t| t["id"] == id.as_str());
        assert!(row.is_some_and(|row| row["state"] == "CHECKING"
            && row["paused_by"].is_null() && row["health"].is_null() && row["taking_over"] != true));
        engine.pause(id).unwrap();
        release.send(()).unwrap();
        engine.run(OP_TIMEOUT, recheck).unwrap().unwrap().unwrap();
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
        assert!(engine.find(hash).unwrap().is_paused());
    });
}

#[test]
fn recheck_publication_adds_get_distinct_ids_while_a_store_is_pending() {
    admission_fixture("pending-numeric-ids", |engine, resolved| {
        let opts = || Some(AddTorrentOptions { paused: true, ..Default::default() });
        let mut first = engine.session.add_torrent(AddTorrent::from_bytes(resolved.torrent_bytes), opts());
        let mut second = engine.session.add_torrent(AddTorrent::from_bytes(single_file_torrent(&[9; 16_384])), opts());
        let (io, release) = blocked_store_runtime();
        let (first_pending, second_before_save) = io.block_on(async {
            (futures::poll!(first.as_mut()).is_pending(), futures::poll!(second.as_mut()))
        });
        drop(release);
        assert!(first_pending);
        assert!(second_before_save.is_pending(), "a different hash was treated as the pending add");
        let first = engine.run(OP_TIMEOUT, first).unwrap().unwrap();
        let second = engine.run(OP_TIMEOUT, second).unwrap().unwrap();
        let (AddTorrentResponse::Added(a, _), AddTorrentResponse::Added(b, _)) = (first, second) else {
            panic!("both torrents must be added");
        };
        assert_ne!(a, b);
    });
}

#[test]
fn recheck_publication_stale_tick_does_not_clear_replacement_pause() {
    admission_fixture("recheck-stale-tick", |engine, resolved| {
        let id = &resolved.info_hash;
        let (_, hash) = MaglevEngine::parse_id(id).unwrap();
        engine.add_torrent(&local_pending(engine).source, r#"{"paused":true}"#).unwrap();
        let old = engine.find(hash).unwrap();
        engine.run(OP_TIMEOUT, old.wait_until_initialized()).unwrap().unwrap();
        let expected = engine.meta.lock().get(id).unwrap().user_gen;
        assert!(engine.owns_handle(&old));
        engine.recheck(id, true).unwrap();
        assert!(!engine.owns_handle(&old));
        // A remove-and-add can reuse a generation. Exercise the identity
        // check independently of the generation bump made by Recheck.
        engine.meta.lock().update(id, |m| m.user_gen = expected);
        let action = Action::Queue { id: id.clone() };
        assert!(!engine.apply_lift_admitted(id, &old, expected, &action).0);
        assert_eq!(engine.meta.lock().get(id).unwrap().paused_by.as_deref(), Some(PAUSED_BY_USER));
    });
}
