use super::*;

#[test]
fn baseline_retry_removal_and_reuse() {
    let mut b = Book::default();
    b.register("old", true, "t");
    assert!(!b.complete("old", false));
    b.register("a", false, "t");
    let original = b.key("a").unwrap().to_owned();
    b.register("a", false, "t");
    assert!(b.complete("a", false));
    assert!(!b.complete("a", false));
    b.remove("a");
    b.register("a", false, "t");
    assert_ne!(b.key("a"), Some(original.as_str()));
    assert!(b.complete("a", false));
    assert_eq!(b.pending.len(), 2);
    assert!(b.ack(&original));
    assert!(!b.ack(&original));
    assert_eq!(b.pending.len(), 1);
    assert!(!b.complete("a", false));
}

#[test]
fn staged_copy_needs_matching_delivery() {
    let mut b = Book::default();
    b.register("d", false, "h");
    let stale = b.key("d").unwrap().to_owned();
    assert!(!b.deliver(&stale));
    assert!(b.complete("d", true));
    assert!(b.pending.is_empty());
    assert!(!b.ack(&stale));
    b.remove("d");
    b.register("d", false, "h");
    let current = b.key("d").unwrap().to_owned();
    assert!(b.complete("d", true));
    // A saved publication may be replayed after removal. It earns credit
    // only for the old key. The current row still needs its own delivery.
    let mut b: Book = serde_json::from_slice(&serde_json::to_vec(&b).unwrap()).unwrap();
    assert!(b.deliver(&stale));
    assert!(!b.deliver(&stale));
    let state = pending(&Book::default().outbox(), &b.outbox(), false);
    assert_eq!(state["settled"], serde_json::json!([]));
    assert_eq!(state["staged"], serde_json::json!([{"id":"d","key":current}]));
    assert_eq!(state["receipts"], serde_json::json!([{"key":stale,"live":false}]));
    assert!(b.ack(&stale));
    assert!(b.deliver(&current));
    assert!(!b.deliver(&current));
    b.remove("d");
    assert_eq!(b.pending, vec![current]);
}

#[test]
fn restart_keeps_credit_but_never_replays_a_post() {
    let mut b = Book::default();
    b.register("one", false, "h");
    b.register("two", false, "h");
    b.complete("one", false);
    b.complete("two", true);
    let mut restarted = b.clone();
    restarted.live.clear();
    let two = restarted.key("two").unwrap().to_owned();
    assert!(restarted.deliver(&two));
    assert_eq!(restarted.pending.len(), 2);
    assert!(restarted.live.is_empty());
    assert_eq!(b.live.len(), 2);
}

