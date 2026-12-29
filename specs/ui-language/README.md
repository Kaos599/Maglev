# App language

Settings → General → Language lets a person follow the phone or pin English. Both
choices currently display English because it is the only bundled language.
The choice is saved separately so a restart cannot turn “Phone's language”
into an explicit English preference.

| Action | Code | Result |
|---|---|---|
| Open or restart on a supported or unsupported phone | `migrateSettings` and `resolveAppLanguage` | Keep a valid preference. Older or unreadable settings follow the phone. Use English when the language is unavailable. |
| Select a preference or restore a valid choice | `LanguageSettings` and `MaglevSettingsStore.updateSettings` | Save the preference, even if the displayed language stays the same. |
| Reset settings | `DEFAULT_SETTINGS` | Return to following the phone. |

The model assumes a successful write. Storage failure keeps the in-memory
preference for this session, like other Appearance settings. Extend this
model before shipping a second language, including how to switch when a
different catalog would be used.

Run `node scripts/check-models.js specs/ui-language` and `node scripts/test-app-language.js`.
