# Translate Maglev

Open [Maglev on Weblate](https://hosted.weblate.org/projects/maglev/) and choose your language in both components.

| Component | What you’ll see |
| --- | --- |
| [App UI](https://hosted.weblate.org/projects/maglev/app-ui/) | Screens, settings, search terms and accessibility labels |
| [Android](https://hosted.weblate.org/projects/maglev/android/) | Notifications, the share card and other native messages |

For the website, use the [website translation guide](site/build/i18n/TRANSLATING.md).

## Review a message

1. Read the English and check the surrounding controls. For example, **Remove** can mean deleting a file or just removing a transfer from the list. Flag ambiguous English with a comment.
2. Keep placeholders such as `{{name}}` and `%1$d` intact. Reorder them if needed. Fill in every plural form for your language and preserve separators between search terms.
3. Submit a translation or suggestion. A native reviewer checks the wording, corrects it if needed and approves it. Use **Needs editing** with a comment for anything that needs another look.
4. Check the result in the next test APK containing your changes. In **Settings → General → Language**, select the language explicitly. Try long labels, large text, notifications and accessibility announcements. Include a screenshot and the message ID when reporting an issue. Hide private details first.

Every language is an AI translation marked Experimental until native speakers approve all of it. Test and release APKs show the same text. Messages about deleting, permissions, privacy, payments, accounts, updates and backups stay in English until they are approved, so review those first and read their drafts in Weblate. Saving a translation in Weblate does not update installed apps. The maintainer [brings in the changes and rebuilds the release files](handbook/translation-review.md) before publishing an update.

To change the English source, see [Adding text people see](CONTRIBUTING.md#adding-text-people-see).
