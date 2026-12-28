---
title: "Backup and restore settings"
description: "Export your Maglev settings, bookmarks, saved folders, feeds, and source lists to one backup file, and choose what to restore on a new Android phone."
sidebar:
  order: 26
---

<div class="maglev-tldr">
  <strong>Quick answer:</strong> Open <strong>Settings → Backup and restore</strong>, choose what to save and tap <strong>Export backup</strong>. Copy downloaded files separately.
</div>

**Keep the backup private.** Maglev saves an unencrypted file. Anyone with a copy can read the names, links and folder paths it contains.

## Make a backup

1. Open **Settings → Backup and restore**.
2. Under **What to back up**, choose the parts you want. To save just your bookmarks, tap **Select none**, then turn on **Bookmarks and folders**.
3. Check **Stats** and **Browsing history** before you export.
4. Tap **Export backup** and choose where to save the file.

**Select standard** includes everything except Stats and Browsing history. It appears when nothing is selected.

- **Browsing history** starts off. Turn it on for each export if you want to save sites, page paths, visit times and visit counts from normal browsing. Maglev leaves out page titles and skips some addresses that may contain private information.
- **Stats** starts off. Maglev remembers your choice for future exports. Daily and monthly totals include private activity. Stats can also include names and sites for public transfers you back up. To save just the totals, tap **Select none** and turn on **Stats**.

If an export fails and Maglev reports a partial file, check the folder you chose. The file may still contain readable information. Delete it if you do not need it.

## Restore a backup

1. Tap **Restore from backup** and pick the file.
2. Under **What to restore**, review the parts in the file. **Stats** and **Browsing history** both start off, even if you included them when exporting.
3. Turn on the parts you want and turn off any you want to skip. **Settings**, **Browser preferences** and **Bookmarks and folders** have separate switches.
4. Tap **Restore**. If you selected **Settings**, tap **Replace and restore** to confirm.

Maglev adds bookmarks and folders to yours. Restoring browsing history adds missing pages and keeps your existing visits. Restoring a schedule replaces the one on this phone. New feed rules start off. You can turn them on in **Feeds**.

Maglev adds torrents and downloads paused. Check the restore summary and download folders before tapping **Start all**. If a saved folder is missing, Maglev may use the default folder on this phone. Some video links need to be read again, and expired links may need replacing.

## What stays on your phone

Maglev leaves out passwords from the password manager, private browsing history, site exceptions, chat history and the crash log. It only backs up torrents it can identify as public.

Maglev removes cookies, keys and tokens it recognizes. Links can still contain private information. You may need to sign in again or enter your API keys on the new phone.

## Move to a new phone

1. Export a backup on your old phone.
2. Copy the backup and any downloaded files you want to keep to the new phone.
3. Install Maglev and finish setup.
4. Restore the parts you want and check your download folder.
5. Restart Maglev if some changes do not appear right away.
