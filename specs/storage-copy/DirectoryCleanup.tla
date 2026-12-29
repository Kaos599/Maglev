----------------------- MODULE DirectoryCleanup -----------------------
CONSTANT Design
VARIABLES origin, receipt, same, more, phase
vars == <<origin, receipt, same, more, phase>>

\* One candidate on the parent walk. "above" and "root" are outside
\* the walk even if a caller has a matching creation record for them.
Init ==
    /\ origin \in {"above", "root", "created", "user", "unknown"}
    /\ receipt = (origin \in {"above", "root", "created"})
    /\ same = TRUE
    /\ more \in BOOLEAN
    /\ phase = "ready"

\* A missing file can also leave an empty folder without a successful unlink.
Unlink(ok) ==
    /\ phase = "ready"
    /\ phase' = IF ok THEN "unlinked" ELSE "missed"
    /\ UNCHANGED <<origin, receipt, same, more>>

Restart ==
    /\ phase = "ready" /\ receipt
    /\ receipt' = FALSE
    /\ UNCHANGED <<origin, same, more, phase>>

Replace ==
    /\ phase \in {"ready", "unlinked"} /\ same
    /\ same' = FALSE
    /\ UNCHANGED <<origin, receipt, more, phase>>

\* Another selected member keeps the directory nonempty until its turn.
NextMember ==
    /\ phase = "unlinked" /\ more
    /\ phase' = "ready" /\ more' = FALSE
    /\ receipt' = (receipt /\ Design # "forget")
    /\ UNCHANGED <<origin, same>>

Remove ==
    /\ (phase = "unlinked" \/ (phase = "missed" /\ Design = "missed"))
    /\ (origin \notin {"root", "above"} \/ Design = "climb")
    /\ (receipt \/ Design = "guess")
    /\ (same \/ Design = "stale")
    /\ (~more \/ Design = "recursive")
    /\ phase' = IF phase = "missed" THEN "removedWithoutUnlink" ELSE "removed"
    /\ UNCHANGED <<origin, receipt, same, more>>

Next == Unlink(TRUE) \/ Unlink(FALSE) \/ Restart \/ Replace \/ NextMember \/ Remove
Spec == Init /\ [][Next]_vars
Removed == phase \in {"removed", "removedWithoutUnlink"}
AfterUnlink == phase # "removedWithoutUnlink"
BelowRoot == Removed => origin \notin {"root", "above"}
KnownCreation == Removed => origin = "created" /\ receipt
SameDirectory == Removed => same
EmptyOnly == Removed => ~more
RetryAfterSibling ==
    phase = "unlinked" /\ more /\ origin = "created" /\ receipt /\ same
    => ENABLED (NextMember /\ receipt')
CleanupAvailable ==
    phase = "unlinked" /\ ~more /\ origin = "created" /\ receipt /\ same
    => ENABLED Remove
=======================================================================
