//! One-shot adapter for the trusted loopback fixtures in experiments/engines.
use maglev_core::{MaglevEngine, NativeConfig};
use std::{env, error::Error, fs, path::Path, thread, time::Duration};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn local_url(url: &str, path: &str) -> bool {
    url.strip_prefix("http://127.0.0.1:")
        .and_then(|value| value.strip_suffix(path))
        .and_then(|port| port.parse::<u16>().ok())
        .is_some_and(|port| port > 0)
}

fn check_torrent(source: &str) -> Result<()> {
    if !Path::new(source).is_absolute() || !source.ends_with(".torrent") {
        return Err("expected the local HTTP fixture or an absolute fixture.torrent path".into());
    }
    let bytes = fs::read(source)?;
    let meta = librqbit::torrent_from_bytes(&bytes)?;
    let announce = meta.announce.as_ref().ok_or("missing tracker")?;
    let tracker = std::str::from_utf8(announce.as_ref())?;
    let isolated = env::var("MAGLEV_TORRENT_BIND").as_deref() == Ok("198.51.100.1")
        && fs::read_to_string("/proc/net/dev").ok().is_some_and(|dev| {
            dev.lines()
                .skip(2)
                .filter_map(|l| l.split_once(':').map(|(name, _)| name.trim()))
                .eq(["lo"])
        });
    let fixture_tracker = local_url(tracker, "/announce")
        || (isolated
            && tracker
                .strip_prefix("http://198.51.100.1:")
                .and_then(|s| s.strip_suffix("/announce"))
                .and_then(|s| s.parse::<u16>().ok())
                .is_some_and(|p| p > 0));
    if !fixture_tracker
        || !meta.announce_list.is_empty()
        || !meta.url_list.is_empty()
        || !meta.info.data.private
        || meta.info.data.files.is_some()
        || meta.info.data.name.as_ref().map(|n| n.as_ref()) != Some(b"payload.bin".as_slice())
    {
        return Err("expected a single-file private torrent with one loopback tracker".into());
    }
    Ok(())
}

fn main() -> Result<()> {
    let [_, source, output]: [String; 3] = env::args()
        .collect::<Vec<_>>()
        .try_into()
        .map_err(|_| "usage: bench_engine SOURCE ABS_OUTPUT_DIR")?;
    let http = local_url(&source, "/payload.bin") || local_url(&source, "/start");
    if !http {
        check_torrent(&source)?;
    }
    let dir = Path::new(&output);
    if !dir.is_absolute() {
        return Err("output path must be absolute".into());
    }
    fs::create_dir_all(dir)?;
    if fs::read_dir(dir)?.next().is_some() {
        return Err("expected an empty output directory".into());
    }
    let config = NativeConfig {
        enable_upnp: false,
        enable_dht: false,
        enable_lsd: false,
        enable_pex: false,
        ..NativeConfig::default()
    };
    let state = dir.join(".maglev");
    let engine = MaglevEngine::new(
        &serde_json::to_string(&config)?,
        state.to_str().unwrap(),
        &output,
    )?;
    // Direct filesystem output has no Android staging copy. Local free-space checks still run.
    engine.set_target_free(
        maglev_core::http_dl::driver::TARGET_NOT_STAGING,
        Default::default(),
    );
    engine.set_transfers_allowed(true, maglev_core::engine::STARTUP_HOLD)?;
    let (group, id) = if http {
        let parts = env::var("MAGLEV_PARTS")
            .unwrap_or_else(|_| "0".into())
            .parse::<u32>()?;
        if parts > 256 {
            return Err("MAGLEV_PARTS must be between 0 (Auto) and 256".into());
        }
        let options = serde_json::json!({"allow_lan": true, "segments": parts});
        (
            "downloads",
            engine.add_download(&source, &options.to_string())?.id,
        )
    } else {
        ("torrents", engine.add_torrent(&source, "{}")?.id)
    };
    loop {
        let list = engine.list()?;
        let row = list[group]
            .as_array()
            .and_then(|rows| rows.iter().find(|row| row["id"] == id))
            .ok_or("transfer missing from the engine snapshot")?;
        if row["state"] == "finished" || row["finished"] == true {
            break;
        }
        if matches!(
            row["state"].as_str(),
            Some("error" | "needs_link" | "paused" | "gone")
        ) {
            return Err(format!("transfer stopped: {row}").into());
        }
        thread::sleep(Duration::from_millis(5));
    }
    // Finish at publication or verified torrent completion. A persistent session's
    // explicit shutdown adds a fixed grace period for other tasks and seeds.
    if !dir.join("payload.bin").is_file() {
        return Err("missing completed payload.bin".into());
    }
    Ok(())
}
