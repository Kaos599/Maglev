//! JNI exports for `com.maglev.engine.NativeCore`.
//!
//! Every export is a thin wrapper: read the arguments, run the engine call inside `catch_unwind`,
//! and return a JSON `Result` envelope string. Nothing here throws a Java exception.
//! The Kotlin externs are `@JvmStatic`, so each function receives a `JClass`.

use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, LazyLock};

use jni::objects::{JByteArray, JByteBuffer, JClass, JObject, JShortArray, JString, JValue};
use jni::sys::{jboolean, jint, jlong, jstring};
use jni::JNIEnv;
use parking_lot::Mutex;

use crate::engine::{notify_torrent_pause_all, parse_saved_elsewhere, MaglevEngine, TorrentTicketFinish};
use crate::error::{ok_empty, ok_envelope, panic_envelope, result_envelope, EngineError};
use crate::mp3::{Mp3Encoder, Mp3Error, Mp3Spec};
use crate::mp4_tags::{Mp4TagError, Mp4Tags};
use crate::ogg_opus::{OpusError, OpusFile, SongTags};
use crate::simd::MATRIX_SIZE;

static ENGINE: Mutex<Option<Arc<MaglevEngine>>> = Mutex::new(None);
static INIT_LOCK: Mutex<()> = Mutex::new(());

fn guarded(f: impl FnOnce() -> String) -> String {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| panic_envelope())
}

fn with_engine(f: impl FnOnce(&Arc<MaglevEngine>) -> String) -> String {
    // Clone the Arc out so the global lock is not held while the call blocks.
    let engine = ENGINE.lock().clone();
    match engine {
        Some(e) => f(&e),
        None => EngineError::not_initialized().to_json(),
    }
}

fn read_str(env: &mut JNIEnv, s: &JString) -> Option<String> {
    env.get_string(s).ok().map(String::from)
}

fn bad_argument() -> String {
    EngineError::internal("The app sent the engine something it couldn't read").to_json()
}