#[test]
fn torrent_source_ignores_replaced_handle_and_retains_unacknowledged_success() {
    let dir = std::env::temp_dir().join(format!("maglev-news-source-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    journal.register("a", false);
    let old = journal.bind("a", &Staging::Direct, Path::new("/direct")).unwrap();
    journal.remove("a");
    journal.register("a", false);
    old();
    assert!(journal.snapshot().unwrap().pending.is_empty());
    let verified = journal.bind("a", &Staging::Direct, Path::new("/direct")).unwrap();
    verified();
    verified();
    journal.remove("a");
    let restored = Torrents::open(&dir, true);
    let book = restored.snapshot().unwrap();
    assert_eq!(book.pending.len(), 1);
    assert!(book.live.is_empty());
    restored.update(None, &book.pending).unwrap();
    assert!(Torrents::open(&dir, true).snapshot().unwrap().pending.is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn only_the_configured_staging_root_and_its_children_wait_for_delivery() {
    let root = Path::new("/storage/emulated/0/Android/data/com.maglev/files/Download/Staging");
    for folder in [root.to_owned(), root.join("Music"), root.join(".picked/abc")] {
        assert!(staged(root, &folder));
    }
    for direct in [
        "/storage/emulated/0/Download/Staging",
        "/storage/emulated/0/Documents/files/Staging",
        "/storage/emulated/0/Documents/files/Download/Staging/Music",
        "/storage/emulated/0/Android/data/com.maglev/files/Download/Staging2",
        "/storage/emulated/0/Android/data/com.maglev/files/Download/staging",
    ] {
        assert!(!staged(root, Path::new(direct)), "{direct}");
    }
    let fallback = Path::new("/data/user/0/com.maglev/files/Staging");
    assert!(staged(fallback, &fallback.join(".picked/abc")));
    assert!(!staged(fallback, root));
    assert!(!staged(root, &root.join("../other")));
    assert!(Staging::Unknown.needs_copy(Path::new("/unresolved")));
    assert!(!Staging::Direct.needs_copy(root));
}

#[test]
fn native_contract_only_exposes_ready_receipts_and_waiting_ids() {
    let mut b = Book::default();
    b.register("dl_1", false, "h");
    b.register("dl_2", false, "h");
    b.complete("dl_1", true);
    b.complete("dl_2", false);
    let result = pending(&Book::default().outbox(), &b.outbox(), false);
    assert_eq!(result["ready"], true);
    assert_eq!(result["busy"], true);
    assert_eq!(result["staged"], serde_json::json!([{"id":"dl_1", "key": b.key("dl_1")}]));
    assert_eq!(result["receipts"], serde_json::json!([{"key":b.key("dl_2"), "live":true}]));
    let all = vec![b.key("dl_1").unwrap().to_owned(), b.key("dl_2").unwrap().to_owned()];
    assert!(b.ack_many(&all));
    assert!(!b.ack_many(&all));
    assert!(b.deliver(&all[0]));
    assert_eq!(pending(&b.outbox(), &Book::default().outbox(), false)["busy"], false);
    let unavailable = pending(&Book::unknown().outbox(), &b.outbox(), false);
    assert_eq!(unavailable, serde_json::json!({"ready":false,"busy":true,"receipts":[],"staged":[]}));
}

#[test]
fn android_staging_lookup_tracks_the_kept_kotlin_members() {
    // These names are resolved by JNI, outside Kotlin's type checks.
    let host = include_str!("../../../../modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt");
    let storage = include_str!("../../../../modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/StorageManager.kt");
    let rules = include_str!("../../../../plugins/withSizeReduction.js");
    assert!(host.contains("object EngineHost {") && host.contains("var ctx: Context?"));
    assert!(storage.contains("object StorageManager {"));
    assert!(storage.contains("fun stagingDir(context: Context): File"));
    assert!(rules.contains("-keep class com.maglev.engine.** { *; }"));
}

#[test]
fn native_news_exports_match_internal_jni_signatures() {
    let source = include_str!("../jni.rs");
    for (name, arguments) in [("Pending", 0), ("Delivered", 1), ("Ack", 1)] {
        let prefix = "Java_com_maglev_engine_NativeCore_";
        let marker = format!("pub extern \"system\" fn {prefix}nativeNews{name}(");
        let body = source.split_once(&marker).unwrap().1;
        let (args, _) = body.split_once(") -> jstring").unwrap();
        assert!(args.contains("JNIEnv") && args.contains("JClass"));
        assert_eq!(args.matches(": JString").count(), arguments);
    }
}

#[test]
fn unreadable_or_inconsistent_history_cannot_offer_credit() {
    let dir = std::env::temp_dir().join(format!("maglev-news-corrupt-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("maglev-news-torrents.json");
    for bytes in [r#"{"#, r#"{"rows":{},"pending":["invalid"],"unavailable":false}"#] {
        std::fs::write(&path, bytes).unwrap();
        let journal = Torrents::open(&dir, true);
        assert!(journal.snapshot().is_err());
        assert!(journal.update(None, &["invalid".into()]).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), bytes);
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_torrent_writes_survive_death_before_poll_and_readd() {
    let dir = std::env::temp_dir().join(format!("maglev-news-write-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let path = dir.join("maglev-news-torrents.json");
    let stale = dir.join("stale");
    let interrupt = |action: &dyn Fn()| {
        // Make the atomic replacement fail and put the old bytes back before restart.
        std::fs::rename(&path, &stale).unwrap();
        std::fs::create_dir(&path).unwrap();
        action();
        std::fs::remove_dir(&path).unwrap();
        std::fs::rename(&stale, &path).unwrap();
    };
    let journal = Torrents::open(&dir, true);
    let done = journal.bind("a", &Staging::Direct, Path::new("/direct")).unwrap();
    let key = journal.state.lock().book.key("a").unwrap().to_owned();
    interrupt(&done);
    drop(journal);
    let journal = Torrents::open(&dir, true);
    let b = journal.snapshot().unwrap();
    assert_eq!(b.pending, vec![key.clone()]);
    assert!(b.live.is_empty());
    journal.update(None, &b.pending).unwrap();
    interrupt(&|| journal.remove("a"));
    drop(journal);
    let journal = Torrents::open(&dir, true);
    let again = journal.bind("a", &Staging::Direct, Path::new("/direct")).unwrap();
    again();
    let b = journal.snapshot().unwrap();
    assert_eq!(b.pending.len(), 1);
    assert_ne!(b.pending[0], key);
    assert_eq!(Torrents::open(&dir, true).snapshot().unwrap().pending, b.pending);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn unknown_root_recovers_direct_credit_even_after_removal_but_keeps_staged_waiting() {
    let mut b = Book::default();
    for (id, folder) in [("d", "/private/files/Staging"), ("s", "/actual/Music"), ("removed", "/elsewhere")] {
        b.register(id, false, "h");
        assert!(b.finish(id, &Staging::Unknown, Path::new("/app/files/session"), Path::new(folder)));
    }
    let removed = b.key("removed").unwrap().to_owned();
    b.remove("removed");
    let bytes = serde_json::to_string(&b).unwrap();
    assert!(!bytes.contains("private") && !bytes.contains("Music"));
    let mut b: Book = serde_json::from_str(&bytes).unwrap();
    assert!(b.valid('h'));
    assert!(!b.resolve(&Staging::Unknown));
    assert!(b.pending.is_empty());
    let root = Staging::Root("/actual".into());
    assert!(b.resolve(&root));
    assert!(!b.resolve(&root));
    assert_eq!(b.pending.len(), 2);
    assert!(b.pending.contains(&removed));
    assert!(b.pending.iter().any(|k| Some(k.as_str()) == b.key("d")));
    assert!(b.live.is_empty());
    let staged_key = b.key("s").unwrap().to_owned();
    assert!(b.deliver(&staged_key));
    assert!(!b.deliver(&staged_key));
    assert!(b.valid('h'));
}

#[test]
fn torrent_restart_resolves_unknown_root_without_replaying_a_live_offer() {
    let dir = std::env::temp_dir().join(format!("maglev-news-root-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    journal.bind("d", &Staging::Unknown, Path::new("/direct")).unwrap()();
    journal.bind("s", &Staging::Unknown, Path::new("/stage/Music")).unwrap()();
    assert!(journal.snapshot().unwrap().pending.is_empty());
    drop(journal);
    let journal = Torrents::open(&dir, true);
    journal.baseline(
        &crate::meta::MetaFile::default(), &crate::file_health::HealthStore::load(&dir),
        &Staging::Root("/stage".into()),
    );
    let b = Torrents::open(&dir, true).snapshot().unwrap();
    assert_eq!(b.pending.len(), 1);
    assert!(b.live.is_empty());
    assert!(b.key("s").is_some());
    assert!(b.key("d").is_none());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn unreadable_recovery_cannot_resurrect_older_receipts() {
    let dir = std::env::temp_dir().join(format!("maglev-news-shadow-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    journal.bind("d", &Staging::Direct, Path::new("/direct")).unwrap()();
    std::fs::write(&journal.recovery, b"{").unwrap();
    assert!(Torrents::open(&dir, true).snapshot().is_err());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn switching_android_roots_never_publishes_a_waiting_generation() {
    let session = Path::new("/data/user/10/com.maglev.pr/files/session");
    let internal = Path::new("/data/user/10/com.maglev.pr/files/Staging");
    let external = Path::new("/storage/emulated/10/Android/data/com.maglev.pr/files/Download/Staging");
    for (original, recovered) in [(internal, external), (external, internal)] {
        let mut b = Book::default();
        for (id, folder) in [
            ("root", original.to_owned()),
            ("child", original.join(".picked/123/Music")),
            ("removed", original.join("Books")),
            ("direct", PathBuf::from("/storage/emulated/10/Documents/files/Staging")),
            ("other", PathBuf::from("/storage/emulated/10/Android/data/other/files/Download/Staging")),
            ("nested", PathBuf::from("/storage/emulated/10/Documents/Android/data/com.maglev.pr/files/Download/Staging")),
        ] {
            b.register(id, false, "t");
            assert!(b.finish(id, &Staging::Unknown, session, &folder));
        }
        let removed = b.key("removed").unwrap().to_owned();
        b.remove("removed");
        let mut b: Book = serde_json::from_slice(&serde_json::to_vec(&b).unwrap()).unwrap();
        assert!(b.resolve(&Staging::Root(recovered.to_owned())));
        assert_eq!(b.pending.len(), 3);
        for id in ["direct", "other", "nested"] {
            assert!(b.pending.iter().any(|k| Some(k.as_str()) == b.key(id)));
        }
        assert!(b.live.is_empty());
        for key in [removed, b.key("child").unwrap().to_owned(), b.key("root").unwrap().to_owned()] {
            assert!(!b.pending.contains(&key));
            assert!(b.deliver(&key));
            assert!(!b.deliver(&key));
        }
        assert!(b.valid('t'));
    }
}

#[test]
fn settled_requires_a_successful_flush_and_survives_ack_but_not_removal() {
    let dir = std::env::temp_dir().join(format!("maglev-news-settled-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    journal.register("legacy", true);
    journal.register("active", false);
    journal.bind("copy", &Staging::Root("/stage".into()), Path::new("/stage")).unwrap()();
    let before = journal.snapshot().unwrap();
    let key = before.key("copy").unwrap().to_owned();
    let state = pending(&before, &Book::default().outbox(), false);
    assert_eq!(state["settled"], serde_json::json!(["legacy"]));
    assert_eq!(state["receipts"], serde_json::json!([]));

    // The in-memory publication succeeds, but a directory blocks the durable write.
    std::fs::create_dir(&journal.recovery).unwrap();
    assert!(journal.update(Some(&key), &[]).is_err());
    assert!(journal.snapshot().is_err());
    assert_eq!(journal.state.lock().book.pending, vec![key.clone()]);
    std::fs::remove_dir(&journal.recovery).unwrap();
    let retried = journal.snapshot().unwrap();
    let state = pending(&retried, &Book::default().outbox(), false);
    assert_eq!(state["settled"], serde_json::json!(["copy", "legacy"]));
    assert_eq!(state["staged"], serde_json::json!([]));
    assert_eq!(retried.pending, vec![key.clone()]);
    journal.update(Some(&key), &[]).unwrap();
    journal.update(None, &retried.pending).unwrap();
    let reopened = Torrents::open(&dir, true);
    let acked = reopened.snapshot().unwrap();
    assert_eq!(acked.settled, vec!["copy", "legacy"]);
    assert!(acked.pending.is_empty());
    reopened.remove("copy");
    reopened.register("copy", false);
    reopened.update(Some(&key), &[]).unwrap();
    let replaced = reopened.snapshot().unwrap();
    assert_eq!(replaced.settled, vec!["legacy"]);
    assert!(replaced.pending.is_empty());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn legacy_check_never_settles_a_new_owner_or_an_unpublished_copy() {
    let dir = std::env::temp_dir().join(format!("maglev-news-check-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    let check = journal.bind_restore("partial").unwrap();
    check(false);
    check(true);
    assert!(journal.snapshot().unwrap().settled.is_empty());
    let finish = journal.bind("partial", &Staging::Root("/stage".into()), Path::new("/stage")).unwrap();
    finish();
    assert!(journal.bind_restore("partial").is_none());
    let old = journal.bind_restore("old").unwrap();
    journal.remove("old");
    journal.register("old", false);
    old(true);
    assert!(journal.bind_restore("old").is_none());
    let out = journal.snapshot().unwrap();
    assert!(out.settled.is_empty());
    assert!(out.pending.is_empty());
    assert!(out.key("partial").is_some());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn unchanged_polls_reuse_settled_ids_and_retirement_invalidates_them() {
    let dir = std::env::temp_dir().join(format!("maglev-news-poll-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    journal.register("old", true);
    let first = journal.snapshot().unwrap();
    assert!(Arc::ptr_eq(&first, &journal.snapshot().unwrap()));
    journal.remove("old");
    let next = journal.snapshot().unwrap();
    assert!(!Arc::ptr_eq(&first, &next));
    assert!(next.settled.is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn news_wire_matches_the_existing_envelope_for_both_sources() {
    let mut t = Book::default();
    let mut h = Book::default();
    t.register("seed", true, "t");
    h.register("legacy", true, "h");
    h.register("copy", false, "h");
    h.complete("copy", true);
    let t = t.outbox();
    let h = h.outbox();
    let wire: serde_json::Value = serde_json::from_str(&pending_json(&t, &h, false)).unwrap();
    let expected: serde_json::Value = serde_json::from_str(
        &crate::error::ok_envelope(&pending(&t, &h, false)),
    ).unwrap();
    assert_eq!(wire, expected);
    assert_eq!(wire["settled"], serde_json::json!(["seed", "legacy"]));
    assert_eq!(wire["busy"], true);
}

#[test]
fn staged_recheck_preserves_owner_and_publication() {
    let dir = std::env::temp_dir().join(format!("maglev-news-recheck-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let journal = Torrents::open(&dir, true);
    let stage = Staging::Root("/stage".into());
    let folder = Path::new("/stage/Show");
    journal.register("a", false);
    let old = journal.recheck_key("a").unwrap();
    let stale = journal.bind_recheck("a", &old, &stage, folder).unwrap();
    journal.remove("a");
    journal.register("a", false);
    stale(true);
    let key = journal.recheck_key("a").unwrap();
    assert_ne!(old, key);
    assert!(journal.bind_recheck("a", &key, &stage, Path::new("/direct")).is_none());
    let checked = journal.bind_recheck("a", &key, &stage, folder).unwrap();
    checked(false);
    assert!(journal.snapshot().unwrap().settled.is_empty());
    let late = journal.bind_recheck("a", &key, &stage, folder).unwrap();
    journal.bind("a", &stage, folder).unwrap()();
    late(true);
    let waiting = journal.snapshot().unwrap();
    assert_eq!(waiting.key("a"), Some(key.as_str()));
    assert!(waiting.pending.is_empty());
    assert!(waiting.settled.is_empty());
    assert!(journal.recheck_key("a").is_none());

    journal.register("b", false);
    let key = journal.recheck_key("b").unwrap();
    journal.bind_recheck("b", &key, &stage, folder).unwrap()(true);
    let restored = Torrents::open(&dir, true).snapshot().unwrap();
    assert_eq!(restored.settled, vec!["b"]);
    assert!(restored.pending.is_empty());
    assert!(restored.key("a").is_some());
    std::fs::remove_dir_all(dir).unwrap();
}
