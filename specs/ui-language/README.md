# App language

Settings → General → Language lets a person follow the phone or pick one of the
languages Maglev has. Android 13 and later offers the same choice in its own settings.
The choice is saved separately so a restart cannot turn “Phone's language”
into an explicit English preference. The model uses Spanish as an example of
a draft available only by explicit selection in a PR build. Following the phone
can only choose a reviewed language. A preference restored without the matching
catalog is normalized to following the phone before the first merge.

| Action | Code | Result |
|---|---|---|
| Open or restart on a supported or unsupported phone | `migrateSettings` and `resolveAppLanguage` | Keep a valid preference. Older or unreadable settings follow the phone. Use English when the language is unavailable. |
| Select | `chooseLanguage` in `utils/i18n/switchLanguage.ts` | Save the setting, tell Android, note the agreement, then reload the screens. |
| Start, Resume | `startLanguage` and `syncLanguage` | Android's value wins when it moved since the agreement, else the setting wins. |
| TellAndroid, Agree | `AppLanguage.set` | Android first, the agreement second. |
| Notices | `AppLanguage.tag` and `refreshTexts` | Same language with no screen open. |
| Reload | `reloadAppAsync` | Waits while private browsing is on or a restore holds it (`private` in the model). The last hold to let go reloads. Private tabs wait for the next time Maglev opens. |
| Reset settings | `DEFAULT_SETTINGS` | Return to following the phone. |

The model assumes a successful write. Storage failure keeps the in-memory
preference for this session, like other Appearance settings.

Android says what its value is, never that it was picked. So one pick goes unseen: putting Android's
value back to the last agreed one while the app has a newer choice it has not told Android yet. That
takes a picker visit before the updated app first opens, or right after its process died in the middle
of a tap. Both sides then agree on the app's choice, and the next pick counts again.

`PhoneAlwaysWins` and `AppAlwaysWins` are the two simpler rules that lose a choice.

Run `node scripts/check-models.js specs/ui-language` and `node scripts/test-app-language.js`.
