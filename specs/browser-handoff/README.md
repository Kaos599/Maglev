# Retrying an interrupted download

A trusted tap can start a main-frame HTTP(S) GET whose last path segment names
a file. Any ending counts except a page's (`.html`, `.php`), page data
(`.json`, `.xml`, `.ashx`), a common site name's (`/site/example.com`) and
digits (`/title.123`), unless the digits number a split file (`disc.7z.001`).
A page such as `/john.doe` still passes for a file. Its Retry opens the page
and downloads nothing. If the menu immediately goes back one history entry to the exact same visible URL
before a response arrives, the active browser view can offer a retry. The
cancelled request never shows its headers, so the name is the only sign that a
file was meant and the content type is unverified. That is why Maglev asks
again instead of starting the download itself.

ArchiveHandoff-archives keeps the earlier rule, which knew archive names only:
a tapped video, app or PDF went back without a word, and BothOrders fails.
ArchiveHandoff-pages offers every address, and RecoveryEligible fails on a page.

The browser captures the request only after navigation checks and main-frame
filter approval. It retains the address and the observed Referer and
User-Agent in native memory. The offer contains a random ticket and its expiry. It
makes no request. A tap on Retry consumes that ticket once and submits the
address through ordinary WebView link navigation. WebView still applies URL
cleanup, list rules, redirect restrictions, and HTTPS handling. The typed
address exception for LAN hosts does not apply.

| Model action | Kotlin |
| --- | --- |
| Start, Filter | `shouldOverrideUrlLoading` arms the candidate, and `shouldInterceptRequest` records approval |
| Back, Offer | `doUpdateVisitedHistory` checks the exact history step and queues the note for the next main-thread turn |
| Listener | `onDownload` retires a matching candidate or ticket before handling the response normally |
| Retire | A new navigation or document, explicit history action, tab switch, refusal, error, expiry or teardown revokes the ticket |
| Retry | `retryInterruptedDownload` validates ownership, age and address policy, then uses `loadFromLink` |

A matching `net::ERR_ABORTED` callback may leave the candidate
pending for the same-URL history proof. CancelCallback may precede filter approval.
It grants no approval and cannot extend the original deadline. After the confirmation window, Timeout can only prompt another tap in the same document.
An issued ticket, a listener, rejection or a new attempt suppresses that notice. Other failures disqualify it. The
ticket expires after 30 seconds and stays tied to the same history position.
The matching listener can invalidate a ticket even after the note appears. An unrelated response leaves it valid.

Run `npm run models -- specs/browser-handoff --jobs 1`. The rejected
designs demonstrate lost early callbacks, early offers, stale ownership, repeated retry, automatic
requests and a listener that fails to revoke. `ArchiveHandoffTest` covers
history and request identity, revocation, metadata, expiry and the URL
allowlist. The browser lifecycle contracts check callback gating and the
native retry entry point.

Android's download listener gives the URL without a navigation ID. A real response
for the exact same address in the current view takes priority over an outstanding
retry for that address, even if two clicks requested it. This can retire a later
offer, but avoids asking the user to start the same file twice. A response for
a different address does not consume the ticket.

History and filter approval can arrive in either order. After approval, one
posted UI check reads the live history index again for the same navigation.
The actual history change must happen within one second. When it arrives first,
the filter and UI thread have until 1.5 seconds from the request to confirm it and issue the ticket.
Leaving the matching history entry retires the pending confirmation.
HandoffTiming checks eventual delivery at those boundaries for a stable owner
with no intervening listener or policy change. Its negative case applies
the history deadline to the later confirmation instead.
The missed-order model drops the second check and violates BothOrders.

RepeatDownload covers the next gesture after a successful retry. An attachment
leaves the current page in place and may never report a page finish. A retry
keeps the original page's loaded flag until a new document starts. The negative
case clears it immediately, preventing the next eligible tap from arming.
