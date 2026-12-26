//! A download that waits because its site asks for a name and password, answered with a saved password.
//!
//! Kotlin asks who wants to know (`sign_in_asking`), the person taps a saved name of exactly that address and unlocks,
//! and Kotlin hands the password over once (`sign_in`). It is tried with one small request first. When that gets the
//! file, the download gets the password, in memory (`Live::sign_in`). States: `specs/link-downloads/SignIn.tla`.
//!
//! Add a link has no download yet when the site asks. It names the address by link (`link_sign_in_asking`), adds the
//! download after the tap, and goes on as above once that download waits.

use super::actions::storage_error;
use super::*;
use crate::http_dl::sign_in::{asking, Asking, Proof};

const NOT_WAITING: &str = "This download doesn't wait for a sign-in";
const NOT_REFUSED: &str = "The site didn't ask for this sign-in";
/// How long a download that was just added may take to find out that its site asks.
const FIRST_CHECK: Duration = Duration::from_secs(30);

/// The download goes on.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct SignedIn {
    /// It came from private browsing, so nothing about it is written down.
    pub private: bool,
    /// The site asked for the password and took it. False when the site no longer asks anyone: that says nothing about
    /// the password, and what Kotlin saved before it must stay.
    pub taken: bool,
}

/// The status at `url`, after any redirect, and who asks there. One small request without a password. A check that a person
/// is there comes back as `ProbeFail::Check`: it can name the area too, and takes no password. A busy server says nothing
/// about who asks and comes back as `ProbeFail::Status`.
async fn who_asks(client: &Client, url: &str, hdrs: &LinkHeaders) -> Result<(u16, Option<Asking>), ProbeFail> {
    let first = hdrs.apply(client.get(url).header(ACCEPT_ENCODING, "identity").header(RANGE, "bytes=0-0"), url);
    let mut resp = send_following(client, first, &hdrs.picker(url)).await.map_err(|_| ProbeFail::Net)?;
    let status = resp.status().as_u16();
    if is_check(&mut resp).await {
        return Err(ProbeFail::Check(status));
    }
    if matches!(status, 408 | 429 | 500..=599) {
        return Err(ProbeFail::Status(status, parse_retry_after(read_headers(resp.headers()).retry_after.as_deref())));
    }
    Ok((status, if status == 401 { asking(resp.url(), resp.headers()) } else { None }))
}

/// What a link you gave, whose site asks for a sign-in, did to the download.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum GivenLink {
    /// It already waited for its sign-in and has that link, from now on or since before: nothing is wrong with the link.
    Taken,
    /// Nothing tells the file, so no new link of its site can be taken (`needs_adding_again`).
    AddAgain,
    /// Anything else: the answer to the link is the site's refusal.
    Refused,
}

/// Did the site stop this download with a 401? A 401 that is a check for a person has another code.
pub(super) fn wants_sign_in(r: &DlRecord) -> bool {
    r.state == State::NeedsLink && r.error.as_ref().is_some_and(|e| e.code == "AUTH_REQUIRED" && e.http_status == Some(401))
}

