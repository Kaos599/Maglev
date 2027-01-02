//! The debrid job state machine: pure, one arm per action of `specs/debrid/Debrid.tla`.
//!
//! `Job::apply(event, policy)` changes a job record and nothing else: no network, no disk, no clock. The store
//! (`jobs.rs`) calls it under its one lock and saves the record before the lock is released; a network call happens
//! outside the lock and its answer comes back here as an event. An event that does not fit the job's phase is
//! ignored (a late answer for a job the user already cancelled), and `apply` says so by returning `false`.
//!
//! Model action to code, one line each (the same table is in the pull request):
//!
//! | Model action | Event | Function that applies it |
//! |---|---|---|
//! | YouConnect | `Connected` | `DebridJobs::commit_account`, `DebridJobs::restore_account` |
//! | YouDisconnect | `Disconnect` | `DebridJobs::forget_account` |
//! | (the "bad token" branch of `Call`) | `BadToken` | `DebridJobs::on_error` |
//! | MaglevStarts | `Loaded` | `DebridJobs::load` |
//! | YouAddViaDebrid | `Job::new` | `DebridJobs::add` |
//! | LookupAnswers | `Looked` | `DebridJobs::on_lookup` |
//! | Add | `Added` (after `begin_add` saved `sent`) | `DebridJobs::begin_add`, `DebridJobs::on_added` |
//! | AddRefused | `Refused`, `AddNotCached` | `DebridJobs::on_add_error`, `DebridJobs::step_add` |
//! | LookUpCopy | `CopyFound` | `DebridJobs::step_add` |
//! | YouApprove | `Approve` | `DebridJobs::approve` |
//! | YouTryAgain | `TryAgain` | `DebridJobs::retry` |
//! | CloudFinishes, CloudFails | `CloudReady`, `Fail` | `DebridJobs::on_cloud_ready`, `DebridJobs::on_error` |
//! | GetLink | `LinkGot` | `DebridJobs::get_link`, `DebridJobs::finish_links` |
//! | BytesArrive, Finishes | `ChildrenFinished` | `DebridJobs::step_children` |
//! | LinkStops | `LinkStopped` | `DebridJobs::step_children` |
//! | RemoveCopy | `Removed`, `RemoveSkipped` | `DebridJobs::step_remove` |
//! | YouUseMaglevInstead | `UseMaglev` | `DebridJobs::hand_to_torrent` |
//! | YouCancel | `Cancel` | `DebridJobs::cancel` |

use serde::{Deserialize, Serialize};

use super::{Cached, Service};

/// Creates the service may answer in a way Maglev doesn't know, with no copy to show for it, before the job ends.
pub(super) const ADD_TRIES: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Checking,
    Adding,
    Ask,
    Limit,
    Cloud,
    Failed,
    Ready,
    Downloading,
    SignIn,
    /// Taking a copy that was added only to look off the service, then asking.
    Dropping,
    /// Taking the copy off after a cancel.
    Cancelling,
    /// Taking the copy off after the file arrived.
    Cleaning,
    Done,
    Cancelled,
}

impl Phase {
    /// Something is moving: the service or the link downloader works on the torrent.
    pub fn is_active(self) -> bool {
        matches!(self, Phase::Checking | Phase::Adding | Phase::Cloud | Phase::Ready | Phase::Downloading)
    }
    /// Stopped on a question for the user. Nothing downloads.
    pub fn is_stopped(self) -> bool {
        matches!(self, Phase::Ask | Phase::Limit | Phase::Failed | Phase::SignIn)
    }
    pub fn is_removing(self) -> bool {
        matches!(self, Phase::Dropping | Phase::Cancelling | Phase::Cleaning)
    }
    pub fn is_over(self) -> bool {
        matches!(self, Phase::Done | Phase::Cancelled)
    }
    /// Where a removing phase goes once the copy is off the service.
    pub fn after_removing(self) -> Phase {
        match self {
            Phase::Dropping => Phase::Ask,
            Phase::Cancelling => Phase::Cancelled,
            _ => Phase::Done,
        }
    }
}

/// What the user chose, and what the service has, for the cache question.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Seen {
    #[default]
    Unknown,
    Yes,
    No,
}

impl From<Cached> for Seen {
    fn from(c: Cached) -> Seen {
        match c {
            Cached::Yes => Seen::Yes,
            Cached::No => Seen::No,
            Cached::Unknown => Seen::Unknown,
        }
    }
}

/// A file the service holds. `service_id` is TorBox's file id, the AllDebrid or Real-Debrid link to unlock, or the
/// file's path in an Offcloud request. Never a direct link: this record is saved to disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobFile {
    pub key: String,
    pub path: String,
    pub size: u64,
    pub service_id: String,
}

/// A link download the job started for one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Child {
    pub file_key: String,
    pub download_id: String,
    /// The instance this job added, or an instance explicitly selected for cancellation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transfer_instance: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobError {
    pub code: String,
    pub message: String,
    pub http_status: Option<u16>,
    pub service_code: Option<String>,
}

/// A receipt left behind on a previous account. It cannot authorize a request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct RetainedCopy {
    pub account_id: Option<String>,
    pub service_id: Option<String>,
    /// The service refused a file of it as gone, but never said that the transfer itself is. It stays on show and is
    /// not picked up again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub spent: bool,
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

