# The password store

Maglev's own saved passwords for its browser: what is in the file, what a save, an edit, an import, an undo and a clear do to it, and when a password may be opened. The code is `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/`. What JavaScript may ask is in [engine-boundary.md](../../handbook/engine-boundary.md#saved-passwords-browserpasswords). Seeing a sign-in and filling one in are in [password-capture](../password-capture/).

`PasswordStore.tla` follows the rows through every order of writes. `PasswordKeys.tla` follows the key, the screen lock and the unlock.

```bash
node scripts/check-models.js specs/password-store
```

## Rules

| Rule | In plain words |
|---|---|
| `ClearedStays` | A password that was cleared or deleted never comes back by itself, also when a save finishes late. |
| `GoodKept` | The password the site really takes stays in the row, as the current or a previous one, until the person removes it. A wrong guess can't lose it. |
| `ImportWhole` | An import adds everything chosen or nothing, also when Android closes Maglev halfway. |
| `LaterKept` | Undoing an import leaves a row alone that changed after it. |
| `UndoSoon` | An import can be undone for one day. After that nobody has the file any more and the passwords are in use. |
| `DeletedGone` | Deleting an entry also takes what the undo of an import kept of it. |
| `AreasApart` | An account is the site, the name and the area of a small sign-in box together. A sign-in to one area never changes the password of another. |
| `ShowAsks` | Showing, copying, changing, deleting, exporting and filling in on another address than the saved one ask every time. Nobody but the owner gets through. |
| `FillAsks` | Nothing is filled before Maglev itself asked. Unlocking the phone doesn't count. |
| `SavedOpens` | A password that was just saved can be opened again, also after an older key was lost. |
| `KeyAlive` | A row that isn't marked as lost has a working key and a screen lock. |

## Actions and code

| Action | Code |
|---|---|
| `Send` | `PasswordVault.expect`: a ticket for a save that waits for the site. In memory. |
| `Arrive`, `Refuse` | `PasswordVault.put(ticket)`, `PasswordVault.drop(ticket)` |
| `Edit` | `PasswordVault.put` (Update in the bar), `PasswordVault.edit` |
| `RestorePrevious` | `PasswordVault.restorePrevious` |
| `SurelyWorked` | `PasswordVault.worked(sure = true)`: the site let a sign-in box through |
| `SeemsToHaveWorked` | `PasswordVault.worked(sure = false)`: only a mark on the row. No password is dropped. |
| `SiteChanges` | Nothing: the site does this. |
| `Delete`, `Clear` | `PasswordVault.delete`, `PasswordVault.clear` |
| `Import`, `UndoImport` | `PasswordVault.importApply`, `PasswordVault.importUndo` |
| `DayPasses` | `PasswordVault.undoNow`: a day later there is nothing to undo, and the next write drops what was kept. |
| `Close` | Nothing: Android does this. |
| `Save` (keys) | `PasswordVault.sealingKey` |
| `RemoveLock` | Nothing: Android erases the key. `PasswordCrypto.keyState` notices. |
| `AskToFill`, `Fill`, `FiveMinutes`, `CloseMaglev` | `UnlockSession`, `PasswordDesk.unlockToFill` (inside `fill` and `openForSignIn`), `PasswordDesk.closed` |
| `FillElsewhere` | `PasswordDesk.fill` for another address: `unlockEach`, never the five minutes |
| `Show` | `PasswordDesk.unlockEach` |

