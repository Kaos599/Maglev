# Confirm settings removal

A saved rule, custom list or cookies file stays in place until the user confirms removal. The model treats the schedule and feed editor as a single window showing one page at a time. Editing the draft or changing a time has no effect on saved items in this model.

| Action | Screen behavior |
|---|---|
| Open | Edit a rule, or ask to remove a specific cookies file or list. |
| Edit | Show the rule confirmation or schedule time picker inside the editor. |
| Return | Cancel a confirmation or finish picking a time and return to the draft. |
| Cancel | Close the window without removing anything, including on interruption. |
| Remove | Confirm the pending target and exit. A storage failure that keeps the item is equivalent to cancellation for this model. |

Run `node scripts/check-models.js specs/settings-confirmation --jobs 2`. See code-paths.txt for screen paths.