/// One torrent sent to one service. Never holds a token, a direct link or a `requestdl` URL.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Job {
    pub id: String,
    pub service: Service,
    /// Magnet text, or the path of a copied .torrent file in the session folder.
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub torrent_file_digest: Option<String>,
    pub infohash: String,
    pub name: String,
    pub phase: Phase,
    /// An add was sent and its answer is not saved yet.
    pub sent: bool,
    /// When (poller's clock, ms) a create with no answer may be looked up. Saved with `sent` and kept through a restart
    /// and a new sign-in, because the service may still be making the copy however Maglev's own state changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settle_at_ms: Option<i64>,
    /// The service's id for its copy.
    pub service_id: Option<String>,
    /// Maglev made the copy, so Maglev takes it off. False when the lookup found it already on the account.
    // Both names were written only for confirmed creation; never accept the old ambiguous flag.
    #[serde(rename = "creation_confirmed", alias = "confirmed_creation")]
    pub added_by_maglev: bool,
    /// Additional files use a retained copy. Cancelling them must not remove it.
    pub retained_selection: bool,
    /// Customer verified when this reference was acquired.
    #[serde(alias = "premiumize_owner", skip_serializing_if = "Option::is_none")]
    pub premiumize_account: Option<String>,
    /// The user tapped "Fetch it on <service>" for this torrent.
    pub approved: bool,
    pub cached: Seen,
    /// The by-hash lookup before the first add has run.
    pub looked_up: bool,
    pub only_files: Option<Vec<String>>,
    pub folder: String,
    /// The first batch layout survives replacement of the provider listing and its file IDs.
    pub batch_root: Option<String>,
    pub files: Vec<JobFile>,
    /// Resolved file keys. A missing initial pick still needs confirmation.
    pub chosen: Option<Vec<String>>,
    pub children: Vec<Child>,
    pub error: Option<JobError>,
    pub retry_at_ms: Option<i64>,
    pub failures: u32,
    /// Answers to a create that Maglev doesn't know, since the job last had a copy. Saved, so a restart can't start the
    /// count again (`RefusedCreate.tla`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) odd_adds: Vec<JobError>,
    /// Answers in a row since the service said that it has the torrent, while its list doesn't show it. Above 0, a full
    /// account or an answer Maglev doesn't know means wait, and Remove says that a copy may stay. Saved, and cleared
    /// only by a copy (`RefusedCreate.tla`).
    #[serde(skip_serializing_if = "is_zero")]
    pub(super) there_answers: u32,
    /// Answers to this copy's removal that came from something between Maglev and the service.
    #[serde(skip_serializing_if = "is_zero")]
    pub remove_pages: u32,
    pub added_at: i64,
    pub cloud_progress: Option<f64>,
    pub no_peers: bool,
    pub total_size: Option<u64>,
    /// The account's own list said that the copy is gone. A file or link that is gone says nothing about the copy.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(super) transfer_gone: bool,
    /// A copy Maglev could not take off the service.
    pub still_on_service: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) retained_copies: Vec<RetainedCopy>,
    /// Link refusals in a row, per job. Three stop the job.
    pub link_refusals: u32,
    /// The service's id for the account that was signed in when the job was sent. A different account can't use the
    /// job's copy, so it ends as "sent with another account". `None` until the account is known.
    pub account_id: Option<String>,
    /// When the job ended (seconds). The list keeps an ended job for a week from this moment, not from when it was added.
    pub finished_at: i64,
    /// The poller's clock (ms) at the last sign of progress while the job waits on the service (`cloud`, or `ready`
    /// with no files listed yet): the phase changed or the service's percentage moved. 0 until the poller first looks.
    pub waiting_since_ms: i64,
}

impl Default for Job {
    fn default() -> Self {
        Job {
            id: String::new(),
            service: Service::TorBox,
            source: String::new(),
            torrent_file_digest: None,
            infohash: String::new(),
            name: String::new(),
            phase: Phase::Checking,
            sent: false,
            settle_at_ms: None,
            service_id: None,
            added_by_maglev: false,
            retained_selection: false,
            premiumize_account: None,
            approved: false,
            cached: Seen::Unknown,
            looked_up: false,
            only_files: None,
            folder: String::new(),
            batch_root: None,
            files: Vec::new(),
            chosen: None,
            children: Vec::new(),
            error: None,
            retry_at_ms: None,
            failures: 0,
            odd_adds: Vec::new(),
            there_answers: 0,
            remove_pages: 0,
            added_at: 0,
            cloud_progress: None,
            no_peers: false,
            total_size: None,
            transfer_gone: false,
            still_on_service: false,
            retained_copies: Vec::new(),
            link_refusals: 0,
            account_id: None,
            finished_at: 0,
            waiting_since_ms: 0,
        }
    }
}

/// The two settings the machine reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Policy {
    /// "If the service doesn't have it: Fetch it there".
    pub always_wait: bool,
    /// "Remove from the service after download".
    pub remove_done: bool,
}

/// How a service answers "do you have it": TorBox and Premiumize look without adding; the others must add and read
/// `ready`.
pub fn starts_with_lookup(service: Service) -> bool {
    matches!(service, Service::TorBox | Service::Premiumize)
}

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Connected,
    Disconnect,
    BadToken(JobError),
    Loaded,
    Looked(Cached),
    /// `ours`: the add's own answer says Maglev made this copy. False when the service said the torrent was already on
    /// the account (TorBox `DUPLICATE_ITEM`, an AllDebrid id the list already held): such a copy is never taken off.
    Added { service_id: String, ready: bool, ours: bool },
    /// The service refused the call for a reason the user can fix by waiting or freeing a slot: the job stops on a card
    /// with "Try again". Used for the add (the model's AddRefused) and for the same refusal at a lookup or a link.
    Refused(JobError),
    /// The service refused or gave up for good: the job stops with the reason and "Download with Maglev".
    Fail(JobError),
    AddNotCached,
    /// `None`: not on the account. A copy found after Maglev sent an add (`sent`) is Maglev's; one found with no add
    /// sent was the user's and stays.
    CopyFound(Option<Found>),
    /// The key now signed in belongs to another account than the one the job was sent with.
    OtherAccount(JobError),
    Approve,
    TryAgain,
    MoreFiles(Vec<String>),
    CloudReady,
    LinkGot,
    ChildrenFinished,
    LinkStopped,
    Removed,
    RemoveSkipped,
    UseMaglev,
    Cancel,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub service_id: String,
    pub ready: bool,
}

