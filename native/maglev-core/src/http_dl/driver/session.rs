//! A download the site stopped for you: a check that a person is there, a sign-in, or a web page in place of the file
//! (model: specs/link-downloads/PassedCheck.tla). Maglev answers none of them. You do it on the site's own page in
//! Maglev's browser, and the download then asks its own link again with the session the site gave you.

use super::*;

/// Sessions tried since the last saved byte before Maglev stops asking.
const MAX_TRIES: u8 = 3;

/// How much of a web page is read to tell a check from any other page, and for how long.
const MARKS_IN: usize = 8 * 1024;
const MARKS_WAIT: Duration = Duration::from_secs(5);

/// What a site sent when it stopped the download. It only picks the words and the button.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WaitFor {
    Check,
    Page,
}

impl WaitFor {
    pub(super) fn info(self, status: Option<u16>) -> DlErrInfo {
        let (code, message) = match self {
            WaitFor::Check => ("SITE_CHECK", CHECK_COPY),
            WaitFor::Page => ("PAGE_INSTEAD", PAGE_COPY),
        };
        DlErrInfo { code: code.to_string(), message: message.to_string(), http_status: status }
    }
}

pub(super) const CHECK_COPY: &str = "This site wants to check that you're a person.";
pub(super) const PAGE_COPY: &str = "The site sent a web page instead of the file.";
const NOT_NOW: &str = "This download can't be asked again with that session";

/// Marks an answer whose page is a known check. Only an answer that is a web page is read, and none of it is kept: a
/// page is never the file, so nothing else wants its body.
pub(super) async fn mark_check(resp: &mut reqwest::Response, status: u16, h: &mut Headers) {
    if h.check || !matches!(status, 200 | 401 | 403 | 429 | 503) || !crate::http_dl::rules::is_page(h.content_type.as_deref()) {
        return;
    }
    let mut start = Vec::new();
    let _ = tokio::time::timeout(MARKS_WAIT, async {
        while start.len() < MARKS_IN {
            match resp.chunk().await {
                Ok(Some(c)) => start.extend_from_slice(&c),
                _ => break,
            }
        }
    })
    .await;
    start.truncate(MARKS_IN);
    h.check = crate::http_dl::rules::is_check_page(&String::from_utf8_lossy(&start));
}

/// Did the browser find this link as a file on a page? A page in its place is then worth one look by you; a link you
/// pasted that opens a page is just a page.
fn found_on_page(r: &DlRecord) -> bool {
    takes_session(r) && r.page_url.as_deref().is_some_and(|p| safe_url(p) != safe_url(&r.url))
}

/// Can this download use the browser's normal session at all? A video-site read and a debrid job fetch their own fresh
/// link. A private tab's session stays with that tab. A link that lost its secret to a restart is no longer the link.
fn takes_session(r: &DlRecord) -> bool {
    !r.from_read && !r.secret_link && !r.private_tab && !r.link_cut && !r.link_login
}

fn progress(r: &DlRecord) -> u64 {
    r.held + r.stream.as_ref().map_or(0, |s| s.segments_done as u64)
}

/// The same cookies, in whatever order the browser lists them.
fn same_jar(a: &[HostCookie], b: &[HostCookie]) -> bool {
    a.len() == b.len() && a.iter().all(|c| b.contains(c)) && b.iter().all(|c| a.contains(c))
}

/// Tries since the last saved byte: new bytes start the count again.
fn tries(r: &DlRecord) -> u8 {
    if progress(r) > r.session_held { 0 } else { r.session_tries }
}

/// The snapshot's `session_wait`: "open" while the browser's session may be tried, "over" after the last try.
pub(super) fn session_wait(r: &DlRecord) -> Option<&'static str> {
    let stopped = r
        .error
        .as_ref()
        .is_some_and(|e| matches!(e.code.as_str(), "SITE_CHECK" | "PAGE_INSTEAD" | "AUTH_REQUIRED" | "LINK_REFUSED"));
    if r.state != State::NeedsLink || !stopped || !takes_session(r) || r.unproven_whole {
        return None;
    }
    Some(if tries(r) < MAX_TRIES { "open" } else { "over" })
}

