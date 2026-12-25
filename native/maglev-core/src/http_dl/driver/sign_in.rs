//! A download that waits because its site asks for a name and password, answered with a saved password.
//!
//! Kotlin asks who wants to know (`sign_in_asking`), the person taps a saved name of exactly that address and unlocks,
//! and Kotlin hands the password over once (`sign_in`). It is tried with one small request first. Only when the site
//! takes it does the download get it, in memory (`Live::sign_in`). States: `specs/link-downloads/SignIn.tla`.

use super::*;
use crate::http_dl::sign_in::{asking, Asking};

const NOT_WAITING: &str = "This download doesn't wait for a sign-in";

impl Downloads {
    /// Which address and area ask for the sign-in. Asked anew each time, so nothing about it is stored. `None` when a
    /// saved password can't answer: a plain http address, another kind of sign-in, or a site that doesn't ask any more.
    pub async fn sign_in_asking(&self, id: &str) -> Result<Option<Asking>, EngineError> {
        let (url, hdrs) = self.waits_for_sign_in(id)?;
        let client = self.sign_in_client(id).await?;
        let first = hdrs.apply(client.get(&url).header(ACCEPT_ENCODING, "identity").header(RANGE, "bytes=0-0"), &url);
        let resp = send_following(&client, first, &hdrs.picker(&url)).await.map_err(|_| probe_error(ProbeFail::Net))?;
        Ok(if resp.status().as_u16() == 401 { asking(resp.url(), resp.headers()) } else { None })
    }

    /// Tries the password and goes on with the download. A refused one is `AUTH_REQUIRED`: nothing has changed then, and
    /// nothing of it is kept.
    pub async fn sign_in(self: &Arc<Self>, id: &str, at: &Asking, username: &str, password: &str) -> Result<(), EngineError> {
        let (url, mut hdrs) = self.waits_for_sign_in(id)?;
        let client = self.sign_in_client(id).await?;
        let sign_in = SignIn::new(&client, at, username, password)
            .map(Arc::new)
            .ok_or_else(|| EngineError::new(ErrorCode::InvalidArgument, "A saved password needs an https address"))?;
        hdrs.sign_in = Some(sign_in.clone());
        let reply = probe_request(&client, &url, None, &hdrs).await.map_err(probe_error)?;

        // Where the download stopped may still be on its way to the disk. Everything below goes by that record.
        let (me, of) = (self.clone(), id.to_string());
        let _ = tokio::task::spawn_blocking(move || me.save_stop(&of)).await;

        // The password and the step in one lock, and only while the download still waits with this link: it can have been
        // removed, or given another link, while the site checked the password.
        let _start = self.start_lock.lock();
        let (mut waited, mut same, mut held, mut refused) = (false, false, false, None);
        self.dispatch_if(id, None, None, |rec, live| {
            if rec.state != State::NeedsLink || rec.url != url {
                return None;
            }
            same = link_matches(rec.size, rec.validator.as_deref(), &reply.info);
            if same {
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
        if !same {
            return Err(EngineError::new(ErrorCode::FileChanged, FILE_CHANGED_MSG));
        }
        self.hold_after_link(id, held);
        drop(_start);
        self.pump();
        Ok(())
    }

    /// The link and headers of a download whose site answered 401. A stream and a share link have a sign-in of their own.
    fn waits_for_sign_in(&self, id: &str) -> Result<(String, LinkHeaders), EngineError> {
        let found = self
            .update(id, |r, l| {
                let asked = r.state == State::NeedsLink && r.error.as_ref().and_then(|e| e.http_status) == Some(401);
                (asked && r.stream.is_none() && !r.secret_link && share_link::recognise(&r.url).is_none())
                    .then(|| (r.url.clone(), LinkHeaders::from_live(l)))
            })
            .ok_or_else(EngineError::not_found)?;
        if self.network_blocked() {
            return Err(EngineError::new(ErrorCode::Blocked, BLOCKED_MSG));
        }
        found.ok_or_else(|| EngineError::new(ErrorCode::InvalidState, NOT_WAITING))
    }

    /// The download's own client (proxy, address guard), its allowed host pinned as for its transfer.
    async fn sign_in_client(&self, id: &str) -> Result<Client, EngineError> {
        if self.pin_lan_host(id).await.is_err() {
            return Err(probe_error(ProbeFail::Net));
        }
        self.client_for_id(id)
    }
}
