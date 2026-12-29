# Tabs and Groups

Open shows loose tabs and one card per group. Groups lists only groups. This model covers open entries. The [library model](../tab-library/) covers reopening closed groups. A search matches names, page titles and hosts in either view. Opening a group never creates a tab. Going back returns to the same search, or to the browser when the strip opened the group.

| Rule | What it protects |
|---|---|
| WorkingTabs | A matching loose tab appears once alongside the matching groups. |
| GroupLibrary | A loose tab never appears among the groups. |
| OnlyExistingGroups | Emptying or deleting the current group returns to the previous screen. |
| NoRetainedQuery | Dismissing the switcher discards its search. |

| Action | Code |
|---|---|
| Open, Search | The section control and search field in TabSwitcher.tsx filter switcherEntries without changing the store. |
| Inspect | GroupStrip opens the switcher with initialGroup. Either overview sets page to an existing group id. |
| BackOrEmpty | The back handler or the pageGroup check returns to the opening view. |
| Dismiss | BrowserScreen unmounts the switcher on departure, selection or opening a new tab. |

Run `node scripts/check-models.js specs/tab-overview`. Mixed.cfg models reusing the Tabs results for the Groups view. Open Tabs, then Groups, and a loose tab appears.

The model abstracts a search to the set of matching entries. The tab-groups model covers changes to membership, saved rows, private mode and Undo. Rendering tests check search text, rows and gestures.
