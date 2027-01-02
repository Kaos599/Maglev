//! The engine's side of the debrid jobs: the `Host` the job store calls, and the engine methods the JNI exports reach.
//!
//! Kept out of `engine.rs` so that file does not grow further. Every method here is a thin step: it validates input,
//! calls one function of `DebridJobs` or `SignIn`, and shapes the answer as JSON.

use std::collections::BTreeMap;
use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

use super::client::BoxFut;
use super::errors::{DebridCode, DebridError};
use super::jobs::{engine_error, now_ms, AddOptions, ChildState, DebridJobs, Host};
use super::machine::Child;
use super::signin::{plan_name, Polled, SignIn};
use super::tokens::Token;
use super::{AccountInfo, Cached, Plan, Service};
use crate::engine::MaglevEngine;
use crate::error::{EngineError, ErrorCode};
use crate::http_dl::machine::{DlError, State};
use crate::http_dl::Downloads;

/// Parts per link download for a debrid file. TorBox advises at most 4 connections; AllDebrid uses 4 until a phone
/// test shows more is fine.
const PARTS: u32 = 4;

pub struct EngineHost {
    pub downloads: Arc<Downloads>,
    pub engine: OnceLock<Weak<MaglevEngine>>,
}

impl EngineHost {
    pub fn new(downloads: Arc<Downloads>) -> EngineHost {
        EngineHost { downloads, engine: OnceLock::new() }
    }
}

impl Host for EngineHost {
    #[allow(clippy::too_many_arguments)]
    fn start_child(&self, url: &str, job_id: &str, file_key: &str, name: &str, folder: &str, subfolder: Option<&str>, service: &str) -> Result<Child, EngineError> {
        let mut opts = json!({
            "name": name,
            "folder": folder,
            "debrid_subfolder": subfolder,
            "segments": PARTS,
            "secret_link": true,
            "debrid_job_id": job_id,
            "file_key": file_key,
            // Named now, so a job forgotten before the download finishes still counts under its service.
            "stats": { "via": "debrid", "site": service },
        });
        // Absent means use the user's setting. A torrent tree owns its layout.
        if subfolder.is_some() {
            opts["sort"] = json!(false);
        }
        self.downloads.add(url, &opts.to_string()).map(|a| Child {
            file_key: file_key.to_owned(),
            download_id: a.id,
            transfer_instance: a.transfer_instance,
        })
    }

    fn refresh_child<'a>(
        &'a self, download_id: &'a str, url: &'a str, current: &'a (dyn Fn() -> bool + Sync),
    ) -> BoxFut<'a, Result<(), EngineError>> {
        Box::pin(async move { self.downloads.refresh_url_if(download_id, url, "{}", current).await })
    }

    fn child_state(&self, id: &str) -> ChildState {
        match self.downloads.child_state(id) {
            None | Some(State::Gone) => ChildState::Gone,
            Some(State::Finished) => ChildState::Finished,
            Some(State::NeedsLink) => ChildState::NeedsLink,
            // An error is not "running": a dead link needs a fresh one, a network error one more try, and the rest
            // (disk, folder, a file that changed) ends the job with the reason.
            Some(State::Error(e)) => match e {
                DlError::HttpStatus => ChildState::LinkDead,
                DlError::Network | DlError::Stalled => ChildState::Retryable,
                other => ChildState::Broken(other.as_str()),
            },
            Some(_) => ChildState::Running,
        }
    }

    fn network_blocked(&self) -> bool {
        self.downloads.network_blocked()
    }

    fn children_of(&self, job_id: &str) -> Vec<Child> {
        self.downloads.debrid_children(job_id)
    }

    fn child_instances(&self, job_id: &str) -> BTreeMap<String, Option<String>> {
        self.downloads.debrid_child_instances(job_id)
    }

    fn retry_child(&self, download_id: &str) {
        let _ = self.downloads.retry(download_id);
    }

    fn expire_child(&self, download_id: &str) -> bool {
        self.downloads.expire_link(download_id)
    }

    fn cancel_unfinished_child(&self, job_id: &str, child: &Child) -> Result<(), EngineError> {
        self.downloads.cancel_debrid_child(job_id, &child.download_id, child.transfer_instance.as_deref())
    }

    fn hold_child(&self, download_id: &str) {
        let _ = self.downloads.pause(download_id);
    }

    fn release_children(&self, keep: &dyn Fn(&str) -> bool) {
        self.downloads.release_debrid_children(keep);
    }

    fn add_torrent(&self, source: &str, folder: &str) -> Result<String, EngineError> {
        let engine = self.engine.get().and_then(Weak::upgrade).ok_or_else(EngineError::not_initialized)?;
        let opts = json!({ "output_folder": folder }).to_string();
        engine.add_torrent_unchecked(source, &opts).map(|r| r.id)
    }
}