Each row is one lock (`PasswordVault`) and one write of the whole file: a temporary file, a sync, a rename.

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PasswordStore.cfg` | A clear or a delete also ends the saves that wait. One write for an import. The previous passwords stay until the site surely took the new one. | All rules hold. |
| `LateComesBack.cfg` | A waiting save doesn't notice the clear. | `ClearedStays` breaks: sign in, clear, and the site's answer writes the password again. |
| `RowByRow.cfg` | The import writes one row at a time. | `ImportWhole` breaks when Android closes Maglev after the first. |
| `Overwrites.cfg` | A new password replaces the old one. | `GoodKept` breaks on the first wrong Update. |
| `GuessDrops.cfg` | The previous passwords go once the new one seems to have worked. | `GoodKept` breaks: on a page that is a guess. |
| `UndoBlind.cfg` | Undo puts back every row the import touched. | `LaterKept` breaks: a later edit is lost. |
| `UndoForever.cfg` | An import can be undone until the next one. | `UndoSoon` breaks: weeks later one tap takes every imported password, and the file is long deleted. |
| `DeleteKeepsCopy.cfg` | Delete takes the row and leaves the undo as it is. | `DeletedGone` breaks: the old password of the deleted entry stays in the file. |
| `AreasMixed.cfg` | A row is found by site and name alone. | `AreasApart` breaks: a router's "admin" area gets the password of its "media" area. |
| `PasswordKeys.cfg` | Maglev asks by itself. Five minutes are for filling only. A lost key is replaced at the next save. | All rules hold. |
| `TrustsTheKey.cfg` | "The key works" counts as proof. | `FillAsks` breaks: Android accepts a phone that was unlocked a moment ago. |
| `FiveMinutesShows.cfg` | The five minutes also open the entry page. | `ShowAsks` breaks: hand the phone over and the password can be read. |
| `FiveMinutesElsewhere.cfg` | The five minutes also fill in on another address, after the question. | `ShowAsks` breaks: whoever has the phone fills any saved password in on a page of their own and reads it there. |
| `KeepsDeadKey.cfg` | Saving goes on with the public half of a lost key. | `SavedOpens` breaks: the new password can never be read. |

## How it is kept

- **The file.** `no_backup/passwords/store`: one JSON document with every address, name, sealed password and the never list, encrypted as a whole with AES-GCM. Android never puts this folder in a backup ([Auto Backup](https://developer.android.com/identity/data/autobackup), [getNoBackupFilesDir](https://developer.android.com/reference/android/content/Context#getNoBackupFilesDir())).
- **The list key** is a Keystore AES key with no unlock. It opens the document, so the list shows at once.
- **The password key** is a Keystore RSA key that needs the unlock. Its public half seals a fresh AES key for each save, or one for a whole import. So saving asks nothing, and exporting many imported passwords needs one slow Keystore step and not one for each.
- **Same or changed.** A keyed fingerprint (HMAC-SHA256) of each password sits in the encrypted document, so Maglev can tell "changed" without opening anything. Its key opens with the list key, which needs no unlock. So someone who can already run code as Maglev, on a rooted phone, could try weak passwords against it without the unlock. That is the price of telling "changed" without a prompt.
- **Previous passwords.** At most five, newest first. The page can't say for sure that a sign-in worked, so a page never drops one. A sign-in box can, and does.

## What Android says

| Fact | Source |
|---|---|
| A key that needs the user can only be made with a secure screen lock, and is lost for good when the lock is turned off. Only the private half is held back; the public half works at any time. | [setUserAuthenticationRequired](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setUserAuthenticationRequired(boolean)) |
| With a time window, unlocking the phone also opens the key. That is why Maglev asks by itself. | [setUserAuthenticationValidityDurationSeconds](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setUserAuthenticationValidityDurationSeconds(int)) |
| A new fingerprint erases only keys without a time window. Ours has one. | [setInvalidatedByBiometricEnrollment](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setInvalidatedByBiometricEnrollment(boolean)) |
| Android 7 to 10: a window key accepts the screen lock and the fingerprint. | `addUserAuthArgs` in [KeymasterUtils, Android 7](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-7.0.0_r1/keystore/java/android/security/keystore/KeymasterUtils.java) and [Android 10](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-10.0.0_r1/keystore/java/android/security/keystore/KeymasterUtils.java) |
| Android 11 and later: the kinds are named with `setUserAuthenticationParameters`, and one prompt can take a strong biometric or the screen lock. | [setUserAuthenticationParameters](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setUserAuthenticationParameters(int,%20int)), [setAllowedAuthenticators](https://developer.android.com/reference/android/hardware/biometrics/BiometricPrompt.Builder#setAllowedAuthenticators(int)) |
| Android 7 to 10: the phone's own "confirm it's you" screen, which takes a fingerprint too. | [createConfirmDeviceCredentialIntent](https://developer.android.com/reference/android/app/KeyguardManager#createConfirmDeviceCredentialIntent(java.lang.CharSequence,%20java.lang.CharSequence)), [Settings, Android 7](https://android.googlesource.com/platform/packages/apps/Settings/+/refs/tags/android-7.0.0_r1/src/com/android/settings/ConfirmDeviceCredentialBaseFragment.java) |
| The prompt needs the `USE_BIOMETRIC` permission. It is granted at install and asks nothing. | [BiometricPrompt.authenticate](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/core/java/android/hardware/biometrics/BiometricPrompt.java), [USE_BIOMETRIC](https://developer.android.com/reference/android/Manifest.permission#USE_BIOMETRIC) |
| RSA with OAEP: the second digest has to be SHA-1 in the Keystore of older phones, whatever the first one is. | [AndroidKeyStoreRSACipherSpi, Android 7](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-7.0.0_r1/keystore/java/android/security/keystore/AndroidKeyStoreRSACipherSpi.java) |
| "Not unlocked" and "lost for good" are two exceptions, and a missing key counts as lost on Android 12 and later. | [KeyStoreCryptoOperationUtils](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/keystore/java/android/security/keystore2/KeyStoreCryptoOperationUtils.java) |
| Android 8 to 11 keep a key that the turned-off lock has lost, and with a new lock `getKey` fails on it: "Key blob corrupted" on 8 and 9, an `UnrecoverableKeyException` with no cause, "User changed or deleted their auth credentials", on 10 and 11. | [KeyStore::resetUser, Android 10](https://android.googlesource.com/platform/system/security/+/refs/heads/android10-release/keystore/KeyStore.cpp), [getKeyStoreException, Android 8.1](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/oreo-mr1-release/keystore/java/android/security/KeyStore.java), [engineGetKey, Android 10](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android10-release/keystore/java/android/security/keystore/AndroidKeyStoreSpi.java) |
| Which password app is set: its name from Android 9, only "on" on Android 8. | [getAutofillServiceComponentName](https://developer.android.com/reference/android/view/autofill/AutofillManager#getAutofillServiceComponentName()), [isEnabled](https://developer.android.com/reference/android/view/autofill/AutofillManager#isEnabled()) |
| A copied password gets the "sensitive" mark. | [EXTRA_IS_SENSITIVE](https://developer.android.com/reference/android/content/ClipDescription#EXTRA_IS_SENSITIVE) |

## What the models leave out

- **More than one save waiting at a time.** Each has its own ticket, and a clear ends them all.
- **The question before an undo.** The screen asks with the counts and says that the passwords can't be got back. The model starts after the yes.
- **The clock.** The day is counted by the phone's clock. Set back by a few hours, the undo lasts that much longer; set by more than a day either way, it is over.
- **The cap of five previous passwords.** A sixth change drops the oldest. A site that rejects five new passwords in a row, each of which looked accepted, could lose the first.
- **A damaged file.** It is never overwritten or deleted by itself. The person can try again or delete everything.
- **The keyboard, an accessibility app, a rooted phone.** They see what the person sees.

## Check on Android

No unit test reaches the Keystore or the prompt. On Android 7, 10, 11, 14 and the newest version:

1. With no screen lock, save a password. Expect the reason and no entry. Set a lock and save. The entry is there.
2. Open the entry, tap Show, cancel the prompt. Nothing shows. Tap Show and unlock. Tap Copy: it asks again.
3. Lock and unlock the phone, open Maglev at once and tap Show. It must still ask.
4. Fill a sign-in and unlock. Fill another within five minutes: no prompt. Close Maglev from the recent apps and fill: a prompt.
5. Add a fingerprint in Android's settings. The saved passwords still open.
6. Turn the screen lock off and on. Every entry is there and marked as lost. Type one again: it opens after a restart.
7. Import a file and close Maglev during it, several times. The list has all of it or none.
8. Import with "Use the file's", change one of the entries, then undo. A question names how many go and how many go back, the prompt says "undo the last import", and the changed one stays.
9. Import again, set the phone's clock two days ahead and open the Passwords page. "Undo the last import" is gone.
