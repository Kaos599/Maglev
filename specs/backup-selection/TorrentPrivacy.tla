-------------------------- MODULE TorrentPrivacy --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES initial, detail, phase, exported, allFiles
vars == <<initial, detail, phase, exported, allFiles>>
States == {"public", "private", "pending", "removed", "unknown"}
Init == /\ initial \in States /\ detail = "unknown" /\ phase = "listed"
        /\ exported = FALSE /\ allFiles = FALSE
Read(d) == /\ phase = "listed" /\ d \in States
           /\ detail' = d /\ phase' = "read"
           /\ UNCHANGED <<initial, exported, allFiles>>
Export == /\ phase = "read" /\ phase' = "done"
          /\ exported' = IF Broken = "privacy" THEN initial = "public" ELSE initial = "public" /\ detail = "public"
          /\ allFiles' = (Broken = "empty")
          /\ UNCHANGED <<initial, detail>>
Next == (\E d \in States : Read(d)) \/ Export \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Finishes == <>(phase = "done")
OnlyKnownPublic == exported => initial = "public" /\ detail = "public"
EmptyNeverMeansAll == ~allFiles
=============================================================================
