# Close all in the switcher

The two sections operate on the current tab store. A search only affects the list. The model follows original tab ids, omitting the fresh blank tab that replaces the final tab. A and B represent two different groups. A disappearing group is no longer eligible. Detailed tab order, group metadata and privacy are covered by the tabs and tab-groups contracts.

| Action | Code |
|---|---|
| Changed | A different set of target ids dismisses the confirmation. |
| Review, Cancel | TabSwitcher offers a second step with a count. Cancelling or dismissing the sheet has no effect on tabs. |
| Confirm | The switcher passes its section to the browser. The tab store uses closeAll or closeAllGroups against its latest state. |
| Undo | The browser notice restores the single stamped undo payload. |

ExactScope means only loose tabs survive in Groups and no original tabs survive in Open. NoLoss means nothing changes during review, on cancellation, or after immediate Undo. Filtered.cfg intentionally closes only search matches and violates ExactScope in three states.