impl Job {
    /// A job as `YouAddViaDebrid` leaves it: TorBox looks first, the others go straight to adding.
    pub fn new(id: String, service: Service, source: String, infohash: String, now_secs: i64) -> Job {
        Job {
            id,
            service,
            source,
            infohash: infohash.to_ascii_lowercase(),
            phase: if starts_with_lookup(service) { Phase::Checking } else { Phase::Adding },
            added_at: now_secs,
            ..Job::default()
        }
    }

    /// Where a job goes once the service has its copy and the job holds the id. Ready if the service has the files.
    /// Uncached copies need approval before Maglev waits on them. An unowned copy stays on the service;
    /// a confirmed look-only copy is removed before asking.
    fn after_add(&self, pol: &Policy) -> Phase {
        if self.cached == Seen::Yes {
            Phase::Ready
        } else if self.approved || pol.always_wait {
            Phase::Cloud
        } else if !self.added_by_maglev {
            Phase::Ask
        } else {
            Phase::Dropping
        }
    }

    /// Debrid-Link retains the seedbox copy regardless of local cleanup preferences.
    pub(super) fn can_extend_under(&self, policy: &Policy) -> bool {
        !policy.remove_done || self.service == Service::DebridLink
    }

    /// A Premiumize cache reference renews a link without creating a cloud transfer.
    pub(super) fn may_have_copy(&self) -> bool {
        self.sent || self.there_answers > 0 || self.service_id.as_deref().is_some_and(|id| {
            self.service != Service::Premiumize || !id.starts_with("magnet:")
        })
    }

    /// The last create has an outcome: a copy, a refusal, or a lookup that found nothing after the wait.
    pub(super) fn create_settled(&mut self) {
        self.sent = false;
        self.settle_at_ms = None;
    }

    /// The job holds the service's id for its copy from here on.
    pub(super) fn got_copy(&mut self, service_id: String) {
        self.service_id = Some(service_id);
        self.there_answers = 0;
        self.create_settled();
    }

    /// Where "Try again" and a new sign-in start. A copy that may be on the service is looked up before another create.
    fn start_again(&mut self) {
        self.odd_adds.clear();
        self.error = None;
        self.failures = 0;
        self.retry_at_ms = None;
        if self.there_answers > 0 {
            self.looked_up = false;
        }
        self.phase = if starts_with_lookup(self.service) && !self.sent && self.service_id.is_none() && self.there_answers == 0 {
            Phase::Checking
        } else {
            Phase::Adding
        };
    }

    /// Forget the remote receipt without changing the phase chosen by a concurrent disconnect.
    pub(super) fn retire_copy(&mut self) {
        self.service_id = None;
        self.added_by_maglev = false;
        self.premiumize_account = None;
        self.create_settled();
        self.still_on_service &= self.there_answers > 0;
        self.remove_pages = 0;
    }

