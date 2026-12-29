------------------------ MODULE TorrentErrorRetry ------------------------
CONSTANT Design
VARIABLES phase, member, proof, retryOnly, selected
vars == <<phase, member, proof, retryOnly, selected>>

\* One member around a fatal write. A second member can fail to open after
\* the first one opened. "long" also covers one byte for an empty member.
Init ==
    /\ \/ /\ member \in {"original", "changed", "absent"}
          /\ proof = "original"
          /\ selected = TRUE
       \/ /\ member \in {"long", "short"}
          /\ proof = "none"
          /\ selected \in BOOLEAN
       \/ /\ member \in {"partial", "lost"}
          /\ proof = IF member = "partial" THEN "partial" ELSE "none"
          /\ selected = TRUE
       \/ /\ member = "recorded"
          /\ proof = "recorded"
          /\ selected = TRUE
    /\ phase = IF member = "recorded" THEN "shortWrite" ELSE "error"
    /\ retryOnly = (member \in {"partial", "lost"})

\* A successful short syscall recorded the new version. The next syscall
\* returns ENOSPC without changing it. A failed operation that changed
\* bytes without a confirmed count instead starts in "partial" above.
FailAfterShort ==
    /\ phase = "shortWrite"
    /\ phase' = "error"
    /\ retryOnly' = (Design = "discardShortWrite")
    /\ UNCHANGED <<member, proof, selected>>

\* Exclusive creation and an unrelated zero-byte file have equal length.
Matches ==
    \/ proof = member
    \/ (Design = "ignoreShortVersion" /\ proof = "recorded" /\ member = "otherPartial")
    \/ (Design = "emptyByLength" /\ proof = "created" /\ member = "replacement")

CanOpen ==
    \/ ~selected
    \/ member = "absent"
    \/ /\ (member # "long" \/ Design = "truncate")
       /\ \/ Matches
          \/ (proof = "none" /\ (~retryOnly \/ Design = "forgetLost"))
          \/ (proof = "partial" /\ Design = "ignorePartialVersion")

Retry(laterFails) ==
    /\ phase = "error"
    /\ CanOpen
    /\ phase' = IF laterFails THEN "error" ELSE "resumed"
    /\ member' = IF selected /\ member = "absent" THEN "created" ELSE member
    /\ proof' = IF selected /\ member = "absent" THEN "created"
                ELSE IF laterFails /\ selected /\ Design = "adoptOnFailure"
                     THEN member ELSE proof
    /\ retryOnly' = (retryOnly /\ ~(selected /\ member = "absent"))
    /\ UNCHANGED selected

SwapEmpty ==
    /\ phase = "error" /\ member = "created"
    /\ member' = "replacement"
    /\ UNCHANGED <<phase, proof, retryOnly, selected>>

SwapPartial ==
    /\ phase = "error" /\ member \in {"partial", "recorded"}
    /\ member' = "otherPartial"
    /\ UNCHANGED <<phase, proof, retryOnly, selected>>

Delete ==
    /\ phase = "error" /\ selected /\ Matches
    /\ (~retryOnly \/ Design = "deletePartial")
    /\ phase' = "deleted"
    /\ UNCHANGED <<member, proof, retryOnly, selected>>

Next == FailAfterShort \/ Retry(FALSE) \/ Retry(TRUE) \/ SwapEmpty \/ SwapPartial \/ Delete
Spec == Init /\ [][Next]_vars

\* Successful initialization sizes selected files to their declared length.
NoTruncation == phase = "resumed" /\ selected => member # "long"
ChangedRefused == member \in {"changed", "replacement"} => phase = "error"
PartialRefused == member = "otherPartial" => phase = "error"
LostRefused == member = "lost" => phase = "error"
NoAdoption == phase = "error" /\ member \in {"short", "long"} => proof = "none"
ProvenOnly == phase = "deleted" => member \in {"original", "created", "recorded"}
KeepsAuthority == phase = "error" /\ member \in {"original", "created", "recorded"} => ENABLED Delete
RetryAvailable ==
    phase = "error" /\ (~selected \/ member \in {"original", "created", "absent", "short", "partial", "recorded"})
    => ENABLED Retry(FALSE)
=========================================================================
