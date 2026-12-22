---------------------------- MODULE Ownership ----------------------------
\* Two callers already passed the optimistic duplicate read in engine/add.rs.
\* A planner in engine/gate.rs can retain the first handle across failure and retry.
CONSTANT Design
VARIABLES phase, meta, installed, caller, contender, snapshot, acted
vars == <<phase, meta, installed, caller, contender, snapshot, acted>>

Init == /\ phase = "saving"
        /\ meta = "A"
        /\ installed = "A"
        /\ caller = "waiting"
        /\ contender = "pending"
        /\ snapshot = "none"
        /\ acted = "none"

TakeSnapshot == /\ snapshot = "none"
                /\ installed = "A"
                /\ snapshot' = "A"
                /\ UNCHANGED <<phase, meta, installed, caller, contender, acted>>

Timeout == /\ caller = "waiting"
           /\ phase = "saving"
           /\ caller' = IF Design \in {"drop", "earlyReply"} THEN "gone" ELSE "waitingPastDeadline"
           /\ phase' = IF Design = "drop" THEN "abandoned" ELSE phase
           /\ UNCHANGED <<meta, installed, contender, snapshot, acted>>

Finish == /\ phase = "saving"
          /\ phase' \in {"ready", "failed"}
          /\ installed' = IF phase' = "failed" THEN "none" ELSE installed
          /\ meta' = IF phase' = "failed" THEN "none" ELSE meta
          /\ UNCHANGED <<caller, contender, snapshot, acted>>

\* The losing caller used to overwrite the metadata, then erase it on Duplicate.
Compete == /\ contender = "pending"
           /\ contender' = "done"
           /\ IF phase = "failed"
                 THEN /\ meta' = "B"
                      /\ installed' = "B"
                      /\ phase' = "replaced"
                 ELSE /\ meta' = IF Design = "overwrite" THEN "none" ELSE meta
                      /\ UNCHANGED <<installed, phase>>
           /\ UNCHANGED <<caller, snapshot, acted>>

Check == /\ snapshot = "A"
         /\ phase # "saving"
         /\ snapshot' = "checked"
         /\ acted' = IF Design = "stale" \/ installed = snapshot THEN "A" ELSE "none"
         /\ UNCHANGED <<phase, installed, caller, contender, meta>>

Next == TakeSnapshot \/ Timeout \/ Finish \/ Compete \/ Check \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish) /\ WF_vars(Check)
CurrentHandleOnly == acted = "none" \/ acted = installed
WinnerKeepsMeta == installed = meta
OwnedUntilSettled == phase # "abandoned"
SuccessReachesHost == (phase = "ready") => (caller # "gone")
Settles == caller = "waitingPastDeadline" ~> phase \in {"failed", "ready", "replaced"}
=============================================================================
