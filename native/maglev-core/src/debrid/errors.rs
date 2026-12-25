//! The debrid error vocabulary: one code per way a service can say no, and the plain-English title for each.
//!
//! Codes are the `DEBRID_*` set in `handbook/engine-boundary.md`. Titles follow the error table in the design: they say
//! what happened in plain words, never a service code. `message()` is safe to show and to log.

use std::time::Duration;

use super::Service;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum DebridCode {
    /// The key was revoked, reset or never valid.
    SignIn,
    /// AllDebrid wants the user to confirm a new sign-in place by email.
    Confirm,
    AccountClosed,
    /// The plan doesn't allow it, or premium ended.
    Plan,
    /// The service's plan can't be used from apps at all (TorBox Free). Nothing but a paid plan changes that.
    PlanNoApps,
    /// The torrent is bigger than the plan's size cap.
    TooLarge,
    /// Active slots full, or the adds for the day or month are used.
    Limit,
    /// The download allowance is used.
    Quota,
    /// The service is down, busy, rate limiting, or Maglev could not reach it. Retried by itself.
    Unavailable,
    /// The service gave up on the torrent.
    Failed,
    Refused,
    /// The service refuses this network (VPN or server address).
    NetworkRefused,
    /// The torrent is no longer on the service.
    Gone,
    OtherAccount,
    /// The job was saved without the account it was sent with, so nothing shows that it was this one.
    AccountUnknown,
    /// The service answered in a way Maglev does not understand.
    Unknown,
    /// The magnet or torrent is not valid. Sent as the existing `INVALID_SOURCE` code.
    InvalidSource,
    // The three below are not errors for the user. They steer the job and never reach the screen.
    /// TorBox `DUPLICATE_ITEM` or "already queued": the torrent is already on the account. The job uses that copy.
    AlreadyOnService,
    /// TorBox `DOWNLOAD_NOT_CACHED` for an add made with `add_only_if_cached`: nothing was added.
    NotCached,
    /// The sign-in code is not used yet. Keep polling.
    AuthPending,
}

impl DebridCode {
    /// The wire code. The internal steering kinds have none.
    pub fn as_str(&self) -> Option<&'static str> {
        Some(match self {
            DebridCode::SignIn => "DEBRID_SIGN_IN",
            DebridCode::Confirm => "DEBRID_CONFIRM",
            DebridCode::AccountClosed => "DEBRID_ACCOUNT_CLOSED",
            DebridCode::Plan => "DEBRID_PLAN",
            DebridCode::PlanNoApps => "DEBRID_PLAN_NO_APPS",
            DebridCode::TooLarge => "DEBRID_TOO_LARGE",
            DebridCode::Limit => "DEBRID_LIMIT",
            DebridCode::Quota => "DEBRID_QUOTA",
            DebridCode::Unavailable => "DEBRID_UNAVAILABLE",
            DebridCode::Failed => "DEBRID_FAILED",
            DebridCode::Refused => "DEBRID_REFUSED",
            DebridCode::NetworkRefused => "DEBRID_NETWORK_REFUSED",
            DebridCode::Gone => "DEBRID_GONE",
            DebridCode::OtherAccount => "DEBRID_OTHER_ACCOUNT",
            DebridCode::AccountUnknown => "DEBRID_ACCOUNT_UNKNOWN",
            DebridCode::Unknown => "DEBRID_UNKNOWN",
            DebridCode::InvalidSource => "INVALID_SOURCE",
            DebridCode::AlreadyOnService | DebridCode::NotCached | DebridCode::AuthPending => return None,
        })
    }

    /// Plain-English title. Uses the service's name where the design does.
    pub fn title(&self, service: Service) -> String {
        let n = service.display();
        match self {
            DebridCode::SignIn => format!("{n} signed you out"),
            DebridCode::Confirm => format!("{n} wants to confirm this sign-in"),
            DebridCode::AccountClosed => format!("{n} has closed this account"),
            DebridCode::Plan => format!("Your {n} plan doesn't allow this"),
            DebridCode::PlanNoApps => format!("Your {n} plan can't be used from apps"),
            DebridCode::TooLarge => format!("Too big for your {n} plan"),
            DebridCode::Limit => format!("Your {n} account is full"),
            DebridCode::Quota => format!("You've used today's {n} download allowance"),
            DebridCode::Unavailable => format!("{n} isn't answering"),
            DebridCode::Failed => format!("{n} couldn't fetch this torrent"),
            DebridCode::Refused => format!("{n} refused this torrent"),
            DebridCode::NetworkRefused => format!("{n} doesn't allow this network"),
            DebridCode::Gone => format!("This torrent is no longer on {n}"),
            DebridCode::OtherAccount => format!("This was sent with another {n} account"),
            DebridCode::AccountUnknown => format!("Maglev can't tell which {n} account this was sent with"),
            DebridCode::Unknown => format!("{n} answered in a way Maglev doesn't understand"),
            DebridCode::InvalidSource => "This magnet link isn't valid".to_string(),
            DebridCode::AlreadyOnService => format!("This torrent is already on {n}"),
            DebridCode::NotCached => format!("{n} doesn't have this yet"),
            DebridCode::AuthPending => "Waiting for you to sign in".to_string(),
        }
    }

    /// True when waiting and trying again can fix it without the user.
    pub fn is_transient(&self) -> bool {
        matches!(self, DebridCode::Unavailable)
    }
}