/// `add_torrent` guard: a magnet whose hash a debrid job that is not over already fetches is a duplicate.
pub(crate) fn refuse_if_debrid_owns(debrid: &DebridJobs, source: &str) -> Result<(), EngineError> {
    if let Ok(crate::source::Source::Magnet(m)) = crate::source::parse_source(source) {
        if debrid.has_hash(&m.info_hash) {
            return Err(EngineError::duplicate_in_debrid(m.info_hash.to_ascii_lowercase()));
        }
    }
    Ok(())
}

/// `debrid_add` guard: a magnet already in Maglev's own engine is not sent to a service as well.
pub(crate) fn refuse_if_in_maglev(source: &str, is_known: impl Fn(&str) -> bool) -> Result<(), EngineError> {
    if let Ok(crate::source::Source::Magnet(m)) = crate::source::parse_source(source) {
        let id = m.info_hash.to_ascii_lowercase();
        if is_known(&id) {
            return Err(EngineError::duplicate_in_maglev(id));
        }
    }
    Ok(())
}

/// Reject a malformed entry instead of silently accepting a partial file selection.
pub(super) fn selection_keys(raw: &str) -> Result<Option<Vec<String>>, EngineError> {
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::String(s)) if s == "all" => Ok(None),
        Ok(v) => serde_json::from_value::<Vec<String>>(v).map(Some)
            .map_err(|_| EngineError::new(ErrorCode::InvalidArgument, "Those files aren't valid")),
        Err(_) => Err(EngineError::new(ErrorCode::InvalidArgument, "Those files aren't valid")),
    }
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct AddArgs {
    service: String,
    only_files: Option<Vec<String>>,
    folder: Option<String>,
    approved: bool,
    expected_torrent_file_digest: Option<String>,
}

fn service_of(s: &str) -> Result<Service, EngineError> {
    Service::parse(s).ok_or_else(|| EngineError::new(ErrorCode::InvalidArgument, "Unknown debrid service"))
}

fn account_json(a: &AccountInfo, limits: super::AccountLimits) -> Value {
    json!({
        "account_id": a.account_id,
        "name": a.name,
        "plan": plan_name(a.plan),
        "premium_until": a.premium_until,
        "is_trial": a.is_trial,
        "limit_used": limits.limit_used,
        "booster_points": limits.booster_points,
    })
}

pub(super) async fn poll_candidate(signin: &SignIn, svc: Service) -> Result<Value, DebridError> {
    Ok(match signin.poll(svc).await? {
        Polled::Waiting => json!({ "state": "waiting" }),
        Polled::Expired => json!({ "state": "expired" }),
        Polled::Connected { key, account } => {
            let mut v = account_json(&account, Default::default());
            v["state"] = json!("connected");
            v["key"] = json!(key);
            v
        }
    })
}

pub(super) async fn check_candidate(signin: &SignIn, svc: Service, key: &str) -> Result<Value, DebridError> {
    let (account, limits) = signin.check_key(svc, key).await?;
    Ok(account_json(&account, limits))
}

#[test]
fn premiumize_account_bridge_preserves_reported_zero_and_omits_secrets() {
    let reply = super::http::HttpReply {
        status: 200,
        retry_after: None,
        body: r#"{"status":"success","customer_id":"9","premium_until":99,"limit_used":0.42,"booster_points":0,"apikey":"ignored"}"#.into(),
    };
    let (info, limits) = super::premiumize::parse_account(&reply, 100).unwrap();
    let view = account_json(&info, limits);
    assert_eq!(view["plan"], "free");
    assert_eq!(view["limit_used"], 0.42);
    assert_eq!(view["booster_points"], 0.0);
    assert!(view.get("apikey").is_none());
}