impl Downloads {
    /// The site stopped a running download or its probe. It waits for you with its bytes.
    pub(super) fn wait_for_you(self: &Arc<Self>, id: &str, why: WaitFor, status: Option<u16>) {
        self.dispatch_if(id, None, None, |r, _| {
            let ev = match r.state {
                State::Resolving => Event::ProbeAuth,
                State::Downloading => Event::Auth,
                _ => return None,
            };
            // A video-site read or a debrid job gets a fresh link by itself, which a refused link asks for.
            let own_way = r.from_read || r.secret_link;
            r.status = if own_way && why == WaitFor::Check { Some(403) } else { status };
            r.wait_for = if own_way { None } else { Some(why) };
            Some(ev)
        });
    }

    /// A web page came in place of the file. True when the download waits for you: the browser found the link as a
    /// file, or (`saved`, a stream) some of it is on the phone. False: a real page, or a plain resume that waits as an
    /// expired link, as before.
    pub(super) fn page_waits(self: &Arc<Self>, id: &str, saved: bool) -> bool {
        let waits = self.update(id, |r, _| found_on_page(r) || (saved && progress(r) > 0 && takes_session(r))).unwrap_or(false);
        if waits {
            self.wait_for_you(id, WaitFor::Page, None);
        }
        waits
    }

    /// Asks the download's own link again with the browser's session (`options.session`).
    pub(super) async fn refresh_session(
        self: &Arc<Self>, id: &str, mut opts: DownloadOptions, current: &(dyn Fn() -> bool + Sync),
    ) -> Result<(), EngineError> {
        let url = self.claim_session(id, &mut opts)?;
        let answer = self.refresh_with(id, &url, opts, current).await;
        match answer {
            Err(e) => Err(self.session_refused(id, e)),
            ok => ok,
        }
    }

    /// Claims a try in one step under the list's lock, before the network is asked: the download still waits, the
    /// session is not the one it was last asked with, and it is not the fourth. The count is saved with it.
    fn claim_session(&self, id: &str, opts: &mut DownloadOptions) -> Result<String, EngineError> {
        // Only what a session is. The rest of a refresh's options don't belong to this.
        *opts = DownloadOptions { headers: Some(opts.headers.take().unwrap_or_default()), session: true, ..Default::default() };
        let h = opts.headers.as_mut().expect("set above");
        let claimed = self
            .update(id, |r, l| {
                if session_wait(r) != Some("open") {
                    return None;
                }
                // What the browser sent when it found the file stays: a player inside the page has its own referer, and
                // the app now knows the page alone. After a restart nothing is left of it, and the page's has to do.
                if l.user_agent.is_some() {
                    h.referer = l.referer.clone();
                    h.origin = l.origin.clone();
                    h.retry_origin = l.retry_origin.clone();
                }
                h.user_agent = h.user_agent.take().or_else(|| l.user_agent.clone());
                let jar = h.host_cookies();
                if l.cookie == h.cookie && same_jar(&l.host_cookies, &jar) && l.user_agent == h.user_agent {
                    return None;
                }
                (l.cookie, l.host_cookies, l.user_agent) = (h.cookie.clone(), jar, h.user_agent.clone());
                r.session_tries = tries(r) + 1;
                r.session_held = progress(r);
                Some(r.url.clone())
            })
            .ok_or_else(EngineError::not_found)?;
        let url = claimed.ok_or_else(|| EngineError::new(ErrorCode::InvalidState, NOT_NOW))?;
        self.save();
        Ok(url)
    }

    /// The answer was not the file. The download goes on waiting with its bytes and says what the site wants now. A web
    /// page after the last try, with nothing saved, is a real page and ends it: before that it may be the sign-in page.
    fn session_refused(self: &Arc<Self>, id: &str, e: EngineError) -> EngineError {
        let status = e.http_status;
        let mut out = e;
        let step = self.dispatch_if(id, None, None, |r, _| {
            if r.state != State::NeedsLink {
                return None;
            }
            let info = match out.code {
                ErrorCode::SiteCheck => WaitFor::Check.info(status),
                ErrorCode::NotAFile if progress(r) == 0 && tries(r) >= MAX_TRIES => return Some(Event::NotAFile),
                ErrorCode::NotAFile => {
                    out = EngineError::new(ErrorCode::PageInstead, PAGE_COPY);
                    WaitFor::Page.info(None)
                }
                ErrorCode::AuthRequired | ErrorCode::LinkRefused => needs_link_info(status, r.needs_login, r.link_login, false, false),
                _ => return None,
            };
            r.error = Some(info);
            None
        });
        if step.is_none() {
            self.save();
        }
        out
    }
}