/// A failed service call. `message` is the plain title; it never holds a token, link, hash or file name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DebridError {
    pub service: Service,
    pub code: DebridCode,
    pub message: String,
    pub http_status: Option<u16>,
    /// The service's own error code (for example `ACTIVE_LIMIT`). Safe to copy into "Copy details".
    pub service_code: Option<String>,
    pub retry_after: Option<Duration>,
}

impl DebridError {
    pub fn new(service: Service, code: DebridCode, http_status: Option<u16>, service_code: Option<String>) -> Self {
        DebridError {
            service,
            code,
            message: code.title(service),
            http_status,
            service_code,
            retry_after: None,
        }
    }

    pub fn with_retry_after(mut self, d: Option<Duration>) -> Self {
        self.retry_after = d;
        self
    }

    /// An answer that could not be read (not JSON, wrong shape).
    pub fn unreadable(service: Service, http_status: Option<u16>) -> Self {
        DebridError::new(service, DebridCode::Unknown, http_status, None)
    }

    /// The call never got an answer (DNS, connect, timeout). Retried by itself.
    pub fn unreachable(service: Service) -> Self {
        DebridError::new(service, DebridCode::Unavailable, None, None)
    }

    /// The answer came from something between Maglev and the service (a firewall's page, a network's own sign-in page),
    /// see `HttpReply::not_json`. No answer at all, a rate limit or a 5xx is the service being away instead.
    pub fn is_from_between(&self) -> bool {
        self.code == DebridCode::Unavailable && self.service_code.is_none() && self.http_status.is_some_and(|s| s < 500 && s != 429)
    }

    /// The service looked at the request and said no for good: trying the same thing again will not change the answer.
    /// A rejected key, a busy service and an answer Maglev could not read are not refusals.
    pub fn refuses_add(&self) -> bool {
        match self.code {
            DebridCode::Limit
            | DebridCode::Quota
            | DebridCode::Plan
            | DebridCode::PlanNoApps
            | DebridCode::TooLarge
            | DebridCode::InvalidSource | DebridCode::AccountClosed | DebridCode::Confirm | DebridCode::NetworkRefused => true,
            DebridCode::SignIn | DebridCode::Unavailable | DebridCode::Unknown | DebridCode::AlreadyOnService => false,
            _ => self.service_code.is_some() && self.http_status.map(|s| (400..500).contains(&s)).unwrap_or(false),
        }
    }
}