impl MaglevEngine {
    fn debrid_call<T>(&self, secs: u64, fut: impl std::future::Future<Output = Result<T, DebridError>>) -> Result<T, EngineError> {
        self.run(Duration::from_secs(secs), fut)?.map_err(|e| engine_error(&e))
    }

    pub fn debrid_jobs(&self) -> &Arc<DebridJobs> {
        &self.debrid
    }

    pub fn debrid_forget_account(&self, svc: Service) {
        self.debrid.forget_account(svc);
    }

    pub fn debrid_hold_account(&self, service: &str, held: bool) -> Result<(), EngineError> {
        self.debrid.hold_account(service_of(service)?, held);
        Ok(())
    }

    pub fn debrid_restore_account(&self, service: &str, key: &str, account_id: &str) -> Result<(), EngineError> {
        self.debrid.restore_account(service_of(service)?, key, account_id)
    }

    pub fn debrid_commit_account(
        &self, service: &str, key: &str, account_id: &str, plan: &str, save_credential: impl FnOnce() -> bool,
    ) -> Result<(), EngineError> {
        let svc = service_of(service)?;
        let plan = match plan {
            "free" => Plan::Free,
            "paid" => Plan::Paid,
            "unknown" => Plan::Unknown,
            _ => return Err(EngineError::new(ErrorCode::InvalidArgument, "That debrid plan isn't valid")),
        };
        let key = key.trim();
        if key.is_empty() {
            return Err(EngineError::new(ErrorCode::InvalidArgument, "The service didn't send a key"));
        }
        self.debrid.commit_account(svc, key, account_id, plan, save_credential)
    }

    pub fn debrid_add(&self, source: &str, options_json: &str) -> Result<Value, EngineError> {
        let a: AddArgs = serde_json::from_str(options_json).map_err(|_| EngineError::new(ErrorCode::InvalidArgument, "Those options aren't valid"))?;
        let svc = service_of(&a.service)?;
        let id = self.debrid.add_checked(
            source,
            svc,
            AddOptions { only_files: a.only_files, folder: a.folder, approved: a.approved },
            now_ms() / 1000,
            a.expected_torrent_file_digest.as_deref(),
            |id| Self::parse_id(id).map(|(_, h)| self.is_known(id, h)).unwrap_or(false),
        )?;
        Ok(json!({ "job_id": id }))
    }

    /// `magnet` answers `{ magnet }`, which is the only place a hash leaves Rust for the screen; the others answer `{}`.
    pub fn debrid_job_action(&self, id: &str, action: &str) -> Result<Value, EngineError> {
        match action {
            "fetch" => self.debrid.approve(id)?,
            "retry" => self.debrid.retry(id)?,
            "cancel" => return Err(crate::transfer_instance::stale()),
            "resend" => self.debrid.resend(id)?,
            "forget" => self.debrid.forget(id)?,
            "magnet" => return Ok(json!({ "magnet": self.debrid.magnet(id)? })),
            _ => return Err(EngineError::new(ErrorCode::InvalidArgument, "Unknown action")),
        }
        Ok(json!({}))
    }

    pub fn debrid_cancel_job(&self, id: &str, child_instances_json: &str) -> Result<Value, EngineError> {
        let expected = serde_json::from_str::<BTreeMap<String, String>>(child_instances_json)
            .map_err(|_| crate::transfer_instance::stale())?;
        let outcome = self.debrid.cancel_selected(id, &expected)?;
        serde_json::to_value(outcome).map_err(|_| EngineError::internal("Couldn't encode the cancellation result"))
    }

    /// `files_json` is `"all"` or a list of file keys.
    pub fn debrid_choose_files(&self, id: &str, files_json: &str) -> Result<(), EngineError> {
        let keys = selection_keys(files_json)?;
        // A finished job no longer excludes a direct torrent. Check again before reopening it.
        if let Ok(source) = self.debrid.magnet(id) {
            refuse_if_in_maglev(&source, |hash| Self::parse_id(hash).map(|(_, h)| self.is_known(hash, h)).unwrap_or(false))?;
        }
        self.run(Duration::from_secs(40), self.debrid.pick_files(id, keys, now_ms()))?
    }