impl Downloads {
    /// Which address and area ask for the sign-in. Asked anew each time, so nothing about it is stored. `None` when a
    /// saved password can't answer: a plain http address, another kind of sign-in, or a site that doesn't ask any more. A
    /// check for a person is `SITE_CHECK`, so that a tap which meets one can say so.
    pub async fn sign_in_asking(&self, id: &str) -> Result<Option<Asking>, EngineError> {
        let end = Instant::now() + FIRST_CHECK;
        while self.state_of(id) == Some(State::Resolving) && Instant::now() < end {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let (url, hdrs) = self.waits_for_sign_in(id)?;
        let client = self.sign_in_client(id).await?;
        let (status, asker) = who_asks(&client, &url, &hdrs).await.map_err(|why| {
            if let ProbeFail::Check(s) = &why {
                self.now_a_check(id, &url, *s);
            }
            self.note_busy(id, &url, why)
        })?;
        if status == 401 {
            // A list from before this was noted can't say that the site asks for a password itself. The page would offer
            // Sign in, which does nothing for such a site, beside the saved name.
            let changed = self.update(id, |r, l| {
                let asks = l.asked_password.get();
                r.state == State::NeedsLink && r.url == url && std::mem::replace(&mut r.asks_password, asks) != asks
            });
            if changed == Some(true) {
                self.save();
            }
        }
        Ok(asker)
    }

    /// The same for a link that isn't a download yet, with the options of its `probe_url`. A share link has a sign-in of
    /// its own, and a user name inside the link stays out of the question. A busy server is left alone as after a question about
    /// a download.
    pub async fn link_sign_in_asking(&self, url: &str, options_json: &str) -> Result<Option<Asking>, EngineError> {
        let opts = parse_options(options_json)?;
        let (clean, _) = parse_http_url(url)?;
        if share_link::recognise(clean.as_str()).is_some() {
            return Ok(None);
        }
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        session::left_alone(self.busy_links.lock().get(clean.as_str()).copied())?;
        let (client, _) = self.scoped_client(clean.as_str(), opts.allow_lan).await?;
        let hdrs = LinkHeaders::from_options(&opts.headers.unwrap_or_default());
        match who_asks(&client, clean.as_str(), &hdrs).await {
            Err(ProbeFail::Check(_)) => Ok(None),
            Err(why) => Err(self.note_busy_link(clean.as_str(), opts.allow_lan, why)),
            Ok((_, asker)) => Ok(asker),
        }
    }

    /// Tries the password and goes on with the download. `AUTH_REQUIRED` or `LINK_REFUSED`: the site got it and refused
    /// it. Nothing has changed then, and nothing of it is kept.
    pub async fn sign_in(self: &Arc<Self>, id: &str, at: &Asking, username: &str, password: &str) -> Result<SignedIn, EngineError> {
        self.waits_for_sign_in(id)?;
        let client = self.sign_in_client(id).await?;
        let sign_in = SignIn::new(&client, at, username, password)
            .ok_or_else(|| EngineError::new(ErrorCode::InvalidArgument, "A saved password needs an https address"))?;
        self.sign_in_with(id, &client, Arc::new(sign_in)).await
    }

    pub(super) async fn sign_in_with(self: &Arc<Self>, id: &str, client: &Client, sign_in: Arc<SignIn>) -> Result<SignedIn, EngineError> {
        let (url, mut hdrs) = self.waits_for_sign_in(id)?;
        hdrs.sign_in = Some(sign_in.clone());
        let reply = probe_request(client, &url, None, &hdrs).await;
        let proof = sign_in.proof().await;
        let told = |why: ProbeFail, proof: Proof| match why {
            // The site asks for something else now, or turns everyone away. Nobody should go and check a good password.
            ProbeFail::Auth(_) | ProbeFail::Refused(_) if proof != Proof::Refused => {
                EngineError::new(ErrorCode::InvalidState, NOT_REFUSED)
            }
            why => {
                if let ProbeFail::Check(s) = &why {
                    self.now_a_check(id, &url, *s);
                }
                self.note_busy(id, &url, why)
            }
        };
        let reply = reply.map_err(|why| told(why, proof))?;

        // Where the download stopped may still be on its way to the disk. Everything below goes by that record.
        let (me, of) = (self.clone(), id.to_string());
        let _ = tokio::task::spawn_blocking(move || me.save_stop(&of)).await;
        let bytes = match self.bytes_prove(id, client, &url, None, &hdrs, &reply.info).await {
            Ok(Compared::Unreadable(why)) => return Err(storage_error(&why)),
            Ok(said) => said,
            // What the site took once in this call was a good password, whatever it says to a later request.
            Err(why) => {
                let proof = if sign_in.has_worked() { Proof::Works } else { sign_in.proof().await };
                return Err(told(why, proof));
            }
        };

        // The password and the step in one lock, and only while the download still waits with this link: it can have been
        // removed, or given another link, while the site checked the password.
        let _start = self.start_lock.lock();
        let (mut waited, mut same, mut held, mut private, mut refused) = (false, false, false, false, None);
        self.dispatch_if(id, None, None, |rec, live| {
            if rec.state != State::NeedsLink || rec.url != url {
                return None;
            }
            // A link found in a private tab marks a download that was added outside one, too.
            private = rec.private_tab || rec.stats.as_ref().is_some_and(|s| s.no_site);
            same = matches!(bytes, Compared::Same) && link_matches(rec.size, rec.validator.as_deref(), &reply.info);
            if !same && rec.link_unproven {
                // You gave it a link to another file, or to one that nothing shows to be its own. It waits on for the right one.
                waited = true;
                return None;
            }
            if same {
                rec.link_unproven = false;
                // As for a new link: a part nothing can be told about is never continued.
                if rec.held > 0 && rec.size.is_none() && rec.validator.is_none() {
                    if let Err(ev) = Self::reset_partial(rec) {
                        refused = Some(ev);
                        return None;
                    }
                    live.stopped = None;
                }
                live.sign_in = Some(sign_in.clone());
                live.auth = None;
                live.direct = None;
                live.attempts = 0;
                live.denied = 0;
                live.session.done();
                // The password takes the place of a user name in the link (`live.auth`), so nothing keeps the browser's session
                // from this link any more: a check it meets later offers the site's page.
                rec.link_login = false;
                rec.status = None;
                // Paused while it waited: it takes the sign-in and stays paused.
                rec.start_paused = rec.resume_paused;
                held = rec.start_paused;
            }
            waited = true;
            Some(Event::NewLink { matches: same })
        });
        if let Some(ev) = refused {
            return Err(storage_error(&ev));
        }
        if !waited {
            return Err(if self.state_of(id).is_none() {
                EngineError::not_found()
            } else {
                EngineError::new(ErrorCode::InvalidState, CHANGED_MEANWHILE_MSG)
            });
        }
        if matches!(bytes, Compared::Unknown) {
            return Err(EngineError::new(ErrorCode::AddAgain, ADD_AGAIN_MSG));
        }
        if !same {
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        self.hold_after_link(id, held);
        drop(_start);
        self.pump();
        // A site can ask only past the first byte, so the first request alone doesn't say that it took the password.
        Ok(SignedIn { private, taken: sign_in.has_worked() })
    }

    /// The site put a check that a person is there in front of its sign-in. The download waits on with its bytes, but now for
    /// that check, as if it had stopped the download itself (`wait_for_you`): the way on is the site's own page. For a
    /// download that no session of the browser can go with that page is no way on, and nothing would bring its sign-in back
    /// once the check is gone. So nothing changes there, and the next question may find the sign-in again.
    fn now_a_check(&self, id: &str, url: &str, status: u16) {
        let changed = self.update(id, |r, _| {
            if !wants_sign_in(r) || r.url != url || !(r.from_read || session::takes_session(r)) {
                return false;
            }
            r.asks_password = false;
            r.error = Some(if r.from_read {
                needs_link_info(Some(403), false, false, true, false)
            } else {
                session::WaitFor::Check.info(Some(status))
            });
            true
        });
        if changed == Some(true) {
            self.save();
        }
    }

    /// A link you gave met a 401 that asks for a name and password (`asks_password`). When it can be the download's own (`given_link`), the download waits for its sign-in from
    /// now on, with that link: the token in the old one may have run out. That goes for one that already says so, with or
    /// without a 401 (a restart lost what its link needs, or a link with a user name of its own was refused). It also goes for
    /// one that waits after a check, after a refusal that may have been one or after a web page, and that no session of the
    /// browser can go with: the sign-in is its only way on. A video-site read and a debrid job get a fresh link by
    /// themselves and stay as they are.
    /// `own_name`: the link came with a user name of its own, which the site has just refused.
    pub(super) fn now_a_sign_in(&self, id: &str, url: &str, asks_password: bool, private_tab: bool, own_name: bool) -> GivenLink {
        // Many sites answer a wrong or old token with a plain 401. That is a no to this link, and no name and password helps.
        if !asks_password {
            return GivenLink::Refused;
        }
        let mut said = GivenLink::Refused;
        let changed = self.update(id, |r, _| {
            let Some(e) = r.error.as_ref().filter(|_| r.state == State::NeedsLink && !r.from_read && !r.secret_link) else {
                return false;
            };
            if wants_sign_in(r) && r.url == url {
                if own_name {
                    return false;
                }
                said = GivenLink::Taken;
                return !std::mem::replace(&mut r.asks_password, true);
            }
            let moves = match e.code.as_str() {
                "AUTH_REQUIRED" => true,
                "SITE_CHECK" | "LINK_REFUSED" | "LINK_EXPIRED" | "PAGE_INSTEAD" => !session::takes_session(r),
                _ => false,
            };
            let Some(proven) = given_link(r, url).filter(|_| moves) else {
                if needs_adding_again(r, url) {
                    said = GivenLink::AddAgain;
                }
                return false;
            };
            if wants_sign_in(r) {
                said = GivenLink::Taken;
            }
            if r.url != url {
                // The link you gave takes the place of the old one in the same step. The questions about the sign-in, and the
                // password, go to the link the download has, and without its secret that is another address.
                r.url = url.to_string();
                r.private_tab |= private_tab;
                // The site's noes to a session were about the link before.
                r.session_tries = 0;
                // That one sent the file whole. What this one sends isn't known.
                r.unproven_whole = false;
                // What looks like a fresh token can lead to another file, too. When the sign-in can tell, it does.
                r.link_unproven |= !proven || knows_file(r);
            }
            r.link_cut = false;
            r.wait_for = None;
            r.asks_password = true;
            r.error = Some(needs_link_info(Some(401), false, false, false, false));
            true
        });
        if changed == Some(true) {
            self.save();
        }
        said
    }

    /// The link and headers of a download whose site answered 401. A stream and a share link have a sign-in of their own.
    /// A 401 that is a check for a person takes no password, and a busy server is left alone for as long as it asked. One that
    /// already waits for such a check says so, because a tap on Add a link can come after its first probe met it.
    fn waits_for_sign_in(&self, id: &str) -> Result<(String, LinkHeaders), EngineError> {
        let found = self
            .update(id, |r, l| {
                if r.state == State::NeedsLink && r.error.as_ref().is_some_and(|e| e.code == "SITE_CHECK") {
                    return Err(EngineError::new(ErrorCode::SiteCheck, session::CHECK_COPY));
                }
                if !wants_sign_in(r) || r.stream.is_some() || r.secret_link || share_link::recognise(&r.url).is_some() {
                    return Err(EngineError::new(ErrorCode::InvalidState, NOT_WAITING));
                }
                l.session.left_alone()?;
                Ok((r.url.clone(), LinkHeaders::from_live(l)))
            })
            .ok_or_else(EngineError::not_found)?;
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        found
    }

    /// The download's own client (proxy, address guard), its allowed host pinned as for its transfer.
    async fn sign_in_client(&self, id: &str) -> Result<Client, EngineError> {
        if self.pin_lan_host(id).await.is_err() {
            return Err(probe_error(ProbeFail::Net));
        }
        self.client_for_id(id)
    }
}