    /// Apply one event. `true` when it fit the phase and the record changed.
    pub fn apply(&mut self, ev: Event, pol: &Policy) -> bool {
        use Phase::*;
        let p = self.phase;
        match ev {
            Event::MoreFiles(keys) if self.can_extend_under(pol) && self.has_remaining() => {
                let mut chosen = self.chosen.clone().unwrap_or_default();
                let mut available: std::collections::HashSet<_> = self.files.iter().map(|f| &f.key).collect();
                for key in &chosen {
                    available.remove(key);
                }
                for child in &self.children {
                    available.remove(&child.file_key);
                }
                if keys.is_empty() || !keys.iter().all(|key| available.remove(key)) {
                    return false;
                }
                chosen.extend(keys);
                self.only_files = Some(chosen.clone());
                self.chosen = Some(chosen);
                self.retained_selection = true;
                self.finished_at = 0;
                self.waiting_since_ms = 0;
                self.phase = Ready;
                true
            }
            // Resuming a retained selection only needs another link, never another add.
            Event::Connected | Event::TryAgain if self.retained_selection
                && matches!((&ev, p), (Event::Connected, SignIn) | (Event::TryAgain, Limit)) => {
                self.phase = Ready;
                self.error = None;
                self.failures = 0;
                self.retry_at_ms = None;
                true
            }
            // YouConnect: a job stopped on "Sign in again" goes back to the start. One that already sent an add
            // looks its copy up before anything else.
            Event::Connected if p == SignIn => {
                self.start_again();
                true
            }
            // YouDisconnect: the token is gone, so the job stops. The copy stays on the service.
            // What is on the service stays there and is recorded, so the app can say so.
            Event::Disconnect if p.is_active() || p.is_stopped() || p.is_removing() => {
                self.phase = Cancelled;
                self.retry_at_ms = None;
                self.still_on_service = self.may_have_copy();
                true
            }
            // OtherAccount: the copy lives on an account this key can't reach. The job ends and says so.
            Event::OtherAccount(e) if p.is_active() || p.is_stopped() => {
                self.phase = Failed;
                self.error = Some(e);
                self.retry_at_ms = None;
                self.still_on_service = self.may_have_copy();
                true
            }
            // A "bad token" answer: the job waits for "Sign in again". One that is already taking its copy off just ends.
            Event::BadToken(e) if matches!(p, Checking | Adding | Ask | Limit | Cloud | Ready | Dropping | Cancelling | Cleaning) => {
                if matches!(p, Cancelling | Cleaning) {
                    self.phase = p.after_removing();
                    self.still_on_service = self.may_have_copy();
                } else {
                    self.phase = SignIn;
                    self.error = Some(e);
                }
                self.retry_at_ms = None;
                true
            }
            // MaglevStarts: a running file lost its link with the process and waits for a fresh one.
            Event::Loaded if p == Downloading => {
                self.phase = Ready;
                true
            }
            // LookupAnswers: add now if the service has the files or the user already agreed to wait, else ask.
            Event::Looked(c) if p == Checking => {
                self.cached = c.into();
                self.phase = if c == Cached::Yes || self.approved || pol.always_wait { Adding } else { Ask };
                self.failures = 0;
                true
            }
            // A cancellation or account change can arrive while the service creates its copy.
            // Remember the answer without reviving the job or overriding the user's decision.
            Event::Added { service_id, ours, .. }
                if self.sent && self.service_id.is_none() && matches!(p, Cancelling | Cancelled | Failed | SignIn) =>
            {
                self.got_copy(service_id);
                self.added_by_maglev = ours;
                true
            }
            // Add: the service made its copy and the answer came back with the id.
            Event::Added { service_id, ready, ours } if p == Adding && self.service_id.is_none() => {
                self.got_copy(service_id);
                // Only the add's own answer decides. A copy the service already had is never marked as Maglev's.
                self.odd_adds.clear();
                self.added_by_maglev = ours;
                if ready {
                    self.cached = Seen::Yes;
                } else if self.cached == Seen::Unknown {
                    self.cached = Seen::No;
                }
                self.phase = self.after_add(pol);
                self.failures = 0;
                true
            }
            // AddRefused: every active slot is in use, or the plan's adds are spent. Nothing is added.
            Event::Refused(e) if (p == Adding && self.service_id.is_none() && !self.sent) || p == Checking || p == Ready => {
                self.phase = Limit;
                self.error = Some(e);
                true
            }
            // The service gave up, or refused for good (CloudFails, and the same answers at the other calls).
            Event::Fail(e) if matches!(p, Checking | Adding | Cloud | Ready) => {
                self.phase = Failed;
                self.error = Some(e);
                true
            }
            // No copy was added. Debrid-Link does not make a cache claim when it holds a create for approval.
            Event::AddNotCached if p == Adding && self.service_id.is_none() && !self.sent => {
                if self.service != Service::DebridLink {
                    self.cached = Seen::No;
                }
                self.phase = if self.approved || pol.always_wait { Adding } else { Ask };
                true
            }
            // LookUpCopy: found, keep its id and go on; not there, forget the id so the next add is safe.
            Event::CopyFound(found) if p == Adding => {
                self.looked_up = true;
                if self.service_id.as_ref() != found.as_ref().map(|f| &f.service_id) {
                    // File IDs and unlocked links are local to one remote transfer. Preserve the
                    // selected paths and local children, then require a fresh provider listing.
                    if !self.files.is_empty() {
                        let picks = self.wanted_files().iter().map(|f| f.key.clone()).collect::<Vec<_>>();
                        if !picks.is_empty() {
                            self.only_files = Some(picks.clone());
                            self.chosen = Some(picks);
                        }
                        self.files.clear();
                    }
                    self.cached = Seen::Unknown;
                    self.waiting_since_ms = 0;
                }
                match found {
                    Some(f) => {
                        // A lookup can rediscover our sent add or the same saved copy. Ownership
                        // never follows a different id returned for the same torrent.
                        let same = self.service_id.as_ref() == Some(&f.service_id);
                        if !same {
                            self.premiumize_account = None;
                        }
                        // A lost answer could have been Existing. A hash match permits
                        // continuing the transfer but cannot authorize deleting the copy.
                        self.added_by_maglev = same && self.added_by_maglev;
                        self.got_copy(f.service_id);
                        self.odd_adds.clear();
                        if f.ready {
                            self.cached = Seen::Yes;
                        }
                        self.phase = self.after_add(pol);
                    }
                    None => {
                        self.service_id = None;
                        self.added_by_maglev = false;
                        self.premiumize_account = None;
                        self.create_settled();
                        // Another create is safe now, but the service has said the same odd thing often enough.
                        if self.odd_adds.len() >= ADD_TRIES {
                            self.phase = Failed;
                            self.error = self.odd_adds.pop();
                            self.odd_adds.clear();
                        }
                    }
                }
                self.failures = 0;
                true
            }
            Event::Approve if p == Ask => {
                self.approved = true;
                // An ambiguous copy remains on the service; do not submit it a second time.
                self.phase = if self.service_id.is_some() { Cloud } else { Adding };
                true
            }
            Event::TryAgain if p == Limit => {
                self.start_again();
                true
            }
            // The service answered in a way Maglev doesn't know, so it can have the torrent after all: look it up by hash
            // before another create. Premiumize has no such lookup.
            Event::TryAgain if p == Failed && self.service != Service::Premiumize && !self.retained_selection
                && self.error.as_ref().is_some_and(|e| e.code == "DEBRID_UNKNOWN") =>
            {
                self.odd_adds.clear();
                self.error = None;
                self.failures = 0;
                self.retry_at_ms = None;
                self.looked_up = false;
                self.phase = Adding;
                true
            }
            Event::CloudReady if p == Cloud => {
                self.cached = Seen::Yes;
                self.phase = Ready;
                self.failures = 0;
                true
            }
            Event::LinkGot if p == Ready && self.service_id.is_some() => {
                self.phase = Downloading;
                self.failures = 0;
                true
            }
            Event::ChildrenFinished if p == Downloading => {
                self.phase = if !self.retained_selection && !self.can_extend_under(pol) && self.added_by_maglev { Cleaning } else { Done };
                if self.service == Service::DebridLink {
                    self.still_on_service = self.may_have_copy();
                }
                true
            }
            Event::LinkStopped if p == Downloading => {
                self.phase = Ready;
                true
            }
            // RemoveCopy: the copy is off the service (or was never there).
            Event::Removed if p.is_removing() => {
                self.retire_copy();
                self.phase = p.after_removing();
                self.failures = 0;
                true
            }
            // No usable token: a look-only copy waits for "Sign in again"; the others end and leave the copy.
            Event::RemoveSkipped if p.is_removing() => {
                self.remove_pages = 0;
                if p == Dropping {
                    self.phase = SignIn;
                } else {
                    self.still_on_service = self.may_have_copy();
                    self.phase = p.after_removing();
                }
                true
            }
            Event::UseMaglev if p.is_stopped() || p == Cloud => {
                self.phase = Cancelling;
                true
            }
            Event::Cancel if p.is_active() || p.is_stopped() => {
                self.phase = Cancelling;
                true
            }
            _ => false,
        }
    }

