# News from Maglev

**Proposal for #1038 · Awaiting approval.** Review the [accessible mockups](../../specs/news-reminders/mockups.html) and [checked model](../../specs/news-reminders/README.md) before implementation. Open the HTML locally for the visual preview. The copy and destinations are also below.

## Decisions for approval

1. **Start off.** Offer one optional invitation in setup, separate from Android permission. “Want occasional news from Maglev?” Offer **Keep off** and **Turn on news**. Skipping keeps it off. Existing installs stay off and can use Settings. This trades reach for less risk to download notices.
2. **Retire the automatic star prompt.** Today [the prompt](../../utils/star.ts) can appear after three completions and seven days and can ask again. Keeping both would allow two requests on different clocks. Keep the voluntary [star ticket](../../components/settings/StarTicket.tsx). Import the old starred, never and prior dismissal signals to suppress the support message. Never interpret an old dismissal as consent or a news strike.
3. **Offer one feature ever.** Try Browser first because it accepts a page, then video links for a specific download, then Watches for recurring searches. Skip unavailable or already used choices. Skip the whole opportunity if none qualify.
4. **Let missed moments expire.** No morning catch-up or backlog. One release note per distinct installed upgrade with bundled changes, even if earlier versions also had notes. If a milestone and upgrade arrive together, check the milestone first. The first eligible post consumes the slot. A skipped milestone never shifts another message forward.
5. **Make two consecutive refusals permanent for this installation.** Lock the switch off with an explanation. Ordinary switch-off remains reversible. Clearing app data or reinstalling starts fresh with news off.

## Notification previews

Android draws the app identity, time and action layout. Read each block as one expanded notification. Every **Not now** removes just that card.

### Fifth finished download

> **Join the Maglev community**
>
> Ask a question or share a tip on r/MaglevDownloader.
>
> **Not now**

