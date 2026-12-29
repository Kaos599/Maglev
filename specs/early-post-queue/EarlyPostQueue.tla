---- MODULE EarlyPostQueue ----
CONSTANT UseParent
VARIABLES kind, media, phase, mark, active, authority
vars == <<kind, media, phase, mark, active, authority>>
Init == /\ kind \in {"post", "restored", "batch"}
        /\ media \in {"photo", "video"}
        /\ phase = "pending"
        /\ mark = FALSE /\ active = FALSE
        /\ authority = (kind = "restored" \/ (kind = "post" /\ ~UseParent))
Add == /\ phase = "pending"
       /\ phase' = "paused"
       /\ mark' = (kind = "batch" \/ (kind = "post" /\ UseParent))
       /\ UNCHANGED <<kind, media, active, authority>>
Restart == /\ phase = "paused"
           /\ phase' = "reopened"
           /\ UNCHANGED <<kind, media, mark, active, authority>>
ResumeAll == /\ kind \in {"post", "batch"}
             /\ phase \in {"paused", "reopened"}
             /\ phase' = "bulk"
             /\ active' = ~mark
             /\ UNCHANGED <<kind, media, mark, authority>>
RestoreStart == /\ authority
                /\ phase \in {"paused", "reopened"}
                /\ phase' = "restore-start"
                /\ active' = TRUE
                /\ UNCHANGED <<kind, media, mark, authority>>
Next == Add \/ Restart \/ ResumeAll \/ RestoreStart
Spec == Init /\ [][Next]_vars
PostSkipsResumeAll == (kind = "post" /\ phase = "bulk") => ~active
PostKeepsMark == (kind = "post" /\ phase \in {"paused", "reopened", "bulk"}) => mark
OnlyRestoreHasAuthority == authority => kind = "restored"
RestoreKeepsAuthority == (kind = "restored") => authority
BatchKeepsMark == (kind = "batch" /\ phase /= "pending") => mark /\ ~active
====