    /// The snapshot phase name, with `choose` for a ready job that waits for a file choice.
    pub fn phase_name(&self) -> &'static str {
        match self.phase {
            Phase::Ready if self.needs_choice() => "choose",
            Phase::Checking => "checking",
            Phase::Adding => "adding",
            Phase::Ask => "ask",
            Phase::Limit => "limit",
            Phase::Cloud => "cloud",
            Phase::Ready => "ready",
            Phase::Downloading => "downloading",
            Phase::SignIn => "sign_in",
            Phase::Failed => "failed",
            Phase::Dropping | Phase::Cancelling | Phase::Cleaning => "removing",
            Phase::Done => "done",
            Phase::Cancelled => "done",
        }
    }

    /// A partial job needs unambiguous file keys and a saved reference for each link.
    pub fn has_remaining(&self) -> bool {
        if !matches!(self.phase, Phase::Done | Phase::Downloading) || self.sent || self.still_on_service
            || self.service_id.as_deref().is_none_or(str::is_empty) {
            return false;
        }
        let Some(chosen) = &self.chosen else { return false };
        if chosen.is_empty() || chosen.len() >= self.files.len() {
            return false;
        }
        let mut keys = std::collections::HashSet::new();
        let mut ids = std::collections::HashSet::new();
        self.files.iter().all(|f| !f.key.trim().is_empty() && !f.service_id.trim().is_empty()
            && keys.insert(&f.key) && ids.insert(&f.service_id))
            && chosen.iter().all(|key| keys.contains(key))
    }

    /// A shortened provider list cannot replace an unresolved add-screen selection.
    pub(super) fn implicit_single(&self) -> bool {
        self.chosen.is_none() && self.only_files.is_none() && self.files.len() == 1
    }

    /// Wait for confirmation once a listing exists and no selection resolved.
    pub fn needs_choice(&self) -> bool {
        self.chosen.is_none() && !self.files.is_empty() && !self.implicit_single()
    }

    /// The files this job may request without further confirmation.
    pub fn wanted_files(&self) -> Vec<&JobFile> {
        match &self.chosen {
            Some(keys) => {
                let selected: std::collections::HashSet<_> = keys.iter().collect();
                self.files.iter().filter(|f| selected.contains(&f.key)).collect()
            }
            None if self.implicit_single() => self.files.iter().collect(),
            None => Vec::new(),
        }
    }

    /// True when the service's file list carries folders of its own: a torrent, or a host that
    /// shares a folder. Each file then keeps its path, with no type folder added inside it - the
    /// tree is the download's own, as the torrent engine's is.
    pub fn keeps_own_tree(&self) -> bool {
        self.batch_root.is_some() || self.files.len() > 1 || self.files.iter().any(|f| f.path.contains('/') || f.path.contains('\\'))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const POL: Policy = Policy { always_wait: false, remove_done: true };
    const WAIT: Policy = Policy { always_wait: true, remove_done: true };

    fn job(service: Service) -> Job {
        Job::new("dj_1".into(), service, "magnet:?xt=urn:btih:abc".into(), "ABC".into(), 1)
    }

    fn err(code: &str) -> JobError {
        JobError { code: code.into(), message: "m".into(), http_status: None, service_code: None }
    }

    #[test]
    fn confirmed_receipt_names_restore_without_accepting_the_legacy_flag() {
        for field in ["creation_confirmed", "confirmed_creation"] {
            let mut object = serde_json::Map::new();
            object.insert(field.into(), serde_json::Value::Bool(true));
            let restored: Job = serde_json::from_value(serde_json::Value::Object(object)).unwrap();
            assert!(restored.added_by_maglev, "{field}");
        }
        let old: Job = serde_json::from_str(r#"{"added_by_maglev":true}"#).unwrap();
        assert!(!old.added_by_maglev);
    }

    #[test]
    fn torbox_and_premiumize_look_first_and_alldebrid_adds() {
        assert_eq!(job(Service::TorBox).phase, Phase::Checking);
        assert_eq!(job(Service::Premiumize).phase, Phase::Checking);
        assert_eq!(job(Service::AllDebrid).phase, Phase::Adding);
    }

    #[test]
    fn lookup_not_cached_asks_unless_approved_or_always_wait() {
        let mut j = job(Service::TorBox);
        assert!(j.apply(Event::Looked(Cached::No), &POL));
        assert_eq!(j.phase, Phase::Ask);
        let mut j = job(Service::TorBox);
        j.apply(Event::Looked(Cached::No), &WAIT);
        assert_eq!(j.phase, Phase::Adding);
        let mut j = job(Service::TorBox);
        j.apply(Event::Looked(Cached::Yes), &POL);
        assert_eq!(j.phase, Phase::Adding);
    }

    #[test]
    fn added_ready_goes_to_ready() {
        let mut j = job(Service::AllDebrid);
        j.sent = true;
        assert!(j.apply(Event::Added { service_id: "7".into(), ready: true, ours: true }, &POL));
        assert_eq!(j.phase, Phase::Ready);
        assert!(!j.sent && j.added_by_maglev && j.service_id.as_deref() == Some("7"));
    }

    // AskLeavesNothing: a look-only copy comes off (Dropping) before the question.
    #[test]
    fn added_only_to_look_is_dropped_then_asks() {
        let mut j = job(Service::AllDebrid);
        j.apply(Event::Added { service_id: "7".into(), ready: false, ours: true }, &POL);
        assert_eq!(j.phase, Phase::Dropping);
        assert!(j.apply(Event::Removed, &POL));
        assert_eq!(j.phase, Phase::Ask);
        assert!(j.service_id.is_none());
    }

    #[test]
    fn premiumize_policy_change_does_not_transfer_ownership() {
        let mut j = job(Service::Premiumize);
        assert!(j.apply(Event::Looked(Cached::No), &WAIT));
        j.sent = true;
        assert!(j.apply(Event::Added { service_id: "new".into(), ready: false, ours: true }, &POL));
        assert_eq!(j.phase, Phase::Dropping);
        assert!(j.apply(Event::Removed, &POL));
        assert!(!j.added_by_maglev);
        assert!(j.apply(Event::Approve, &POL));
        // Also handle a saved Ask from a version that left ownership set.
        j.added_by_maglev = true;
        assert!(j.apply(Event::Added { service_id: "existing".into(), ready: false, ours: false }, &POL));
        assert!(!j.added_by_maglev);
    }

    #[test]
    fn lookup_preserves_ownership_only_for_the_same_copy() {
        for id in [Some("same"), Some("other"), None] {
            let mut j = job(Service::AllDebrid);
            j.service_id = Some("same".into());
            j.added_by_maglev = true;
            let found = id.map(|s| Found { service_id: s.into(), ready: true });
            assert!(j.apply(Event::CopyFound(found), &POL));
            assert_eq!(j.added_by_maglev, id == Some("same"));
        }
    }

    // NoSlotWithoutTap: the service waits on a torrent only after approval or the setting.
    #[test]
    fn cloud_only_with_a_tap_or_the_setting() {
        let mut j = job(Service::AllDebrid);
        j.apply(Event::Added { service_id: "7".into(), ready: false, ours: true }, &WAIT);
        assert_eq!(j.phase, Phase::Cloud);
        let mut j = job(Service::AllDebrid);
        j.approved = true;
        j.apply(Event::Added { service_id: "7".into(), ready: false, ours: true }, &POL);
        assert_eq!(j.phase, Phase::Cloud);
    }

    #[test]
    fn a_copy_that_was_already_there_waits_and_is_never_removed() {
        let mut j = job(Service::AllDebrid);
        let found = Found { service_id: "9".into(), ready: false };
        assert!(j.apply(Event::CopyFound(Some(found)), &POL));
        assert_eq!(j.phase, Phase::Ask);
        assert_eq!(j.service_id.as_deref(), Some("9"));
        assert!(!j.added_by_maglev);
        assert!(j.apply(Event::Approve, &POL));
        assert_eq!(j.phase, Phase::Cloud);
        j.apply(Event::CloudReady, &POL);
        j.apply(Event::LinkGot, &POL);
        j.apply(Event::ChildrenFinished, &POL);
        assert_eq!(j.phase, Phase::Done);
    }

    #[test]
    fn a_torrent_the_service_has_is_remembered_until_there_is_a_copy() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Limit;
        j.looked_up = true;
        j.there_answers = 1;
        // Try again looks first: another create could make a second copy.
        assert!(j.apply(Event::TryAgain, &POL));
        assert_eq!((j.phase, j.looked_up), (Phase::Adding, false));
        assert!(j.apply(Event::CopyFound(None), &POL));
        let mut saved: Job = serde_json::from_str(&serde_json::to_string(&j).unwrap()).unwrap();
        assert!(saved.may_have_copy() && !saved.sent);
        assert!(saved.apply(Event::CopyFound(Some(Found { service_id: "T1".into(), ready: true })), &POL));
        assert_eq!(saved.there_answers, 0);
    }

    #[test]
    fn an_unknown_answer_is_counted_until_there_is_a_copy() {
        let odd = |n: usize| {
            let mut j = job(Service::AllDebrid);
            j.odd_adds = vec![err("DEBRID_UNKNOWN"); n];
            j.sent = true;
            j
        };
        let mut j = odd(ADD_TRIES - 1);
        assert!(j.apply(Event::CopyFound(None), &POL));
        assert_eq!((j.phase, j.odd_adds.len()), (Phase::Adding, ADD_TRIES - 1));
        let saved: Job = serde_json::from_str(&serde_json::to_string(&j).unwrap()).unwrap();
        assert_eq!(saved.odd_adds, j.odd_adds);
        let mut j = odd(ADD_TRIES);
        assert!(j.apply(Event::CopyFound(None), &POL));
        assert_eq!((j.phase, j.error.clone(), j.sent), (Phase::Failed, Some(err("DEBRID_UNKNOWN")), false));
        assert!(j.odd_adds.is_empty());
        let mut j = odd(ADD_TRIES);
        let found = Found { service_id: "7".into(), ready: true };
        assert!(j.apply(Event::CopyFound(Some(found)), &POL));
        assert_eq!(j.phase, Phase::Ready);
        assert!(j.odd_adds.is_empty());
    }

    // OneCopy: a lost answer keeps `sent`, so the next step looks the copy up and never adds again.
    #[test]
    fn a_second_added_event_is_ignored_and_not_found_forgets_the_id() {
        let mut j = job(Service::AllDebrid);
        j.sent = true;
        assert!(j.apply(Event::CopyFound(None), &POL));
        assert!(!j.sent && j.service_id.is_none() && j.phase == Phase::Adding);
        j.apply(Event::Added { service_id: "1".into(), ready: true, ours: true }, &POL);
        assert!(!j.apply(Event::Added { service_id: "2".into(), ready: true, ours: true }, &POL));
        assert_eq!(j.service_id.as_deref(), Some("1"));
    }

    #[test]
    fn lost_answer_then_found_continues_with_the_copy() {
        let mut j = job(Service::AllDebrid);
        j.sent = true;
        let found = Found { service_id: "5".into(), ready: true };
        j.apply(Event::CopyFound(Some(found)), &POL);
        assert_eq!(j.phase, Phase::Ready);
        assert!(!j.added_by_maglev, "a hash match cannot prove creation");
        assert_eq!(j.service_id.as_deref(), Some("5"));
        assert!(!j.sent && !j.added_by_maglev);
        assert!(j.apply(Event::LinkGot, &POL));
        assert!(j.apply(Event::ChildrenFinished, &POL));
        assert_eq!(j.phase, Phase::Done, "a hash alone cannot authorize cleanup");
    }

    // H1: a copy the user already had is never claimed, however many times the job looks it up.
    #[test]
    fn reauth_only_preserves_ownership_of_the_exact_transfer() {
        for next in [Some("T2"), None, Some("T1")] {
            let mut j = job(Service::TorBox);
            j.phase = Phase::Adding;
            j.apply(Event::Added { service_id: "T1".into(), ready: true, ours: true }, &POL);
            j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL);
            j.apply(Event::Connected, &POL);
            assert!(j.apply(Event::CopyFound(next.map(|id| Found { service_id: id.into(), ready: true })), &POL));
            assert_eq!(j.added_by_maglev, next == Some("T1"));
            if next.is_none() {
                j.apply(Event::Added { service_id: "T2".into(), ready: true, ours: false }, &POL);
            }
            j.apply(Event::LinkGot, &POL);
            j.apply(Event::ChildrenFinished, &POL);
            assert_eq!(j.phase, if next == Some("T1") { Phase::Cleaning } else { Phase::Done });
        }
    }

    #[test]
    fn a_copy_met_again_after_sign_in_is_still_not_ours() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Adding;
        j.apply(Event::CopyFound(Some(Found { service_id: "9".into(), ready: true })), &POL);
        assert!(!j.added_by_maglev);
        j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL);
        j.apply(Event::Connected, &POL);
        assert_eq!(j.phase, Phase::Adding);
        j.apply(Event::CopyFound(Some(Found { service_id: "9".into(), ready: true })), &POL);
        assert!(!j.added_by_maglev);
        j.apply(Event::LinkGot, &POL);
        j.apply(Event::ChildrenFinished, &POL);
        assert_eq!(j.phase, Phase::Done);
    }

    #[test]
    fn an_add_the_service_called_a_duplicate_is_not_ours() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Adding;
        j.apply(Event::Added { service_id: "9".into(), ready: true, ours: false }, &POL);
        assert!(!j.added_by_maglev);
        j.apply(Event::LinkGot, &POL);
        j.apply(Event::ChildrenFinished, &POL);
        assert_eq!(j.phase, Phase::Done);
    }

    #[test]
    fn disconnect_records_the_copy_and_a_lost_key_reaches_a_waiting_question() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cloud;
        j.service_id = Some("9".into());
        j.apply(Event::Disconnect, &POL);
        assert_eq!(j.phase, Phase::Cancelled);
        assert!(j.still_on_service);
        for ph in [Phase::Ask, Phase::Limit] {
            let mut k = job(Service::TorBox);
            k.phase = ph;
            assert!(k.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL));
            assert_eq!(k.phase, Phase::SignIn);
        }
    }

    #[test]
    fn refused_add_is_limit_and_try_again_goes_back() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Adding;
        assert!(j.apply(Event::Refused(err("DEBRID_LIMIT")), &POL));
        assert_eq!(j.phase, Phase::Limit);
        j.apply(Event::TryAgain, &POL);
        assert_eq!(j.phase, Phase::Checking);
        let mut a = job(Service::AllDebrid);
        a.apply(Event::Refused(err("DEBRID_LIMIT")), &POL);
        a.apply(Event::TryAgain, &POL);
        assert_eq!(a.phase, Phase::Adding);
    }

    #[test]
    fn not_cached_add_asks_and_approve_adds_again() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Adding;
        j.apply(Event::AddNotCached, &POL);
        assert_eq!(j.phase, Phase::Ask);
        j.apply(Event::Approve, &POL);
        assert_eq!((j.phase, j.approved), (Phase::Adding, true));
    }

    // RevokedNeverLoops: one bad answer, then the job waits for sign-in; connecting again restarts it.
    #[test]
    fn bad_token_stops_the_job_and_connecting_resumes_it() {
        let mut j = job(Service::TorBox);
        assert!(j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL));
        assert_eq!(j.phase, Phase::SignIn);
        assert!(!j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL));
        j.apply(Event::Connected, &POL);
        assert_eq!(j.phase, Phase::Checking);
        // A job that already sent an add looks its copy up first (adding).
        let mut j = job(Service::TorBox);
        j.phase = Phase::Adding;
        j.sent = true;
        j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL);
        j.apply(Event::Connected, &POL);
        assert_eq!(j.phase, Phase::Adding);
    }

    #[test]
    fn bad_token_while_removing_just_ends() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cancelling;
        j.service_id = Some("1".into());
        j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL);
        assert_eq!(j.phase, Phase::Cancelled);
        assert!(j.still_on_service);
        let mut j = job(Service::TorBox);
        j.phase = Phase::Dropping;
        j.apply(Event::BadToken(err("DEBRID_SIGN_IN")), &POL);
        assert_eq!(j.phase, Phase::SignIn);
    }

    #[test]
    fn dropping_without_a_token_waits_for_sign_in_others_end() {
        let mut j = job(Service::AllDebrid);
        j.phase = Phase::Dropping;
        j.service_id = Some("1".into());
        j.apply(Event::RemoveSkipped, &POL);
        assert_eq!(j.phase, Phase::SignIn);
        let mut j = job(Service::AllDebrid);
        j.phase = Phase::Cleaning;
        j.service_id = Some("1".into());
        j.apply(Event::RemoveSkipped, &POL);
        assert_eq!(j.phase, Phase::Done);
        assert!(j.still_on_service);
    }

    // KeepUntilDone: the copy comes off only after the last byte (Finishes), never at the first link.
    #[test]
    fn copy_is_kept_until_the_file_is_done() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Ready;
        j.service_id = Some("1".into());
        j.added_by_maglev = true;
        j.apply(Event::LinkGot, &POL);
        assert_eq!(j.phase, Phase::Downloading);
        assert_eq!(j.service_id.as_deref(), Some("1"));
        j.apply(Event::LinkStopped, &POL);
        assert_eq!(j.phase, Phase::Ready);
        j.apply(Event::LinkGot, &POL);
        j.apply(Event::ChildrenFinished, &POL);
        assert_eq!(j.phase, Phase::Cleaning);
        j.apply(Event::Removed, &POL);
        assert_eq!(j.phase, Phase::Done);
    }

    #[test]
    fn remove_done_off_goes_straight_to_done() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Downloading;
        j.added_by_maglev = true;
        j.apply(Event::ChildrenFinished, &Policy { always_wait: false, remove_done: false });
        assert_eq!(j.phase, Phase::Done);
    }

    // DisconnectForgets: every non-final job on the account is cancelled.
    #[test]
    fn disconnect_cancels_everything_not_over() {
        for p in [Phase::Checking, Phase::Ask, Phase::Cloud, Phase::Downloading, Phase::SignIn, Phase::Cleaning] {
            let mut j = job(Service::TorBox);
            j.phase = p;
            assert!(j.apply(Event::Disconnect, &POL), "{p:?}");
            assert_eq!(j.phase, Phase::Cancelled);
        }
        let mut j = job(Service::TorBox);
        j.phase = Phase::Done;
        assert!(!j.apply(Event::Disconnect, &POL));
        assert_eq!(j.phase, Phase::Done);
    }

    #[test]
    fn android_restart_makes_a_running_file_wait_for_a_fresh_link() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Downloading;
        j.apply(Event::Loaded, &POL);
        assert_eq!(j.phase, Phase::Ready);
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cloud;
        assert!(!j.apply(Event::Loaded, &POL));
    }

    // NoDoubleDownload: UseMaglev and Cancel both go through removal, and only from the phases the model allows.
    #[test]
    fn use_maglev_and_cancel_remove_the_copy() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Ask;
        assert!(j.apply(Event::UseMaglev, &POL));
        assert_eq!(j.phase, Phase::Cancelling);
        let mut j = job(Service::TorBox);
        j.phase = Phase::Downloading;
        assert!(!j.apply(Event::UseMaglev, &POL));
        assert!(j.apply(Event::Cancel, &POL));
        assert_eq!(j.phase, Phase::Cancelling);
        j.apply(Event::Removed, &POL);
        assert_eq!(j.phase, Phase::Cancelled);
    }

    #[test]
    fn cloud_finish_and_failure() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cloud;
        j.apply(Event::CloudReady, &POL);
        assert_eq!((j.phase, j.cached), (Phase::Ready, Seen::Yes));
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cloud;
        j.apply(Event::Fail(err("DEBRID_FAILED")), &POL);
        assert_eq!(j.phase, Phase::Failed);
    }

    #[test]
    fn a_late_answer_for_the_wrong_phase_is_ignored() {
        let mut j = job(Service::TorBox);
        j.phase = Phase::Cancelling;
        assert!(!j.apply(Event::Looked(Cached::Yes), &POL));
        assert!(!j.apply(Event::CloudReady, &POL));
        assert_eq!(j.phase, Phase::Cancelling);
    }

    #[test]
    fn choice_is_needed_for_several_files_only() {
        let mut j = job(Service::TorBox);
        let f = |k: &str| JobFile { key: k.into(), path: k.into(), size: 1, service_id: k.into() };
        j.files = vec![f("a")];
        assert!(!j.needs_choice());
        assert_eq!(j.wanted_files().len(), 1);
        j.files = vec![f("a"), f("b")];
        j.phase = Phase::Ready;
        assert!(j.needs_choice());
        assert_eq!(j.phase_name(), "choose");
        j.chosen = Some(vec!["b".into()]);
        assert_eq!(j.wanted_files()[0].key, "b");
    }
}
