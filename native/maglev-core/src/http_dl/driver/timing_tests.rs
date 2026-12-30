use super::*;

fn tags(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("maglev-dl-timing-{name}-{}", std::process::id()));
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
        timing: Timing::new(),
        ..DlRecord::default()
    };
    f(&mut rec);
    let mut inner = d.inner.lock();
    inner.live.insert(id.into(), Live::default());
    inner.records.insert(id.into(), rec);
}

fn snap(d: &Arc<Downloads>, id: &str) -> Value {
    d.snapshots().into_iter().find(|s| s["id"] == id).unwrap()
}

fn set_held(d: &Arc<Downloads>, id: &str, held: u64) {
    d.update(id, |r, _| r.held = held).unwrap();
}

const SEC: Duration = Duration::from_secs(1);

#[test]
fn stale_finished_baselines_and_pending_mobile_bytes_survive_idle_passes() {
    let (rt, dir) = (rt(), tmp("stale_finished_account"));
    let d = manager(&rt, &dir, &[]);
    for id in ["dl_a", "dl_b", "dl_c"] {
        put(&d, id, State::Finished, |r| r.held = 4000);
    }
    {
        let mut inner = d.inner.lock();
        inner.live.remove("dl_b");
        inner.live.insert("dl_unrelated".into(), Live::default());
        inner.live.get_mut("dl_a").unwrap().acct = Some(20);
        inner.live.get("dl_a").unwrap().mobile_bytes.store(80, Ordering::Relaxed);
    }
    d.account(SEC, true);
    {
        let inner = d.inner.lock();
        for id in ["dl_a", "dl_b", "dl_c"] {
            assert_eq!(inner.live[id].acct, Some(4000));
            assert_eq!(inner.records[id].timing.session_bytes, 0);
        }
        assert_eq!(inner.live["dl_a"].mobile_bytes.load(Ordering::Relaxed), 80);
        assert_eq!(inner.live["dl_unrelated"].acct, None);
    }
    d.update("dl_a", |r, _| r.state = State::Downloading).unwrap();
    d.account(SEC, false);
    set_held(&d, "dl_a", 4050);
    d.account(SEC, false);
    {
        let inner = d.inner.lock();
        let t = &inner.records["dl_a"].timing;
        assert_eq!((t.active_secs(), t.session_bytes, t.bytes_mobile, t.boost_mobile_bytes), (2, 50, 50, 50));
        assert_eq!(inner.live["dl_a"].mobile_bytes.load(Ordering::Relaxed), 30);
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn downloading_counts_time_and_bytes_and_finishing_counts_time_only() {
    let (rt, dir) = (rt(), tmp("only"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_d", State::Downloading, |r| r.held = 1000);
    for (id, st) in [
        ("dl_paused", State::Paused(PauseReason::User)),
        ("dl_wifi", State::Paused(PauseReason::Network)),
        ("dl_queued", State::Queued),
        ("dl_resolving", State::Resolving),
        ("dl_verifying", State::Verifying),
        ("dl_error", State::Error(DlError::Network)),
        ("dl_done", State::Finished),
    ] {
        put(&d, id, st, |r| r.held = 1000);
    }
    d.account(SEC, false); // first reading is the baseline
    for id in ["dl_d", "dl_paused", "dl_wifi", "dl_queued", "dl_resolving", "dl_verifying", "dl_error", "dl_done"] {
        set_held(&d, id, 1500);
    }
    d.account(SEC, true);
    let s = snap(&d, "dl_d");
    assert_eq!(s["active_secs"], 2);
    assert_eq!(s["session_bytes"], 500);
    assert_eq!((s["bytes_wifi"].as_u64(), s["bytes_mobile"].as_u64()), (Some(0), Some(500)));
    // Joining video and audio: the time is part of "Done in", but no byte is downloaded.
    let s = snap(&d, "dl_verifying");
    assert_eq!((s["active_secs"].as_i64(), s["session_bytes"].as_u64()), (Some(2), Some(0)));
    for id in ["dl_paused", "dl_wifi", "dl_queued", "dl_resolving", "dl_error", "dl_done"] {
        let s = snap(&d, id);
        assert_eq!((s["active_secs"].as_i64(), s["session_bytes"].as_u64()), (Some(0), Some(0)), "{id}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn wifi_and_mobile_split_follows_the_network_at_the_time() {
    let (rt, dir) = (rt(), tmp("split"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |r| r.held = 0);
    d.account(SEC, false);
    set_held(&d, "dl_a", 700);
    d.account(SEC, false);
    set_held(&d, "dl_a", 1000);
    d.account(SEC, true);
    let s = snap(&d, "dl_a");
    assert_eq!((s["bytes_wifi"].as_u64(), s["bytes_mobile"].as_u64(), s["session_bytes"].as_u64()), (Some(700), Some(300), Some(1000)));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn bytes_on_disk_at_a_resume_are_not_counted_and_the_tail_before_a_pause_is() {
    let (rt, dir) = (rt(), tmp("resume"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |r| r.held = 5000);
    d.update("dl_a", |_, l| l.acct = Some(5000)).unwrap();
    set_held(&d, "dl_a", 5400);
    // The user pauses before the next one-second pass: the 400 bytes still count.
    d.dispatch("dl_a", Event::UserPause);
    assert_eq!(d.state_of("dl_a"), Some(State::Paused(PauseReason::User)));
    assert_eq!(snap(&d, "dl_a")["session_bytes"], 400);
    // Paused: nothing counts, the baseline follows the file.
    set_held(&d, "dl_a", 9000);
    d.account(SEC, false);
    assert_eq!(snap(&d, "dl_a")["session_bytes"], 400);
    assert_eq!(snap(&d, "dl_a")["active_secs"], 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn finished_at_is_set_once_by_the_state_change() {
    let mut rec = DlRecord { state: State::Downloading, timing: Timing::new(), ..DlRecord::default() };
    let mut live = Live::default();
    account_settle(&mut rec, &mut live, 100);
    assert_eq!(rec.timing.finished_at, 0);
    rec.state = State::Finished;
    account_settle(&mut rec, &mut live, 200);
    account_settle(&mut rec, &mut live, 300);
    assert_eq!(rec.timing.finished_at, 200);
}

#[test]
fn a_failed_item_that_the_old_file_never_finished_can_still_finish_after_restore() {
    let (rt, dir) = (rt(), tmp("old"));
    // Records as 0.25 wrote them: no `timing` key at all.
    let mut done = serde_json::to_value(DlRecord { id: "dl_done".into(), state: State::Finished, ..DlRecord::default() }).unwrap();
    let mut open = serde_json::to_value(DlRecord { id: "dl_open".into(), state: State::Queued, ..DlRecord::default() }).unwrap();
    done.as_object_mut().unwrap().remove("timing");
    open.as_object_mut().unwrap().remove("timing");
    std::fs::write(dir.join(STORE_FILE), json!({ "version": 1, "downloads": [done, open] }).to_string()).unwrap();
    let d = manager(&rt, &dir, &[]);
    for id in ["dl_done", "dl_open"] {
        let s = snap(&d, id);
        assert_eq!((s["active_secs"].as_i64(), s["finished_at"].as_i64(), s["session_bytes"].as_u64()), (Some(0), Some(0), Some(0)));
    }
    // The old finished one never gets a made-up time; the old unfinished one stamps when it really finishes.
    d.update("dl_done", |r, l| account_settle(r, l, 500)).unwrap();
    assert_eq!(snap(&d, "dl_done")["finished_at"], 0);
    d.update("dl_open", |r, l| {
        r.state = State::Finished;
        account_settle(r, l, 600)
    })
    .unwrap();
    assert_eq!(snap(&d, "dl_open")["finished_at"], 600);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn timing_survives_a_restart_and_the_timing_pass_saves_by_itself() {
    let (rt, dir) = (rt(), tmp("persist"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_a", State::Downloading, |r| r.held = 10);
    d.account(SEC, true);
    // A recent save: the pass does not write again.
    assert!(!std::fs::read_to_string(dir.join(STORE_FILE)).unwrap_or_default().contains("dl_a"));
    // Older than the save interval: the pass writes the list, so a kill loses at most that long.
    *d.last_save.lock() = Instant::now().checked_sub(TIMING_SAVE_EVERY + SEC).unwrap_or_else(Instant::now);
    d.account(SEC, true);
    drop(d);
    let d2 = manager(&rt, &dir, &[]);
    assert_eq!(snap(&d2, "dl_a")["active_secs"], 2);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn file_changed_retry_resets_the_counters_but_other_retries_keep_them() {
    let (rt, dir) = (rt(), tmp("reset"));
    let d = manager(&rt, &dir, &["battery"]);
    let counted = |r: &mut DlRecord| {
        r.timing.active_ms = 9000;
        r.timing.finished_at = 5;
        r.timing.session_bytes = 100;
        r.timing.bytes_wifi = 60;
        r.timing.bytes_mobile = 40;
        r.timing.boost_mobile_bytes = 40;
    };
    put(&d, "dl_changed", State::Error(DlError::FileChanged), counted);
    put(&d, "dl_net", State::Error(DlError::Network), counted);
    d.retry("dl_changed").unwrap();
    d.retry("dl_net").unwrap();
    let s = snap(&d, "dl_changed");
    assert_eq!(
        (
            s["active_secs"].as_i64(),
            s["finished_at"].as_i64(),
            s["session_bytes"].as_u64(),
            s["bytes_wifi"].as_u64(),
            s["bytes_mobile"].as_u64(),
            s["boost_mobile_bytes"].as_u64(),
        ),
        (Some(0), Some(0), Some(0), Some(0), Some(0), Some(0))
    );
    let s = snap(&d, "dl_net");
    assert_eq!(
        (
            s["active_secs"].as_i64(),
            s["finished_at"].as_i64(),
            s["session_bytes"].as_u64(),
            s["boost_mobile_bytes"].as_u64(),
        ),
        (Some(9), Some(5), Some(100), Some(40))
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn boost_mobile_bytes_is_tracked_separately_from_regular_metered_traffic() {
    let (rt, dir) = (rt(), tmp("boost-split"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_boost", State::Downloading, |r| r.held = 0);
    put(&d, "dl_cell", State::Downloading, |r| r.held = 0);
    d.account(SEC, false); // baseline
    // Boost downloads 1000 bytes over Wi-Fi + 300 bytes fetched over Boost mobile.
    d.update("dl_boost", |r, l| {
        r.held = 1000;
        l.mobile_bytes.fetch_add(300, Ordering::Relaxed);
    })
    .unwrap();
    d.account(SEC, false);
    // Regular cellular downloads 500 bytes with no Boost mobile bytes.
    set_held(&d, "dl_cell", 500);
    d.account(SEC, true);
    let sb = snap(&d, "dl_boost");
    assert_eq!(sb["session_bytes"].as_u64(), Some(1000));
    assert_eq!(sb["bytes_wifi"].as_u64(), Some(700));
    assert_eq!(sb["bytes_mobile"].as_u64(), Some(300));
    assert_eq!(sb["boost_mobile_bytes"].as_u64(), Some(300));
    let sc = snap(&d, "dl_cell");
    assert_eq!(sc["session_bytes"].as_u64(), Some(500));
    assert_eq!(sc["bytes_wifi"].as_u64(), Some(0));
    assert_eq!(sc["bytes_mobile"].as_u64(), Some(500));
    assert_eq!(sc["boost_mobile_bytes"].as_u64(), Some(0));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn accounting_recreates_missing_live_and_advances_its_baseline() {
    let (rt, dir) = (rt(), tmp("missing_account"));
    let d = manager(&rt, &dir, &[]);
    put(&d, "dl_d", State::Downloading, |r| r.held = 1200);
    d.inner.lock().live.remove("dl_d");
    d.account(SEC, true);
    assert_eq!(d.inner.lock().live.get("dl_d").unwrap().acct, Some(1200));
    set_held(&d, "dl_d", 1600);
    d.account(SEC, false);
    let s = snap(&d, "dl_d");
    assert_eq!((s["active_secs"].as_i64(), s["session_bytes"].as_u64()), (Some(2), Some(400)));
    assert_eq!((s["bytes_wifi"].as_u64(), s["bytes_mobile"].as_u64()), (Some(400), Some(0)));
    let _ = std::fs::remove_dir_all(&dir);
}

/// A lookup may create missing runtime state only if the saved job exists.
#[test]
fn borrow_live_missing_rows_and_insertions() {
    let (rt, dir) = (rt(), tmp("update_missing"));
    let d = manager(&rt, &dir, &[]);
    let id = "dl_0123456789abcdef0123456789abcdef";
    let other = "dl_0123456789abcdef0123456789abcdee";
    put(&d, other, State::Finished, |_| {});
    let turn = d.inner.lock().live[other].turn.clone();
    assert_eq!(d.update(id, |_, _| panic!("missing row")), None::<()>);
    assert!(!d.inner.lock().live.contains_key(id));
    put(&d, id, State::Downloading, |r| r.held = 30);
    d.inner.lock().live.remove(id);
    let initial = d.update(id, |r, l| {
        assert_eq!((r.id.as_str(), r.held, l.acct), (id, 30, None));
        r.held += 12;
        l.acct = Some(r.held);
        l.turn.clone()
    }).unwrap();
    assert_eq!(d.update(id, |r, l| {
        assert!(Arc::ptr_eq(&initial, &l.turn));
        (r.held, l.acct)
    }), Some((42, Some(42))));
    {
        let mut inner = d.inner.lock();
        assert_eq!(inner.live.len(), 2);
        assert!(Arc::ptr_eq(&turn, &inner.live[other].turn));
        assert_eq!(inner.live[other].acct, None);
        inner.records.remove(id);
    }
    assert_eq!(d.update(id, |_, _| panic!("stale live entry")), None::<()>);
    assert!(Arc::ptr_eq(&initial, &d.inner.lock().live[id].turn));
    let _ = std::fs::remove_dir_all(&dir);
}