/// The first HTTP-level classification, used when the body gives no service code: 429, 503 and 5xx mean
/// "try again later"; 401 means the key; everything else (a 403 included, which a service also uses for a plan
/// limit) is not understood.
pub fn code_from_status(status: u16) -> DebridCode {
    match status {
        401 => DebridCode::SignIn,
        429 | 500..=599 => DebridCode::Unavailable,
        _ => DebridCode::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_match_the_design_table() {
        assert_eq!(DebridCode::SignIn.title(Service::TorBox), "TorBox signed you out");
        assert_eq!(DebridCode::Limit.title(Service::TorBox), "Your TorBox account is full");
        assert_eq!(DebridCode::PlanNoApps.title(Service::TorBox), "Your TorBox plan can't be used from apps");
        assert_eq!(DebridCode::TooLarge.title(Service::TorBox), "Too big for your TorBox plan");
        assert_eq!(DebridCode::NetworkRefused.title(Service::AllDebrid), "AllDebrid doesn't allow this network");
    }

    fn reply(status: u16, body: &str) -> super::super::http::HttpReply {
        super::super::http::HttpReply { status, retry_after: None, body: body.to_string() }
    }

    const PAGE: &str = "<!doctype html><title>Checking your browser</title>";

    // A firewall, a captcha page or a network's sign-in page answers in the service's place. It knows nothing about the
    // key, so the key stays and the call is made again later.
    #[test]
    fn a_page_in_the_services_place_says_nothing_about_the_key() {
        use super::super::{alldebrid, offcloud, premiumize, realdebrid, torbox};
        type Read = fn(&super::super::http::HttpReply) -> DebridError;
        let services: [(&str, Read); 5] = [
            ("torbox", |r| torbox::parse_account(r).unwrap_err()),
            ("alldebrid", |r| alldebrid::parse_account(r).unwrap_err()),
            ("realdebrid", |r| realdebrid::parse_account(r).unwrap_err()),
            ("offcloud", |r| offcloud::parse_account(r).unwrap_err()),
            ("premiumize", |r| premiumize::parse_account(r, 0).unwrap_err()),
        ];
        for (name, read) in services {
            for status in [200, 302, 400, 401, 403, 404, 503] {
                assert_eq!(read(&reply(status, PAGE)).code, DebridCode::Unavailable, "{name} {status}");
            }
            // The service's own bare 401 is still a refused key.
            assert_eq!(read(&reply(401, "")).code, DebridCode::SignIn, "{name}");
        }
        assert_eq!(offcloud::parse_account(&reply(403, "")).unwrap_err().code, DebridCode::Unavailable);
    }

    // The same page while the user signs in: the code has not expired and nothing was refused, so the sheet says it
    // can't reach the service and asks again.
    #[test]
    fn a_page_in_the_services_place_does_not_end_a_sign_in() {
        use super::super::{alldebrid, realdebrid, torbox};
        for status in [200, 401, 403, 404] {
            let r = reply(status, PAGE);
            let codes = [
                torbox::parse_device_start(&r).unwrap_err().code,
                torbox::parse_device_token(&r).unwrap_err().code,
                alldebrid::parse_pin_get(&r).unwrap_err().code,
                alldebrid::parse_pin_check(&r).unwrap_err().code,
                realdebrid::parse_device_code(&r).unwrap_err().code,
                realdebrid::parse_credentials(&r).map(|c| format!("{c:?}")).unwrap_err().code,
                realdebrid::parse_token(&r).unwrap_err().code,
            ];
            assert_eq!(codes, [DebridCode::Unavailable; 7], "{status}");
        }
    }

    #[test]
    fn steering_kinds_have_no_wire_code() {
        assert!(DebridCode::AlreadyOnService.as_str().is_none());
        assert!(DebridCode::NotCached.as_str().is_none());
        assert!(DebridCode::AuthPending.as_str().is_none());
        assert_eq!(DebridCode::Unknown.as_str(), Some("DEBRID_UNKNOWN"));
        assert_eq!(DebridCode::PlanNoApps.as_str(), Some("DEBRID_PLAN_NO_APPS"));
        assert_eq!(DebridCode::TooLarge.as_str(), Some("DEBRID_TOO_LARGE"));
    }
}