    pub fn debrid_to_torrent(&self, id: &str) -> Result<Value, EngineError> {
        Ok(json!({ "torrent_id": self.debrid.hand_to_torrent(id)? }))
    }

    pub fn debrid_refresh_link(&self, id: &str) -> Result<(), EngineError> {
        self.run(Duration::from_secs(60), self.debrid.refresh_link(id, now_ms()))?
    }

    /// "Does the service have it?" with no add. TorBox and Premiumize can say without adding; the others answer
    /// `unknown` with no call.
    pub fn debrid_check(&self, service: &str, source: &str) -> Result<Value, EngineError> {
        super::jobs::check_debrid_source(source)?;
        let svc = service_of(service)?;
        let tok = self.debrid_token(svc)?;
        let hash = match crate::source::parse_source(source)? {
            crate::source::Source::Magnet(m) => m.info_hash,
            _ => return Ok(json!({ "cached": "unknown", "files": Value::Null })),
        };
        let looked = self.run(Duration::from_secs(40), self.debrid.client().look(svc, &tok, &hash))?;
        let (cached, files) = match looked {
            Ok(v) => v,
            Err(e) => {
                // A revoked key seen here flips the jobs and the bad mark, like it does at the account call.
                if e.code == DebridCode::SignIn {
                    self.debrid.on_error("", e.clone(), now_ms(), Some(&tok));
                }
                return Err(engine_error(&e));
            }
        };
        let cached = match cached {
            Cached::Yes => "yes",
            Cached::No => "no",
            Cached::Unknown => "unknown",
        };
        let files = files.map(|f| f.into_iter().map(|f| json!({ "path": f.path, "size": f.size })).collect::<Vec<_>>());
        Ok(json!({ "cached": cached, "files": files }))
    }

    fn debrid_token(&self, svc: Service) -> Result<Token, EngineError> {
        self.debrid.token(svc).ok_or_else(|| self.debrid.no_key_error(svc))
    }

    // ---- sign-in (Kotlin only) -------------------------------------------------------------------------------

    pub fn debrid_signin_start(&self, service: &str) -> Result<Value, EngineError> {
        let svc = service_of(service)?;
        let s = self.debrid_call(40, self.debrid_signin.start(svc))?;
        Ok(json!({
            "user_code": s.user_code,
            "verify_url": s.verify_url,
            "expires_in_sec": s.expires_in_sec,
            "interval_sec": s.interval_sec,
        }))
    }

    /// The only answer that holds a key. Kotlin saves it and never forwards it.
    pub fn debrid_signin_poll(&self, service: &str) -> Result<Value, EngineError> {
        let svc = service_of(service)?;
        self.debrid_call(40, poll_candidate(&self.debrid_signin, svc))
    }

    pub fn debrid_signin_cancel(&self, service: &str) -> Result<(), EngineError> {
        self.debrid_signin.cancel(service_of(service)?);
        Ok(())
    }

    /// A pasted key. Not saved here; the answer holds no key.
    pub fn debrid_check_key(&self, service: &str, key: &str) -> Result<Value, EngineError> {
        let svc = service_of(service)?;
        self.debrid_call(40, check_candidate(&self.debrid_signin, svc, key))
    }

    /// The saved key's account, for the Settings page.
    pub fn debrid_account(&self, service: &str) -> Result<Value, EngineError> {
        let svc = service_of(service)?;
        let tok = self.debrid_token(svc)?;
        match self.run(Duration::from_secs(40), self.debrid.client().account_details(svc, &tok))? {
            Ok((a, limits)) => {
                self.debrid.note_account_for(svc, &tok, &a.account_id);
                self.debrid.note_plan_for(svc, &tok, a.plan);
                Ok(account_json(&a, limits))
            }
            Err(e) => {
                if e.code == DebridCode::SignIn {
                    self.debrid.on_error("", e.clone(), now_ms(), Some(&tok));
                }
                Err(engine_error(&e))
            }
        }
    }
}
