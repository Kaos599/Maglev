# Browser menu

The menu groups secondary actions. Back returns from a group to the main menu; closing and opening it starts at the main menu.

| Rule | Meaning |
|---|---|
| TypeOK | Only the menu and its three groups can be shown. |
| BackReturns | Back from a group returns to the main menu. |
| OpenAtRoot | Opening a closed menu starts at the main menu. |

`Open`, `Group`, `Back` and `Close` correspond to the menu button, group rows, sheet back handler and close actions in `app/browser.tsx`. The model leaves out the actions inside each group, which either keep the group open or close the menu.
