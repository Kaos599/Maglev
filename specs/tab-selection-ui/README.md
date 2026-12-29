# Selecting tabs

The Open menu scopes selection to the entire working set regardless of search. A group menu on its detail page scopes it to the members. Sign-in tabs are excluded. When a scope contains normal and private tabs, the first choice sets the kind. Select all with no previous choice defaults to the active eligible kind. The model uses an ordinary active tab and the rendering contract also exercises the private case.

| Step | Screen behavior |
|---|---|
| Toggle, PickAll | A checkbox or Select all toggles eligible tabs. Mixed.cfg deliberately combines two kinds. OneKind fails on the first step. |
| Review | Group opens a compatible destination picker. It can also lead to a new group. |
| Changed | A missing or ineligible selection exits the pending action. Eligible and Ready exclude stale and empty selections. |
| Act | Close, Ungroup, or a destination forwards ids once to the store action. |
| Cancel | Back from selection returns to the originating view without changing tabs. |

The storage and Undo contracts belong to the tab store. This model checks the selection the UI may hand it.
