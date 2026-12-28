---------------------- MODULE RestoreGlobalStop ----------------------
CONSTANT Broken
VARIABLES legacy, phase, stopping, epochChanged, snapshot, unsafe
vars == <<legacy, phase, stopping, epochChanged, snapshot, unsafe>>
Init == /\ legacy \in BOOLEAN /\ phase = "queued"
        /\ stopping = FALSE /\ epochChanged = FALSE /\ snapshot = FALSE /\ unsafe = FALSE
Preflight == /\ phase = "queued"
             /\ phase' = "checked"
             /\ UNCHANGED <<legacy, stopping, epochChanged, snapshot, unsafe>>
Stop == /\ ~epochChanged /\ ~stopping /\ stopping' = TRUE
        /\ UNCHANGED <<legacy, phase, epochChanged, snapshot, unsafe>>
PauseSnapshot == /\ stopping /\ ~snapshot
                 /\ epochChanged' = TRUE /\ snapshot' = TRUE
                 /\ UNCHANGED <<legacy, phase, stopping, unsafe>>
Reopen == /\ stopping /\ snapshot /\ stopping' = FALSE
          /\ UNCHANGED <<legacy, phase, epochChanged, snapshot, unsafe>>
Admit == /\ phase = "checked"
         /\ ~legacy \/ Broken = "legacy"
         /\ Broken = "preflight" \/ (~stopping /\ (~epochChanged \/ Broken = "restart"))
         /\ phase' = "done" /\ unsafe' = (legacy \/ snapshot)
         /\ UNCHANGED <<legacy, stopping, epochChanged, snapshot>>
Spec == Init /\ [][Preflight \/ Stop \/ PauseSnapshot \/ Reopen \/ Admit]_vars
OnlyCurrent == ~unsafe
======================================================================
