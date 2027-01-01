# App language

Settings → General → Language lets a person follow the phone or pick one of the
languages Maglev has. Android 13 and later offers the same choice in its own settings.
The choice is saved separately so a restart cannot turn “Phone's language”
into an explicit English preference. The model uses Spanish as an example of
an Experimental language: every build offers it, and only an explicit pick, in Maglev or in Android's
settings, shows it. Following the phone can only choose an approved language. An update can withdraw
Spanish (`Withdraw`). A saved pick of it, in any of the three places, then counts as following the phone.

| Action | Code | Result |
|---|---|---|
| Open or restart on a supported or unsupported phone | `migrateSettings` and `resolveAppLanguage` | Keep a valid preference. Older or unreadable settings follow the phone. Use English when the language is unavailable. |
| Select | `chooseLanguage` in `utils/i18n/switchLanguage.ts` | Save the setting, tell Android, note the agreement, then reload the screens. |
| Start, Resume | `startLanguage` and `syncLanguage` | Android's value wins when it moved since the agreement, else the setting wins. |
| TellAndroid, Agree | `AppLanguage.set` | Android first, the agreement second. |
| Notices | `AppLanguage.tag` and `refreshTexts` | Same language with no screen open. |
| Reload | `reloadAppAsync` | Waits while private browsing is on or a restore holds it (`private` in the model). The last hold to let go reloads. One reload runs at a time: a second pick meanwhile is saved, and the new screens read it. Private tabs wait for the next time Maglev opens. A removal in its Undo window is finished first, and the link that started Maglev is dropped so it doesn't open again. |
| Upgrade | `AppLanguage.agreed` and `AppLanguage.choice` | A phone updated from Android 12 to 13. The older choice has its own key, so Android's empty value is no newer pick. The app's setting wins, and notices use the older choice until the first agreement. |
| Withdraw | `mergeLanguage`, `AppLanguage.resolve` | The pick is dropped at the next start, and Android hears about it. Notices use English, or an approved phone language, before that start too. |
| Reset settings | `DEFAULT_SETTINGS` | Return to following the phone. |

The model assumes a successful write. Storage failure keeps the in-memory
preference for this session, like other Appearance settings.

Android says what its value is, never that it was picked. So one pick goes unseen: putting Android's
value back to the last agreed one while the app has a newer choice it has not told Android yet. That
takes a picker visit before the updated app first opens, or right after its process died in the middle
of a tap. Both sides then agree on the app's choice, and the next pick counts again.

`PhoneAlwaysWins` and `AppAlwaysWins` are the two simpler rules that lose a choice. `KeepsWithdrawn` keeps a pick
the app has no text for. `CarriesOldAgreement` reads the choice from before Android 13 as an agreement with
Android, and so loses it after the update.

Run `node scripts/check-models.js specs/ui-language` and `node scripts/test-app-language.js`.