fn reply(env: &mut JNIEnv, out: &str) -> jstring {
    match env.new_string(out) {
        Ok(s) => s.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

/// Resolve the same root as StorageManager.isStagingPath, including the
/// internal fallback. The default download directory can be unrelated.
/// EngineHost attaches its application context before either startup path.
/// The app keeps com.maglev.engine.** names in release builds.
fn staging_root(env: &mut JNIEnv) -> Option<std::path::PathBuf> {
    let context = env.get_static_field(
        "com/maglev/engine/EngineHost", "ctx", "Landroid/content/Context;",
    ).ok()?.l().ok()?;
    if context.is_null() {
        return None;
    }
    let storage = env.get_static_field(
        "com/maglev/engine/storage/StorageManager", "INSTANCE",
        "Lcom/maglev/engine/storage/StorageManager;",
    ).ok()?.l().ok()?;
    let dir = env.call_method(
        storage, "stagingDir", "(Landroid/content/Context;)Ljava/io/File;",
        &[JValue::Object(&context)],
    ).ok()?.l().ok()?;
    let path = env.call_method(dir, "getAbsolutePath", "()Ljava/lang/String;", &[]).ok()?.l().ok()?;
    let root = std::path::PathBuf::from(read_str(env, &JString::from(path))?);
    (root.is_absolute() && root.parent().is_some()).then_some(root)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeInit(
    mut env: JNIEnv,
    _class: JClass,
    config_json: JString,
    session_dir: JString,
    default_download_dir: JString,
) -> jstring {
    // Core logs (info and above) go to logcat under the tag `MaglevCore`; once per process.
    crate::android_log::init();
    let args = (
        read_str(&mut env, &config_json),
        read_str(&mut env, &session_dir),
        read_str(&mut env, &default_download_dir),
    );
    let out = match args {
        (Some(cfg), Some(dir), Some(dl)) => guarded(|| {
            let _init = INIT_LOCK.lock();
            if let Some(existing) = ENGINE.lock().clone() {
                return ok_envelope(&existing.init_result());
            }
            let staging = match staging_root(&mut env) {
                Some(root) => crate::news::Staging::Root(root),
                None => {
                    // A reminder lookup must never prevent the engine starting.
                    let _ = env.exception_clear();
                    crate::news::Staging::Unknown
                }
            };
            match MaglevEngine::new_with_staging(&cfg, &dir, &dl, staging) {
                Ok(engine) => {
                    let r = ok_envelope(&engine.init_result());
                    *ENGINE.lock() = Some(engine);
                    r
                }
                Err(e) => e.to_json(),
            }
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Whether access to all files can be given on this phone and is off. Process-wide.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetAllFilesAccessOff(
    mut env: JNIEnv,
    _class: JClass,
    off: jni::sys::jboolean,
) -> jstring {
    let out = guarded(|| {
        crate::folder_access::set_access_off(off != 0);
        ok_empty()
    });
    reply(&mut env, &out)
}

/// Whether Android calls this phone low on memory, for the engine the next `nativeInit` starts. Process-wide.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetLowMemory(
    mut env: JNIEnv,
    _class: JClass,
    low: jni::sys::jboolean,
) -> jstring {
    let out = guarded(|| {
        crate::http_dl::stream::set_low_memory(low != 0);
        ok_empty()
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeShutdown(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| {
        let _init = INIT_LOCK.lock();
        let engine = ENGINE.lock().take();
        match engine {
            Some(e) => result_envelope(e.shutdown()),
            None => ok_empty(),
        }
    });
    reply(&mut env, &out)
}

/// Boost: the mobile network handle Kotlin holds (0 for none). Turning it off cancels every mobile connection,
/// those still connecting too, before this returns. Process-wide; needs no engine.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetBoostNetwork(
    mut env: JNIEnv,
    _class: JClass,
    handle: jni::sys::jlong,
) -> jstring {
    let out = guarded(|| {
        crate::boost::set_network(handle as u64);
        ok_empty()
    });
    reply(&mut env, &out)
}

/// Boost's setting and mobile data limit: `{"enabled", "limit_bytes", "period": "day"|"month", "month_start_day"}`.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetBoostLimit(
    mut env: JNIEnv,
    _class: JClass,
    json: JString,
) -> jstring {
    let out = guarded(|| {
        let Some(raw) = read_str(&mut env, &json) else { return bad_argument() };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) else { return bad_argument() };
        let limit = v["limit_bytes"].as_u64().unwrap_or(1_000_000_000);
        let period = if v["period"] == "month" { crate::boost::Period::Month } else { crate::boost::Period::Day };
        let start = v["month_start_day"].as_u64().unwrap_or(1) as u32;
        crate::boost::set_enabled(v["enabled"].as_bool().unwrap_or(false));
        crate::boost::set_limit(limit, period, start);
        ok_empty()
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResetBoostCount(mut env: JNIEnv, _class: JClass) -> jstring {
    let out = guarded(|| {
        crate::boost::reset_count();
        ok_empty()
    });
    reply(&mut env, &out)
}

/// What Kotlin's Boost controller polls: handle, whether a download wants Boost, the limit, the count, the speed.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeBoostStatus(mut env: JNIEnv, _class: JClass) -> jstring {
    let out = guarded(|| crate::error::ok_envelope(&crate::boost::status_json()));
    reply(&mut env, &out)
}

/// An empty token forgets the account. Only the account-aware exports can install a credential.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetDebridToken(
    mut env: JNIEnv,
    _class: JClass,
    service: JString,
    token: JString,
    validated: jboolean,
) -> jstring {
    let out = guarded(|| {
        let (Some(service), Some(token)) = (read_str(&mut env, &service), read_str(&mut env, &token)) else {
            return bad_argument();
        };
        if !token.trim().is_empty() || validated != 0 {
            return EngineError::new(crate::error::ErrorCode::InvalidArgument, "Restore the saved debrid account with its account ID").to_json();
        }
        let _init = INIT_LOCK.lock();
        match crate::debrid::Service::parse(&service) {
            Some(svc) => {
                let engine = ENGINE.lock().clone();
                if let Some(e) = engine {
                    e.debrid_forget_account(svc);
                } else {
                    crate::debrid::tokens::TOKENS.set(svc, "");
                }
                ok_empty()
            }
            None => EngineError::new(crate::error::ErrorCode::InvalidArgument, "Unknown debrid service").to_json(),
        }
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSuspendDebridSessions(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| {
        // Called from the credential save callback with INIT_LOCK already held.
        // Only touch the token registry. Disconnecting would cancel retained jobs.
        crate::debrid::tokens::TOKENS.suspend_all();
        ok_empty()
    });
    reply(&mut env, &out)
}

/// While Kotlin asks a service about a saved key with no recorded account, that service's jobs wait here instead of
/// asking for a sign-in.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeHoldDebridAccount(
    mut env: JNIEnv,
    _class: JClass,
    service: JString,
    held: jboolean,
) -> jstring {
    let out = guarded(|| {
        let Some(service) = read_str(&mut env, &service) else { return bad_argument() };
        let _init = INIT_LOCK.lock();
        with_engine(|engine| result_envelope(engine.debrid_hold_account(&service, held != 0)))
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRestoreDebridAccount(
    mut env: JNIEnv,
    _class: JClass,
    service: JString,
    token: JString,
    account_id: JString,
) -> jstring {
    let out = guarded(|| {
        let (Some(service), Some(token), Some(account_id)) = (
            read_str(&mut env, &service),
            read_str(&mut env, &token),
            read_str(&mut env, &account_id),
        ) else {
            return bad_argument();
        };
        let _init = INIT_LOCK.lock();
        with_engine(|engine| result_envelope(engine.debrid_restore_account(&service, &token, &account_id)))
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeCommitDebridAccount(
    mut env: JNIEnv,
    _class: JClass,
    service: JString,
    token: JString,
    account_id: JString,
    plan: JString,
    save_credential: JObject,
) -> jstring {
    let out = guarded(|| {
        let (Some(service), Some(token), Some(account_id), Some(plan)) = (
            read_str(&mut env, &service),
            read_str(&mut env, &token),
            read_str(&mut env, &account_id),
            read_str(&mut env, &plan),
        ) else {
            return bad_argument();
        };
        // Shutdown must not remove the engine between the vault save and account publication.
        let _init = INIT_LOCK.lock();
        let Some(engine) = ENGINE.lock().clone() else {
            return EngineError::not_initialized().to_json();
        };
        result_envelope(engine.debrid_commit_account(&service, &token, &account_id, &plan, || {
            let saved = env.call_method(&save_credential, "getAsBoolean", "()Z", &[]).and_then(|v| v.z());
            if env.exception_check().unwrap_or(false) {
                let _ = env.exception_clear();
            }
            saved.unwrap_or(false)
        }))
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResolveMetadata(
    mut env: JNIEnv,
    _class: JClass,
    source: JString,
    timeout_ms: jlong,
) -> jstring {
    let out = match read_str(&mut env, &source) {
        Some(s) => guarded(|| {
            with_engine(|e| result_envelope(e.resolve_metadata(&s, timeout_ms as i64)))
        }),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResolveActivity(
    mut env: JNIEnv,
    _class: JClass,
    info_hash: JString,
) -> jstring {
    let out = match read_str(&mut env, &info_hash) {
        Some(h) => guarded(|| with_engine(|e| result_envelope(e.resolve_activity(&h)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeCancelResolve(
    mut env: JNIEnv,
    _class: JClass,
    info_hash: JString,
) -> jstring {
    let out = match read_str(&mut env, &info_hash) {
        Some(h) => guarded(|| {
            with_engine(|e| match e.cancel_resolve(&h) {
                Ok(()) => ok_empty(),
                Err(err) => err.to_json(),
            })
        }),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddTorrent(
    mut env: JNIEnv,
    _class: JClass,
    source: JString,
    options_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &source), read_str(&mut env, &options_json)) {
        (Some(s), Some(o)) => guarded(|| with_engine(|e| result_envelope(e.add_torrent(&s, &o)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRecoverTorrentAdd(
    mut env: JNIEnv,
    _class: JClass,
    ticket: JString,
) -> jstring {
    let out = match read_str(&mut env, &ticket) {
        Some(ticket) => guarded(|| with_engine(|e| result_envelope(e.recover_torrent_add(&ticket)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// This probe is required before Android can issue any ticketed adds.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeTorrentTicketAbiVersion(
    _env: JNIEnv,
    _class: JClass,
) -> jint {
    3
}

/// Called on the tapping thread. This path must never take the engine or metadata locks.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNotifyTorrentPauseAll(
    _env: JNIEnv,
    _class: JClass,
    epoch: jlong,
) {
    if epoch >= 0 {
        notify_torrent_pause_all(epoch as u64);
    }
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeFinishTorrentAddV3(
    mut env: JNIEnv,
    _class: JClass,
    ticket: JString,
    pause_for_all: jboolean,
    abandon: jboolean,
) -> jint {
    let Some(ticket) = read_str(&mut env, &ticket) else { return TorrentTicketFinish::Failed as jint };
    let engine = ENGINE.lock().clone();
    // A primitive acknowledgement cannot fail allocating a Java string after release.
    catch_unwind(AssertUnwindSafe(|| {
        engine.map_or(TorrentTicketFinish::Failed, |e| {
            e.finish_torrent_add(&ticket, pause_for_all != 0, abandon != 0)
        })
    })).unwrap_or(TorrentTicketFinish::Failed) as jint
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeListTorrents(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| with_engine(|e| crate::error::owned_result_envelope(e.list())));
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeGetDetail(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.detail(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativePause(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.pause(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativePauseByHand(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.pause_by_hand(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResume(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.resume(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResumeAnyway(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.resume_anyway(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRecheck(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    user: jboolean,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.recheck(&id, user != 0)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResumeRestoredTorrent(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    instance: JString,
    staging_freed_at_stop: jboolean,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &instance)) {
        (Some(id), Some(instance)) => guarded(|| {
            with_engine(|e| result_envelope(e.resume_restored(&id, &instance, staging_freed_at_stop != 0)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRecheckRestoredTorrent(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    instance: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &instance)) {
        (Some(id), Some(instance)) => guarded(|| with_engine(|e| result_envelope(e.recheck_restored(&id, &instance)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDeleteInstance(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    delete_files: jboolean,
    transfer_instance: JString,
    only_unfinished: jboolean,
    saved_elsewhere: JString,
) -> jstring {
    let args = (
        read_str(&mut env, &id),
        read_str(&mut env, &transfer_instance),
        read_str(&mut env, &saved_elsewhere),
    );
    let out = match args {
        (Some(id), Some(instance), Some(saved)) => guarded(|| {
            with_engine(|e| {
                result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| {
                    e.delete_instance(&id, delete_files != 0, &instance, only_unfinished != 0, &saved)
                }))
            })
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetIncludedFiles(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    indices_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &indices_json)) {
        (Some(id), Some(ix)) => guarded(|| {
            with_engine(|e| result_envelope(e.set_included_files(&id, &ix)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetFilePriorities(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    priorities_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &priorities_json)) {
        (Some(id), Some(json)) => guarded(|| {
            with_engine(|e| result_envelope(e.set_file_priorities(&id, &json)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeProveFiles(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    files_json: JString,
    transfer_instance: JString,
    saved_elsewhere: JString,
) -> jstring {
    let args = (
        read_str(&mut env, &id),
        read_str(&mut env, &files_json),
        read_str(&mut env, &transfer_instance),
        read_str(&mut env, &saved_elsewhere),
    );
    let out = match args {
        (Some(id), Some(files), Some(instance), Some(saved)) => guarded(|| {
            with_engine(|e| {
                result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| {
                    e.prove_files(&id, &files, &instance, &saved)
                }))
            })
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRemoveFiles(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    files_json: JString,
    transfer_instance: JString,
    saved_elsewhere: JString,
) -> jstring {
    let args = (
        read_str(&mut env, &id),
        read_str(&mut env, &files_json),
        read_str(&mut env, &transfer_instance),
        read_str(&mut env, &saved_elsewhere),
    );
    let out = match args {
        (Some(id), Some(files), Some(instance), Some(saved)) => guarded(|| {
            with_engine(|e| {
                result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| {
                    e.remove_files(&id, &files, &instance, &saved)
                }))
            })
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetTorrentStopWhenDone(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    value_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &value_json)) {
        (Some(id), Some(json)) => guarded(|| {
            with_engine(|e| result_envelope(e.set_torrent_stop_when_done(&id, &json)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetTorrentLimits(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    limits_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &limits_json)) {
        (Some(id), Some(json)) => guarded(|| {
            with_engine(|e| result_envelope(e.set_torrent_limits(&id, &json)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMoveStorage(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    dest_dir: JString,
    saved_elsewhere: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &dest_dir), read_str(&mut env, &saved_elsewhere)) {
        (Some(id), Some(dest), Some(saved)) => guarded(|| {
            with_engine(|e| result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| e.move_unshared(&id, &dest, &saved))))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeReannounce(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.reannounce(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddTrackers(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    urls_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &urls_json)) {
        (Some(id), Some(urls)) => guarded(|| {
            with_engine(|e| result_envelope(e.add_trackers(&id, &urls)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRemoveTracker(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    url: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &url)) {
        (Some(id), Some(url)) => guarded(|| {
            with_engine(|e| result_envelope(e.remove_tracker(&id, &url)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeExportTorrent(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    dest_path: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &dest_path)) {
        (Some(id), Some(dest)) => guarded(|| {
            with_engine(|e| result_envelope(e.export_torrent(&id, &dest)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetHealth(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    tag: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &tag)) {
        (Some(id), Some(tag)) => guarded(|| with_engine(|e| result_envelope(e.set_health(&id, &tag)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// `nativeSetRetrying(idsJson)`: a JSON array of the link download ids Kotlin's AutoRetry has a retry scheduled for,
/// replacing the last list. The resume admission counts a download in an error only while it is in this list.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetRetrying(
    mut env: JNIEnv,
    _class: JClass,
    ids_json: JString,
) -> jstring {
    let out = match read_str(&mut env, &ids_json).and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok()) {
        Some(ids) => guarded(|| {
            with_engine(|e| {
                e.set_retrying(ids);
                ok_empty()
            })
        }),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Replace the per-pick space snapshot. A default of -3 retains the last default reading.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetTargetFree(
    mut env: JNIEnv,
    _class: JClass,
    bytes: jlong,
    picked_json: JString,
) -> jstring {
    let out = guarded(|| {
        let Some(raw) = read_str(&mut env, &picked_json) else { return bad_argument() };
        let Ok(picked) = serde_json::from_str(&raw) else { return bad_argument() };
        with_engine(|e| {
            e.set_target_free(bytes, picked);
            ok_empty()
        })
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeReleaseToHealth(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.release_to_health(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeScanFileHealth(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| with_engine(|e| {
        e.settle_move_ons();
        result_envelope(e.scan_file_health_now())
    }));
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeFilesInUse(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    paths_json: JString,
    saved_elsewhere: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &paths_json), read_str(&mut env, &saved_elsewhere)) {
        (Some(id), Some(paths), Some(saved)) => {
            guarded(|| with_engine(|e| result_envelope(e.files_in_use(&id, &paths, &saved))))
        }
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeCheckSaved(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    folder: JString,
    unproven: jboolean,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &folder)) {
        (Some(id), Some(folder)) => guarded(|| with_engine(|e| result_envelope(e.check_saved(&id, &folder, unproven != 0)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeShareFromSaved(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    folder: JString,
    unproven: jboolean,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &folder)) {
        (Some(id), Some(folder)) => guarded(|| with_engine(|e| result_envelope(e.share_from_saved(&id, &folder, unproven != 0)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeFileHealth(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.file_health(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResolveFiles(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    action: JString,
    indices_json: JString,
    dir: JString,
    selection_json: JString,
    saved_elsewhere: JString,
) -> jstring {
    let args = (
        read_str(&mut env, &id),
        read_str(&mut env, &action),
        read_str(&mut env, &indices_json),
        read_str(&mut env, &dir),
        read_str(&mut env, &selection_json),
        read_str(&mut env, &saved_elsewhere),
    );
    let out = match args {
        (Some(id), Some(action), Some(ix), Some(dir), Some(selection), Some(saved)) => guarded(|| {
            with_engine(|e| {
                result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| {
                    e.resolve_files_checked(&id, &action, &ix, &dir, &selection, &saved)
                }))
            })
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetGlobalLimits(
    mut env: JNIEnv,
    _class: JClass,
    down_bps: jlong,
    up_bps: jlong,
) -> jstring {
    let out = guarded(|| {
        with_engine(|e| result_envelope(e.set_global_limits(down_bps as i64, up_bps as i64)))
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeApplyConfig(
    mut env: JNIEnv,
    _class: JClass,
    config_json: JString,
) -> jstring {
    let out = match read_str(&mut env, &config_json) {
        Some(c) => guarded(|| with_engine(|e| result_envelope(e.apply_config(&c)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeGetEffectiveConfig(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| with_engine(|e| ok_envelope(&e.effective_config())));
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetTransfersAllowed(
    mut env: JNIEnv,
    _class: JClass,
    allowed: jboolean,
    reason: JString,
) -> jstring {
    let out = match read_str(&mut env, &reason) {
        Some(r) => guarded(|| {
            with_engine(|e| result_envelope(e.set_transfers_allowed(allowed != 0, &r)))
        }),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Whether the active network is metered. Splits the bytes an item moved; never pauses anything.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetNetworkMetered(
    mut env: JNIEnv,
    _class: JClass,
    metered: jboolean,
) -> jstring {
    let out = guarded(|| {
        with_engine(|e| {
            e.set_network_metered(metered != 0);
            result_envelope(Ok(()))
        })
    });
    reply(&mut env, &out)
}

/// The next `nativeInit` builds the session without DHT, the listening socket, local
/// discovery and trackers (the VPN rule blocks transfers). Needs no engine: Kotlin sets it before it starts one.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetNetworkOff(
    mut env: JNIEnv,
    _class: JClass,
    off: jboolean,
) -> jstring {
    let out = guarded(|| {
        crate::engine::set_network_off(off != 0);
        ok_empty()
    });
    reply(&mut env, &out)
}

/// The default network changed to another live network. Link downloads reconnect.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNetworkChanged(mut env: JNIEnv, _class: JClass) -> jstring {
    let out = guarded(|| {
        with_engine(|e| {
            e.network_changed();
            result_envelope(Ok(()))
        })
    });
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeGetPieceBitfield(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    out: JByteBuffer,
) -> jint {
    let id = match read_str(&mut env, &id) {
        Some(id) => id,
        None => return 0,
    };
    let addr = match env.get_direct_buffer_address(&out) {
        Ok(a) if !a.is_null() => a,
        _ => return 0,
    };
    match env.get_direct_buffer_capacity(&out) {
        Ok(cap) if cap >= MATRIX_SIZE => {}
        _ => return 0,
    }
    let written = catch_unwind(AssertUnwindSafe(|| {
        let engine = ENGINE.lock().clone();
        let engine = match engine {
            Some(e) => e,
            None => return 0,
        };
        let mut grid = [0u8; MATRIX_SIZE];
        if !engine.piece_bitfield(&id, &mut grid) {
            return 0;
        }
        // SAFETY: `addr` points at a direct ByteBuffer whose capacity was checked to be at least
        // MATRIX_SIZE bytes, and the buffer stays alive for the duration of this call.
        unsafe { std::ptr::copy_nonoverlapping(grid.as_ptr(), addr, MATRIX_SIZE) };
        MATRIX_SIZE as jint
    }));
    written.unwrap_or(0)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeStreamUrl(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    file_index: jint,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.stream_url(&id, file_index)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeVersion(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(MaglevEngine::version);
    reply(&mut env, &out)
}

// ---- URL downloads ----------------------------------------------------

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeProbeUrl(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
    timeout_ms: jlong,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| {
            with_engine(|e| result_envelope(e.probe_url(&u, &o, timeout_ms as i64)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeProbeStream(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
    timeout_ms: jlong,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| {
            with_engine(|e| result_envelope(e.probe_stream(&u, &o, timeout_ms as i64)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// The connection test of pull request builds (`debug/ConnectionTest.kt`). The answer holds the request's header
/// values for Kotlin to send the same request; Kotlin never passes them on.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeTestConnection(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
    timeout_ms: jlong,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| {
            with_engine(|e| result_envelope(e.test_connection(&u, &o, timeout_ms as i64)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// `error_message` is an empty string when there is none.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeFinishMux(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    ok: jboolean,
    error_message: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &error_message)) {
        (Some(id), Some(m)) => guarded(|| {
            with_engine(|e| result_envelope(e.finish_mux(&id, ok != 0, &m)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Kotlin didn't try the join: the download keeps everything for Retry.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeStopMux(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    message: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &message)) {
        (Some(id), Some(m)) => guarded(|| with_engine(|e| result_envelope(e.stop_mux(&id, &m)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDownloadConflict(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| with_engine(|e| result_envelope(e.download_conflict(&u, &o)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddDownload(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| with_engine(|e| result_envelope(e.add_download(&u, &o)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativePauseDownload(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.pause_download(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativePauseDownloadByHand(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.pause_download_by_hand(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResumeDownload(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.resume_download(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResumeRestoredDownload(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    instance: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &instance)) {
        (Some(id), Some(instance)) => guarded(|| with_engine(|e| result_envelope(e.resume_restored_download(&id, &instance)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResolveExistingDownload(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    action: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &action)) {
        (Some(id), Some(a)) => guarded(|| with_engine(|e| result_envelope(e.resolve_existing_download(&id, &a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeResumeDownloadAnyway(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.resume_download_anyway(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRetryDownload(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    auto: jboolean,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.retry_download(&id, auto != 0)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDownloadAgain(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    transfer_instance: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &transfer_instance)) {
        (Some(id), Some(instance)) => guarded(|| with_engine(|e| result_envelope(e.download_again(&id, &instance)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRemoveDownloadInstance(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    delete_files: jboolean,
    transfer_instance: JString,
    only_unfinished: jboolean,
    delete_current_file: jboolean,
    saved_elsewhere: JString,
) -> jstring {
    let args = (
        read_str(&mut env, &id),
        read_str(&mut env, &transfer_instance),
        read_str(&mut env, &saved_elsewhere),
    );
    let out = match args {
        (Some(id), Some(instance), Some(saved)) => guarded(|| {
            with_engine(|e| {
                result_envelope(parse_saved_elsewhere(&saved).and_then(|saved| {
                    e.remove_download_instance(&id, delete_files != 0, &instance, only_unfinished != 0, delete_current_file != 0, &saved)
                }))
            })
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Which address and area ask for the sign-in of a waiting download. `null` when a saved password can't answer.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDownloadSignInAsking(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.download_sign_in_asking(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// The same for a link that isn't a download yet (Add a link).
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeLinkSignInAsking(
    mut env: JNIEnv,
    _class: JClass,
    url: JString,
    options_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &url), read_str(&mut env, &options_json)) {
        (Some(u), Some(o)) => guarded(|| with_engine(|e| result_envelope(e.link_sign_in_asking(&u, &o)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Answers it once. `password` is UTF-8 bytes, so that Kotlin can wipe its own copy.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDownloadSignIn(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    origin: JString,
    realm: JString,
    username: JString,
    password: JByteArray,
) -> jstring {
    let secret = env.convert_byte_array(&password).ok().and_then(|b| String::from_utf8(b).ok());
    let out = match (
        read_str(&mut env, &id),
        read_str(&mut env, &origin),
        read_str(&mut env, &realm),
        read_str(&mut env, &username),
        secret,
    ) {
        (Some(id), Some(origin), Some(realm), Some(user), Some(secret)) => guarded(|| {
            let at = crate::http_dl::sign_in::Asking { origin, realm };
            with_engine(|e| result_envelope(e.download_sign_in(&id, &at, &user, &secret)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeRefreshDownloadUrl(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    url: JString,
    options_json: JString,
) -> jstring {
    let out = match (
        read_str(&mut env, &id),
        read_str(&mut env, &url),
        read_str(&mut env, &options_json),
    ) {
        (Some(id), Some(u), Some(o)) => guarded(|| {
            with_engine(|e| result_envelope(e.refresh_download_url(&id, &u, &o)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Kotlin hands the whole links its encrypted store keeps (`{"<id>": "<link>"}`) before `nativeInit`; the restore of
/// `session_dir`'s list takes them. Process-wide, needs no engine. The links are never echoed or logged.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetKeptLinks(
    mut env: JNIEnv,
    _class: JClass,
    session_dir: JString,
    links_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &session_dir), read_str(&mut env, &links_json)) {
        (Some(dir), Some(json)) => guarded(|| match serde_json::from_str::<HashMap<String, String>>(&json) {
            Ok(links) => {
                crate::http_dl::driver::set_kept_links(std::path::Path::new(&dir), links);
                ok_empty()
            }
            Err(_) => bad_argument(),
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// The whole links Kotlin's encrypted store should hold: `{gen}` when nothing changed since `since`, else
/// `{gen, links}`.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeKeptLinks(mut env: JNIEnv, _class: JClass, since: jlong) -> jstring {
    let out = guarded(|| with_engine(|e| ok_envelope(&e.kept_links(since))));
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAllowLanHost(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.allow_lan_host(&id)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSetDownloadLimits(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &json)) {
        (Some(id), Some(j)) => guarded(|| {
            with_engine(|e| result_envelope(e.set_download_limits(&id, &j)))
        }),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

// ---- debrid ----------------------------------------------------------------------------------------------

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddDebridTorrent(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
    b: JString,
) -> jstring {
    let out = match (read_str(&mut env, &a), read_str(&mut env, &b)) {
        (Some(a), Some(b)) => guarded(|| with_engine(|e| result_envelope(e.debrid_add(&a, &b)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Kotlin's progress of a sound conversion, in thousandths (negative = unknown). Returns the usual envelope; Kotlin
/// ignores it, because a download that is gone or no longer waiting is nothing to act on.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMuxProgress(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    permille: jint,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.set_mux_progress(&id, permille)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridJobAction(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
    b: JString,
) -> jstring {
    let out = match (read_str(&mut env, &a), read_str(&mut env, &b)) {
        (Some(a), Some(b)) => guarded(|| with_engine(|e| result_envelope(e.debrid_job_action(&a, &b)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridCancelJob(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
    child_instances_json: JString,
) -> jstring {
    let out = match (read_str(&mut env, &id), read_str(&mut env, &child_instances_json)) {
        (Some(id), Some(expected)) => guarded(|| with_engine(|e| result_envelope(e.debrid_cancel_job(&id, &expected)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridChooseFiles(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
    b: JString,
) -> jstring {
    let out = match (read_str(&mut env, &a), read_str(&mut env, &b)) {
        (Some(a), Some(b)) => guarded(|| with_engine(|e| result_envelope(e.debrid_choose_files(&a, &b)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridToTorrent(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_to_torrent(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridRefreshLink(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_refresh_link(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridCheck(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
    b: JString,
) -> jstring {
    let out = match (read_str(&mut env, &a), read_str(&mut env, &b)) {
        (Some(a), Some(b)) => guarded(|| with_engine(|e| result_envelope(e.debrid_check(&a, &b)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridSignInStart(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_signin_start(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridSignInPoll(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_signin_poll(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridSignInCancel(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_signin_cancel(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridCheckKey(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
    b: JString,
) -> jstring {
    let out = match (read_str(&mut env, &a), read_str(&mut env, &b)) {
        (Some(a), Some(b)) => guarded(|| with_engine(|e| result_envelope(e.debrid_check_key(&a, &b)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeDebridAccount(
    mut env: JNIEnv,
    _class: JClass,
    a: JString,
) -> jstring {
    let out = match read_str(&mut env, &a) {
        Some(a) => guarded(|| with_engine(|e| result_envelope(e.debrid_account(&a)))),
        _ => bad_argument(),
    };
    reply(&mut env, &out)
}

// ---- MP3 encoder handles ---------------------------------------------------------------------------------------
//
// Not JSON: a conversion sends many small chunks of sound, so these calls take and return plain values like
// `nativeGetPieceBitfield`. A handle is a number, not a pointer, so a stale one is refused instead of crashing.

type EncoderSlot = Arc<Mutex<Mp3Encoder>>;

static ENCODERS: LazyLock<Mutex<HashMap<i64, EncoderSlot>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_ENCODER: AtomicI64 = AtomicI64::new(1);

fn encoder(handle: i64) -> Option<EncoderSlot> {
    ENCODERS.lock().get(&handle).cloned()
}

/// The reply of `nativeMp3Encode` and `nativeMp3Finish`: 0 done, 1 the storage is full, 2 anything else.
const MP3_OK: jint = 0;
const MP3_NO_SPACE: jint = 1;
const MP3_FAILED: jint = 2;
/// `nativeMp4Tag` only: the file is not a plain MP4 the tag writer can rewrite.
const MP4_NOT_PLAIN: jint = 3;

fn mp3_reply(r: Result<(), Mp3Error>) -> jint {
    match r {
        Ok(()) => MP3_OK,
        Err(Mp3Error::NoSpace) => MP3_NO_SPACE,
        Err(_) => MP3_FAILED,
    }
}

/// Opens `path` (which must not exist) for an MP3 and returns a handle: 0 when that failed (bad settings or an
/// unwritable folder), -1 when the storage is full. `title`, `artist`, `album`, `lyrics` and `cover` may be empty;
/// `track` (the song's place on its album or in its playlist) and `track_total` are 0 when unknown.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp3Open(
    mut env: JNIEnv,
    _class: JClass,
    path: JString,
    sample_rate: jint,
    channels: jint,
    kbps: jint,
    title: JString,
    artist: JString,
    album: JString,
    track: jint,
    track_total: jint,
    lyrics: JString,
    cover: JByteArray,
) -> jlong {
    let (Some(path), Some(title), Some(artist), Some(album), Some(lyrics)) = (
        read_str(&mut env, &path),
        read_str(&mut env, &title),
        read_str(&mut env, &artist),
        read_str(&mut env, &album),
        read_str(&mut env, &lyrics),
    ) else {
        return 0;
    };
    let cover = env.convert_byte_array(&cover).unwrap_or_default();
    if sample_rate <= 0 || channels <= 0 || kbps < 0 {
        return 0;
    }
    let spec = Mp3Spec {
        sample_rate: sample_rate as u32,
        channels: channels as u32,
        kbps: kbps as u32,
        title,
        artist,
        album,
        track: track.max(0) as u32,
        track_total: track_total.max(0) as u32,
        lyrics,
        cover,
    };
    catch_unwind(AssertUnwindSafe(|| match Mp3Encoder::create(std::path::Path::new(&path), &spec) {
        Ok(enc) => {
            let handle = NEXT_ENCODER.fetch_add(1, Ordering::Relaxed);
            ENCODERS.lock().insert(handle, Arc::new(Mutex::new(enc)));
            handle
        }
        Err(Mp3Error::NoSpace) => -1,
        Err(_) => 0,
    }))
    .unwrap_or(0)
}

/// Encodes the first `count` samples of `pcm` (16-bit, interleaved for stereo) and writes the result to the file.
/// Not 0 means the encoder failed (1 the storage is full) or the handle is unknown; the caller then aborts.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp3Encode(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    pcm: JShortArray,
    count: jint,
) -> jint {
    let Some(slot) = encoder(handle) else { return MP3_FAILED };
    let have = env.get_array_length(&pcm).unwrap_or(0);
    if count < 0 || count > have {
        return MP3_FAILED;
    }
    let mut samples = vec![0i16; count as usize];
    if env.get_short_array_region(&pcm, 0, &mut samples).is_err() {
        return MP3_FAILED;
    }
    catch_unwind(AssertUnwindSafe(|| mp3_reply(slot.lock().encode(&mut samples)))).unwrap_or(MP3_FAILED)
}

/// Writes the last frames and the header and closes the file. The handle is gone afterwards, whatever the result.
/// Replies like `nativeMp3Encode`.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp3Finish(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jint {
    let Some(slot) = ENCODERS.lock().remove(&handle) else { return MP3_FAILED };
    catch_unwind(AssertUnwindSafe(|| match Arc::try_unwrap(slot) {
        Ok(m) => mp3_reply(m.into_inner().finish()),
        // Another call still holds it (a bug in the caller): refuse rather than wait.
        Err(_) => MP3_FAILED,
    }))
    .unwrap_or(MP3_FAILED)
}

/// Drops the encoder without finishing it. Kotlin deletes the half-written file. Safe to call twice.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp3Abort(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    let slot = ENCODERS.lock().remove(&handle);
    let _ = catch_unwind(AssertUnwindSafe(move || drop(slot)));
}

// ---- Opus writer handles ---------------------------------------------------------------------------------------
//
// Same shape as the MP3 handles above: a number, not a pointer, and the lock is per writer.

type OpusSlot = Arc<Mutex<OpusFile>>;

static OPUS_WRITERS: LazyLock<Mutex<HashMap<i64, OpusSlot>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static NEXT_OPUS_WRITER: AtomicI64 = AtomicI64::new(1);

fn opus_reply(r: Result<(), OpusError>) -> jint {
    match r {
        Ok(()) => MP3_OK,
        Err(OpusError::NoSpace) => MP3_NO_SPACE,
        Err(_) => MP3_FAILED,
    }
}

/// Opens `path` (which must not exist) for an Ogg Opus file and writes its header pages. `head` is the OpusHead packet.
/// Returns a handle: 0 when that failed (a bad head or an unwritable folder), -1 when the storage is full. `title`,
/// `artist`, `album`, `lyrics` and `cover` may be empty; `track` and `track_total` are 0 when unknown.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeOpusOpen(
    mut env: JNIEnv,
    _class: JClass,
    path: JString,
    head: JByteArray,
    title: JString,
    artist: JString,
    album: JString,
    track: jint,
    track_total: jint,
    lyrics: JString,
    cover: JByteArray,
    cover_mime: JString,
) -> jlong {
    let (Some(path), Some(title), Some(artist), Some(album), Some(lyrics), Some(mime)) = (
        read_str(&mut env, &path),
        read_str(&mut env, &title),
        read_str(&mut env, &artist),
        read_str(&mut env, &album),
        read_str(&mut env, &lyrics),
        read_str(&mut env, &cover_mime),
    ) else {
        return 0;
    };
    let head = env.convert_byte_array(&head).unwrap_or_default();
    let cover = env.convert_byte_array(&cover).unwrap_or_default();
    let tags = SongTags {
        title: &title,
        artist: &artist,
        album: &album,
        track: track.max(0) as u32,
        track_total: track_total.max(0) as u32,
        lyrics: &lyrics,
    };
    catch_unwind(AssertUnwindSafe(|| match OpusFile::create(std::path::Path::new(&path), &head, &tags, &cover, &mime) {
        Ok(f) => {
            let handle = NEXT_OPUS_WRITER.fetch_add(1, Ordering::Relaxed);
            OPUS_WRITERS.lock().insert(handle, Arc::new(Mutex::new(f)));
            handle
        }
        Err(OpusError::NoSpace) => -1,
        Err(_) => 0,
    }))
    .unwrap_or(0)
}

/// Writes one Opus packet. 0 done, 1 the storage is full, 2 anything else (a bad packet or an unknown handle); the
/// caller then aborts.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeOpusWrite(
    env: JNIEnv,
    _class: JClass,
    handle: jlong,
    packet: JByteArray,
) -> jint {
    let Some(slot) = OPUS_WRITERS.lock().get(&handle).cloned() else { return MP3_FAILED };
    let Ok(bytes) = env.convert_byte_array(&packet) else { return MP3_FAILED };
    catch_unwind(AssertUnwindSafe(|| opus_reply(slot.lock().write(&bytes)))).unwrap_or(MP3_FAILED)
}

/// Writes the last page (end of stream) and closes the file. The handle is gone afterwards, whatever the result.
/// Replies like `nativeOpusWrite`.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeOpusFinish(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jint {
    let Some(slot) = OPUS_WRITERS.lock().remove(&handle) else { return MP3_FAILED };
    catch_unwind(AssertUnwindSafe(|| match Arc::try_unwrap(slot) {
        Ok(m) => opus_reply(m.into_inner().finish()),
        // Another call still holds it (a bug in the caller): refuse rather than wait.
        Err(_) => MP3_FAILED,
    }))
    .unwrap_or(MP3_FAILED)
}

/// Drops the writer without finishing it. Kotlin deletes the half-written file. Safe to call twice.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeOpusAbort(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    let slot = OPUS_WRITERS.lock().remove(&handle);
    let _ = catch_unwind(AssertUnwindSafe(move || drop(slot)));
}

/// Writes a copy of the MP4 or M4A at `src` to `dst` (which must not exist) with `title`, `artist`, `album`, the track
/// number (0: none) and the album's or playlist's size (`track_total`, 0: unknown), `lyrics` and `cover` (JPEG or PNG
/// bytes) as iTunes-style tags; any of them may be empty. With `audio_only` a file with a picture track is refused. Returns 0 done, 1 the storage is full, 2 anything else, 3 not a plain MP4
/// this writer can tag (fragmented, or not an MP4); the caller rewrites it with the muxer and tries again, or keeps it
/// untagged. A failed copy is deleted here.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp4Tag(
    mut env: JNIEnv,
    _class: JClass,
    src: JString,
    dst: JString,
    title: JString,
    artist: JString,
    album: JString,
    track: jint,
    track_total: jint,
    lyrics: JString,
    cover: JByteArray,
    audio_only: jboolean,
) -> jint {
    let (Some(src), Some(dst), Some(title), Some(artist), Some(album), Some(lyrics)) = (
        read_str(&mut env, &src),
        read_str(&mut env, &dst),
        read_str(&mut env, &title),
        read_str(&mut env, &artist),
        read_str(&mut env, &album),
        read_str(&mut env, &lyrics),
    ) else {
        return MP3_FAILED;
    };
    let cover = env.convert_byte_array(&cover).unwrap_or_default();
    let tags = Mp4Tags {
        title,
        artist,
        album,
        track: u16::try_from(track).unwrap_or(0),
        track_total: u16::try_from(track_total).unwrap_or(0),
        lyrics,
        cover,
        ..Default::default()
    };
    catch_unwind(AssertUnwindSafe(|| {
        match crate::mp4_tags::tag_file(std::path::Path::new(&src), std::path::Path::new(&dst), &tags, audio_only != 0) {
            Ok(_) => MP3_OK,
            Err(Mp4TagError::NoSpace) => MP3_NO_SPACE,
            Err(Mp4TagError::NotPlain) => MP4_NOT_PLAIN,
            Err(Mp4TagError::Io) => MP3_FAILED,
        }
    }))
    .unwrap_or(MP3_FAILED)
}

/// Writes a copy of the video MP4 at `src` to `dst` (which must not exist) with what `spec_json` names (title, artist,
/// date, description, chapters, subtitle files; see `mp4_tags::video_tags_from_json`) and `cover` (JPEG or PNG bytes,
/// may be empty). The low byte is the result: 0 done, 1 the storage is full, 2 anything else, 3 not a plain MP4 this
/// writer can rewrite. When done, the bits above it hold how many subtitle tracks were written (see `mp4_tags::embed_answer`),
/// which can be fewer than were sent. A failed copy is deleted here; the caller keeps the file as it was. Not synced:
/// the caller syncs it before the rename.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeMp4Embed(
    mut env: JNIEnv,
    _class: JClass,
    src: JString,
    dst: JString,
    spec_json: JString,
    cover: JByteArray,
) -> jint {
    let (Some(src), Some(dst), Some(spec)) = (read_str(&mut env, &src), read_str(&mut env, &dst), read_str(&mut env, &spec_json)) else {
        return MP3_FAILED;
    };
    let cover = env.convert_byte_array(&cover).unwrap_or_default();
    catch_unwind(AssertUnwindSafe(|| {
        let Some(tags) = crate::mp4_tags::video_tags_from_json(&spec, cover) else { return MP3_FAILED };
        match crate::mp4_tags::tag_file(std::path::Path::new(&src), std::path::Path::new(&dst), &tags, false) {
            Ok(tracks) => crate::mp4_tags::embed_answer(tracks),
            Err(Mp4TagError::NoSpace) => MP3_NO_SPACE,
            Err(Mp4TagError::NotPlain) => MP4_NOT_PLAIN,
            Err(Mp4TagError::Io) => MP3_FAILED,
        }
    }))
    .unwrap_or(MP3_FAILED)
}

/// The reply of `nativeAddLyrics`. 1 and 2 may work later (Kotlin tries again on a later poll); 3 and 4 never will.
const LYRICS_OK: jint = 0;
const LYRICS_NO_SPACE: jint = 1;
const LYRICS_IO: jint = 2;
const LYRICS_NOT_TAGGABLE: jint = 3;
const LYRICS_REFUSED: jint = 4;

/// Writes a copy of the saved MP3, Opus or M4A at `src` to `dst` (which must not exist) with `lyrics` (plain text) as its
/// lyrics tag, every other tag and all the sound kept (see `lyrics_tags.rs`): for lyrics found after the file was
/// written. Returns 0 done; 1 the storage is full and 2 a read or write failed (both worth trying again later); 3 not a
/// file it can add lyrics to (another format, a tag layout Maglev never writes, a cut-off file); 4 refused for good
/// (empty or too long lyrics, an argument that doesn't read, a crash). A failed copy is deleted here. Not synced.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddLyrics(
    mut env: JNIEnv,
    _class: JClass,
    src: JString,
    dst: JString,
    lyrics: JString,
) -> jint {
    let (Some(src), Some(dst), Some(lyrics)) = (read_str(&mut env, &src), read_str(&mut env, &dst), read_str(&mut env, &lyrics)) else {
        return LYRICS_REFUSED;
    };
    catch_unwind(AssertUnwindSafe(|| {
        match crate::lyrics_tags::add_lyrics_file(std::path::Path::new(&src), std::path::Path::new(&dst), &lyrics) {
            Ok(()) => LYRICS_OK,
            Err(crate::lyrics_tags::LyricsTagError::NoSpace) => LYRICS_NO_SPACE,
            Err(crate::lyrics_tags::LyricsTagError::Io) => LYRICS_IO,
            Err(crate::lyrics_tags::LyricsTagError::Unsupported) => LYRICS_NOT_TAGGABLE,
            Err(crate::lyrics_tags::LyricsTagError::BadLyrics) => LYRICS_REFUSED,
        }
    }))
    // A crash would crash again on the same file: never worth another try.
    .unwrap_or(LYRICS_REFUSED)
}

/// Writes a tagged copy only. The caller checks file identity before publishing it.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeAddCover(
    mut env: JNIEnv,
    _class: JClass,
    src: JString,
    dst: JString,
    cover: JByteArray,
) -> jint {
    let (Some(src), Some(dst), Ok(bytes)) = (read_str(&mut env, &src), read_str(&mut env, &dst), env.convert_byte_array(&cover)) else {
        return LYRICS_REFUSED;
    };
    catch_unwind(AssertUnwindSafe(|| {
        match crate::lyrics_tags::add_cover_file(std::path::Path::new(&src), std::path::Path::new(&dst), &bytes) {
            Ok(()) => LYRICS_OK,
            Err(crate::lyrics_tags::LyricsTagError::NoSpace) => LYRICS_NO_SPACE,
            Err(crate::lyrics_tags::LyricsTagError::Io) => LYRICS_IO,
            Err(_) => LYRICS_REFUSED,
        }
    }))
    .unwrap_or(LYRICS_REFUSED)
}

/// Computes the type folder preview from a file name, content type, or chosen torrent file list.
/// Returns plain JSON `{"folder": ... | null, "known": bool}`.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeSortPreview(
    mut env: JNIEnv,
    _class: JClass,
    request_json: JString,
) -> jstring {
    let out = match read_str(&mut env, &request_json) {
        Some(json) => guarded(|| {
            let folders = ENGINE.lock().clone().map(|e| e.sort_folders()).unwrap_or_default();
            crate::sort::sort_preview_json_with_folders(&json, &folders)
        }),
        None => r#"{"folder":null,"known":false}"#.to_string(),
    };
    reply(&mut env, &out)
}

/// The provider side of a take-over, as Kotlin gives it: `open(path): Int` (a detached read-only descriptor, or -1)
/// and `delete(path): Boolean`. Called on this same thread, inside the native call, so no attach is needed.
struct JavaProviderIo<'a, 'local> {
    env: &'a mut JNIEnv<'local>,
    io: &'a JObject<'local>,
}

impl JavaProviderIo<'_, '_> {
    fn call(&mut self, name: &str, sig: &str, path: &str) -> Option<jni::objects::JValueOwned<'_>> {
        let s = self.env.new_string(path).ok()?;
        let out = self.env.call_method(self.io, name, sig, &[JValue::Object(&s)]);
        let _ = self.env.delete_local_ref(s);
        // A Kotlin exception must not stay pending across the next JNI call.
        if self.env.exception_check().unwrap_or(false) {
            let _ = self.env.exception_clear();
            return None;
        }
        out.ok()
    }
}

impl crate::engine::ProviderIo for JavaProviderIo<'_, '_> {
    fn open(&mut self, path: &str) -> Option<std::fs::File> {
        use std::os::unix::io::FromRawFd;
        let fd = self.call("open", "(Ljava/lang/String;)I", path)?.i().ok()?;
        // SAFETY: Kotlin detached the descriptor from its ParcelFileDescriptor, so this File is its only owner.
        (fd >= 0).then(|| unsafe { std::fs::File::from_raw_fd(fd) })
    }

    fn delete(&mut self, path: &str) -> bool {
        self.call("delete", "(Ljava/lang/String;)Z", path).and_then(|v| v.z().ok()).unwrap_or(false)
    }
}

/// Continue for a torrent held for another app's files. Blocking for as long as the copy takes; call from IO.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeTakeOver<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    id: JString<'local>,
    io: JObject<'local>,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => {
            let mut provider = JavaProviderIo { env: &mut env, io: &io };
            guarded(|| with_engine(|e| result_envelope(e.take_over(&id, &mut provider))))
        }
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Cancel for a take-over in progress.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeCancelTakeOver(
    mut env: JNIEnv,
    _class: JClass,
    id: JString,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => guarded(|| with_engine(|e| result_envelope(e.cancel_take_over(&id)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

/// Ids whose take-over Android cut short, to run again once the engine is up.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeTakeOversWaiting(mut env: JNIEnv, _class: JClass) -> jstring {
    let out = guarded(|| with_engine(|e| ok_envelope(&e.take_overs_waiting())));
    reply(&mut env, &out)
}

/// Continue for another app's shorter file under a download's name. Blocking for the copy; call from IO.
#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeTakeOverDownload<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    id: JString<'local>,
    io: JObject<'local>,
) -> jstring {
    let out = match read_str(&mut env, &id) {
        Some(id) => {
            let mut provider = JavaProviderIo { env: &mut env, io: &io };
            guarded(|| with_engine(|e| result_envelope(e.take_over_download(&id, &mut provider))))
        }
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNewsPending(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let out = guarded(|| with_engine(|e| e.news_pending_json()));
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNewsDelivered(
    mut env: JNIEnv,
    _class: JClass,
    key: JString,
) -> jstring {
    let out = match read_str(&mut env, &key) {
        Some(key) => guarded(|| with_engine(|e| result_envelope(e.news_delivered(&key)))),
        None => bad_argument(),
    };
    reply(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNewsAck(
    mut env: JNIEnv,
    _class: JClass,
    keys_json: JString,
) -> jstring {
    let out = guarded(|| {
        match read_str(&mut env, &keys_json).and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok()) {
            Some(keys) => with_engine(|e| result_envelope(e.news_ack(&keys))),
            None => bad_argument(),
        }
    });
    reply(&mut env, &out)
}