Tap opens [r/MaglevDownloader](https://www.reddit.com/r/MaglevDownloader/).

### Twentieth finished download

> **Find files as you browse**
>
> Open a page in Maglev’s browser to see files and videos you can save.
>
> **Not now**

Tap opens `/browse`. The alternatives, in order, use the same action.

| Title | Body | Tap |
| --- | --- | --- |
| Save a video from a link | Paste a video page link to choose a quality. | `/add-torrent` |
| Watch for a title | Search for a title, then tap Watch to hear when a new copy appears. | `/search` |

Open [Search](../../app/%28tabs%29/search.tsx) without a preset query. After a search finishes, **Watch** saves the query and category. Opening the reminder alone never creates a Watch or starts a transfer.

### Fiftieth finished download

> **Want to support Maglev?**
>
> Give the project a star or sponsor its development.
>
> **Star on GitHub**　 **Sponsor**　 **Not now**

The body and first action open [the repository](https://github.com/Kaos599/Maglev). Sponsor opens [GitHub Sponsors](https://github.com/sponsors/Kaos599). Reuse the About destinations. Neither tap commits a star or payment.

### First launch after an upgrade

> **What’s new in Maglev?**
>
> Read the changes in this update.
>
> **Not now**

Open [the installed release notes](../../app/settings/whats-new.tsx) at `/settings/whats-new`. Skip first install, reinstall, downgrade, reused versions, missing notes and versions already read. On upgrade, cancel the previous version’s visible note and invalidate its actions before checking whether the new note can appear. Do this even when the new version has no notes or fails a gate. Preserve the last send time, receipts and refusal streak. Leave other visible reminders in place. An upgrade before download five expires immediately.

## Settings → Notifications

> **News from Maglev**　 Off
>
> Tips, updates and ways to support Maglev. At most once every 14 days. Download alerts stay the same.

When on, show “Choose ‘Not now’ twice in a row to stop reminders for good.” After two refusals, show “Off · Locked” and “You chose ‘Not now’ twice. Reminders have stopped for good.”

Add one switch row to [Notifications](../../app/settings/notifications.tsx) and the identical title to [Settings search](../../utils/settingsIndex.ts) with news, reminders, Reddit, star, sponsor, tips and release notes. Search must scroll to and highlight the row. Use theme fonts and colours. Expose one switch name, checked state and disabled reason. Give the whole row at least 48 dp of height. Keep any Android settings action separate. Allow wrapping at 200% text. Test TalkBack order from title through body and actions, dark and light themes, narrow screens and expanded system controls.

Use a new silent, low-importance **News from Maglev** channel on API 26+ with a fresh ID such as `maglev_news`. [Notifications.kt](../../modules/maglev-engine/android/src/main/java/com/maglev/engine/service/Notifications.kt) already uses `maglev_reminders` for **Needs you**. Never reuse that ID, `transfers`, `completed`, their groups, or their notification IDs. Cancel only the reserved news ID. Keep news out of foreground service, summary, badge and transfer permission flows.

If the channel is blocked, preserve the saved switch, explain “Android has blocked these reminders” and offer **Open news settings** for that channel only. On API 24–25 use silent low priority and just the in-app switch. If app notifications or permission are blocked, skip news without requesting access. Android’s app-wide block still affects all notifications. See [Android channels](https://developer.android.com/develop/ui/views/notifications/channels) and [notification actions](https://developer.android.com/develop/ui/views/notifications/build-notification).

## Delivery contract

### Count each successful download once

1. **Establish a baseline.** Before accepting new work at rollout, record existing finished downloads as seen without increasing the count. Register unfinished downloads as eligible. If migration cannot establish the baseline, defer news until it can. Never treat a restart as rollout.
2. **Give each download a durable identity.** Persist a local key combining the engine, record ID and a new generation at admission, before the transfer can finish. Restores, retries, rechecks and seeding retain it. An explicit new download gets a fresh generation even when the file and ID match.
3. **Record success at the source.** Save a pending success key with the durable completion, including background work. Retain it through removal until acknowledged. Exclude failures, cancellations, metadata and skipped items. The first observation may already say finished. A poll that saw the download running is never required.
4. **Consume once.** In one serialized transaction insert the unique receipt, increment the local count only on first insertion and consume any milestone decision, even while opted out. Acknowledge the source only after commit. Reconcile pending successes on restart. Credit previously uncounted successes, but expire missed notifications. Keep receipts through retries and removal until the source can no longer replay them. Store no file names or URLs.

For example, at four completions a new link can finish before the first poll. Credit number five once. If the app closes after commit but before acknowledgement, replay leaves the count at five and cannot send a second invitation.

### Decide whether to post

- Serialize candidate evaluation and responses in Kotlin. At the actual posting decision recheck consent, Android gates, active transfers across all engines, eligibility, visible slot and phone time. Treat unknown state as blocked. Allow 08:00 through 21:59 local time only. Measure at least 336 elapsed hours globally across all messages. Use monotonic time within a boot and persisted time across boots, failing closed on uncertain or backwards time. No periodic worker. Do not wake the engine for news.
- Persist a unique event receipt, message key, slot token and last-send reservation together **before** posting. If persistence fails, skip. On crash or uncertain delivery, consume the opportunity and gap. Reconcile the dedicated slot on restart without reposting. Recheck before handing off to Android. Ignore stale or duplicate action tokens. Disabling cancels current news and invalidates its actions. A swipe, system removal, restart or switch change preserves the streak. Only opening a reminder breaks it. Two consecutive **Not now** actions on distinct cards stop all future news.
- Store only local eligibility flags and deduplication keys. Browser use means opening a page, video use means submitting a video page, and Watches use means creating a Watch. Preserve use after history deletion without retaining any page, query or title. Treat unavailable history as unknown and skip uncertain candidates. Recheck just before posting and withdraw an obsolete card on observed use.
- A previous Reddit, star or sponsor tap in Maglev suppresses the corresponding request. Either support action suppresses both. Existing [star state](../../utils/prefs/star.ts) records intent. **Maglev cannot know about joins, stars or sponsorships made elsewhere.** Approve local evidence as the limit or omit those requests where certainty is required. No account checks, tracking or network lookups.

## Review and verification after approval

1. Review the recommendations, all copy, the permanent lock and the local-evidence limit. Keep product work blocked until approved. Specify the durable completion and acknowledgement contract in the engine boundary before changing the bridge.
2. Write failing Kotlin policy and persistence tests against the [model traces](../../specs/news-reminders/README.md). Exercise 4/5/6, 19/20/21 and 49/50/51, concurrent completions, upgrade collisions, 335 h 59 min versus 336 h, reboot, clock changes, revoked permission and crash before and after post. Verify no second send, catch-up, or duplicate action.
3. Wire native decisions, search and the switch. Test all destinations cold and warm, including creating a first Watch from Search. Check missing notes, stale actions after another upgrade and a missing external handler. Leave the user in Maglev with a recoverable error if the link cannot open.
4. On API 24 and 36 use controlled completion and update fixtures. Verify each card at its moment, silence at 07:59 and 22:00, allowance at 08:00 and 21:59, busy suppression and cancellation. Check two refusals across restart, a positive action between them and ordinary switch-off. On API 36 block only news in Android. On both phones prove Downloading, Finished and Needs you still arrive. Record accessibility and device evidence separately from TLC.
