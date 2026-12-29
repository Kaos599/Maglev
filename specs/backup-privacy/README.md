# Backup privacy

The model covers one chosen statistics section, a browser preference, a temporary site exception and a URL with both an ordinary query and a credential. The statistics row belongs to a public transfer only when the selected transfer, its kind, identity, addition time and finish time match and the privacy checks pass. A public re-add of the same hash does not establish that the old record was public.

- Write filters browser settings, scrubs URL credentials and matches records to public transfers. Totals remain available with a warning on the Stats row.
- Read represents both parsing and applying statistics. Older files without evidence linking a record to a public transfer keep their totals only. A restricted identity cannot supply evidence.
- RejectLive, RejectSecret, RejectHash, RejectTrust and RejectSilent exercise a copied private host, a retained credential, a stale record, a legacy or restricted record, and undisclosed totals.

The optional publicStats field on a selected transfer binds the stats record to its kind, id and finish time. The transfer supplies the addition time. No field is emitted when Stats is off. The old statsRedacted flag alone gives no authority to restore a record.

The private browser edits the saved ad, pop-up and redirect lists. Their separate undo record may be missing, so those lists stay on the device. Cross-site cookie choices from private tabs live separately in memory, so the public cookie list can still travel.

The model abstracts the identity check and URL classifier. The JavaScript fixtures exercise their actual inputs, including mixed public and private records. The file is editable. Matching evidence describes the exporting app's decisions and cannot authenticate a file.

IdentityWrite checks a torrent rediscovered without one or both identities. Its first failed save must preserve previously saved identities and expose no new ones. The negative control publishes a backup identity before storage accepts it.

RestoreClaim checks that a fresh backup torrent cannot claim a row without its backup identity and that pending details cannot expose an identity before the save. The two negative controls admit the missing-identity row and expose the in-flight token respectively.
