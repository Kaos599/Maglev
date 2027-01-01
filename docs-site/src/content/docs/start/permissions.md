---
title: "Permissions and first launch"
description: "See what Maglev's first-launch permission screens ask for on Android, what happens if you allow or skip each one, and where to change them later."
sidebar:
  order: 2
---

When you open Maglev for the first time, a few short screens set up notifications, access to all files, the download folder, background running, mobile data and optional reminders. Starting with Maglev 1.9, the GitHub APK requires **All files access** on Android 11 and newer when your phone provides the switch. This gives Maglev permission to read and change files across shared storage, including files outside your download folder.

## The steps, in order

1. **Welcome.** **Get started** moves to the next step. **Skip setup** finishes setup at once and keeps the default settings. You still need to grant all files access where required.

2. **Notifications** (Android 13 and newer only). Maglev asks to notify you when a download finishes and to show its progress. **Allow** opens Android's notification prompt. **Not now** moves on without it. On Android 12 and older this step is not shown, because those versions have no notification permission to ask for.

3. **Allow access to all files** (Android 11 and newer only). This lets Maglev save directly to more folders without keeping a second copy on your phone. **Open settings** opens Android's page with the switch. Turn it on and go back to Maglev, and setup goes on by itself. This step has no skip. It is not shown when the access is already on, or on a phone where Android has no page for it.

4. **Download folder.** The screen shows where finished files go, `Download/Maglev` by default. **Use this folder** keeps it. **Choose another…** opens Android's folder picker. **Skip** keeps the current folder. On Android 10 and older, **Use this folder** also asks for storage access, because saving into a public folder needs it. If you refuse, the step shows a warning and stays open. If the folder you pick cannot be written to directly, Maglev copies each file into it when the file finishes, and the screen says so.

5. **Keep running.** Android may stop downloads to save battery. **Allow** opens Android's battery settings with a request to exempt Maglev, so downloads can keep going in the background. **Skip** leaves the setting as it is.

6. **Mobile data.** Choose **Wi-Fi only** or **Wi-Fi and mobile data**, then tap **Continue**. **Wi-Fi and mobile data** is selected at first. **Wi-Fi only** makes downloads wait until you are on Wi-Fi. **Continue** opens the reminders screen.

7. **Want occasional reminders?** The **Occasional reminders** switch starts on unless you’ve already turned it off. Choose whether to keep it on, then tap **Continue**. If Maglev can’t save your choice, tap **Retry** or **Continue without saving**. Reminders offer tips, updates and ways to support Maglev at most once every 14 days. Download alerts stay the same. If you choose **Not now** on two reminders in a row, reminders stop for good on this installation.

## What the screens look like

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="First launch: Download almost any link, with Get started and Skip setup." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="The notifications step: Know when it is done, with Allow and Not now." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="The download folder step: Download/Maglev, with Use this folder, Choose another… and Skip." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="The keep-running step: Keep running, with Allow and Skip." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="The mobile data step: Wi-Fi only or Wi-Fi and mobile data, with Continue." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## If you tap Not now or Skip

- Notifications: Maglev cannot show download progress or finished notices, and Android does not show its download service notification. Downloads still run while the app is open, but Android is more likely to stop them in the background.
- Download folder: Maglev keeps the folder already shown on the screen.
- Keep running: nothing changes, and Android may stop downloads while the phone is idle.
- **Skip setup** on Welcome: all defaults apply, including downloads over mobile data.

## If access to all files is off

This also applies when you update from an older version of Maglev, and when you turn the access off later.

- Maglev opens on **Allow access to all files** and goes on by itself once the access is on.
- Android may close Maglev when you turn the access off. Files you already saved stay where they are.
- Downloads that need the access wait and say **Maglev needs access to all files**. They go on from where they stopped once it is back.
- A link you share to Maglev meanwhile waits too. It opens once the access is on.
- You can still open an update of Maglev from its notification.

## Change a choice later

- Notifications: Android Settings → Apps → Maglev → Notifications.
- Access to all files on Android 11 and newer: Android Settings → Apps → Special app access → All files access → Maglev. The exact path depends on your phone.
- Battery: Android Settings → Apps → Maglev → Battery, then allow unrestricted background use. The exact label depends on your Android version.
- Download folder: in Maglev, Settings → Storage.
- Mobile data: in Maglev, Settings → Network → Wi-Fi only.
- Reminders: in Maglev, Settings → Notifications → Reminders. After two consecutive dismissals with **Not now**, the switch stays off.
- Storage access on Android 10 and older: Android Settings → Apps → Maglev → Permissions → Storage.
