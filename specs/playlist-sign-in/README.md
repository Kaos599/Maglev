# Automatic playlist sign-in

`Start` selects saved sign-in first only for an eligible auto-mode playlist page or queue item with existing consent on the link's site. `Write` models the final authorization check in SignInFiles. A missing local sign-in ends at the same decision as a failed signed read. `Signed` allows a single anonymous attempt for an eligible public link. A withheld account, mixed list or uncertain visibility must retain the sign-in error. Explicit account choices, manual retries, private reads and later pages cannot enter anonymous fallback. Tests check the public-link and response rules in Kotlin.

`authorised` represents explicit per-site playlist approval in addition to a listing. Old listings start without this permission. Removing and re-adding a site resets it. `Revoke` represents either removal or disabling the switch. A queue-specific grant remains governed separately by QueueAccount. The choice is stored only in the existing no-backup sign-in store.

The Add a site sheet starts with the switch off. An explicit choice is stored in the same write as the new listing. Editing an already listed site uses the same switch.
