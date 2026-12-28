--------------------------- MODULE BackupActions ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES phase, consent, captured, active, cancelled, stale, valid, bad, exported, restored
vars == <<phase, consent, captured, active, cancelled, stale, valid, bad, exported, restored>>
Init == /\ phase = "idle" /\ consent = FALSE /\ captured = FALSE /\ active = 0
        /\ cancelled = FALSE /\ stale = FALSE /\ valid = FALSE /\ bad = FALSE
        /\ exported = FALSE /\ restored = FALSE
SelectHistory == /\ phase = "idle" /\ ~consent /\ consent' = TRUE /\ cancelled' = FALSE
                 /\ UNCHANGED <<phase, captured, active, stale, valid, bad, exported, restored>>
StartExport == /\ phase = "idle" /\ active = 0 /\ phase' = "picker" /\ active' = 1
               /\ captured' = consent /\ consent' = FALSE /\ cancelled' = FALSE
               /\ UNCHANGED <<stale, valid, bad, exported, restored>>
Repeat == /\ phase \in {"picker", "restoring"} /\ active = 1 /\ Broken = "repeat"
          /\ active' = 2 /\ UNCHANGED <<phase, consent, captured, cancelled, stale, valid, bad, exported, restored>>
CancelPicker == /\ phase = "picker" /\ phase' = "idle" /\ active' = 0 /\ cancelled' = TRUE
                /\ consent' = IF Broken = "remember" THEN captured ELSE FALSE
                /\ captured' = FALSE /\ UNCHANGED <<stale, valid, bad, exported, restored>>
FinishExport == /\ phase = "picker" /\ phase' = "idle" /\ active' = 0 /\ exported' = captured
                /\ captured' = FALSE /\ UNCHANGED <<consent, cancelled, stale, valid, bad, restored>>
OpenRestore == /\ phase = "idle" /\ phase' = "preview" /\ consent' = FALSE
               /\ valid' = TRUE /\ stale' = FALSE /\ cancelled' = FALSE
               /\ UNCHANGED <<captured, active, bad, exported, restored>>
ChooseRestoreHistory == /\ phase = "preview" /\ consent' = TRUE
                        /\ UNCHANGED <<phase, captured, active, cancelled, stale, valid, bad, exported, restored>>
CancelRestore == /\ phase = "preview" /\ phase' = "idle" /\ stale' = consent /\ consent' = FALSE
                 /\ valid' = (Broken = "stale") /\ cancelled' = TRUE
                 /\ UNCHANGED <<captured, active, bad, exported, restored>>
StaleRestore == /\ phase = "idle" /\ stale /\ valid /\ bad' = TRUE /\ stale' = FALSE
                /\ UNCHANGED <<phase, consent, captured, active, cancelled, valid, exported, restored>>
Restore == /\ phase = "preview" /\ active = 0 /\ phase' = "restoring" /\ active' = 1
           /\ restored' = consent /\ consent' = FALSE /\ valid' = FALSE
           /\ UNCHANGED <<captured, cancelled, stale, bad, exported>>
FinishRestore == /\ phase = "restoring" /\ phase' = "idle" /\ active' = 0
                 /\ UNCHANGED <<consent, captured, cancelled, stale, valid, bad, exported, restored>>
Next == SelectHistory \/ StartExport \/ Repeat \/ CancelPicker \/ FinishExport \/ OpenRestore \/ ChooseRestoreHistory \/ CancelRestore \/ StaleRestore \/ Restore \/ FinishRestore \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
OneOperation == active <= 1
CancelForgetsHistory == cancelled => ~consent
NoStaleRestore == ~bad
=============================================================================
