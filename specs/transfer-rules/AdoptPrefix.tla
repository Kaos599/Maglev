--------------------------- MODULE AdoptPrefix ---------------------------
(* A four-unit file with a verified three-unit prefix. Space is measured after
   the reserve, other writers and any delivery copy. ResumeAll models those
   competing reservations. The saved record may change before the writer opens. *)
EXTENDS Naturals
CONSTANT DESIGN
VARIABLES phase, room, prefix, charged
vars == <<phase, room, prefix, charged>>
Size == 4
Saved == 3

Init ==
    /\ phase = "inspected"
    /\ room \in 0..Size
    /\ prefix = Saved
    /\ charged = 0

\* driver/existing_run.rs and driver/dispatch.rs. The old add counted zero.
Admit ==
    /\ phase = "inspected"
    /\ phase' = IF room >= Size - (IF DESIGN = "full" THEN 0 ELSE prefix)
                 THEN "queued" ELSE "paused"
    /\ UNCHANGED <<room, prefix, charged>>

\* driver/publication.rs. Losing the proof leaves the old file untouched.
Claim ==
    /\ phase = "queued"
    /\ prefix' \in {0, Saved}
    /\ phase' = IF DESIGN = "stale" \/ room >= Size - prefix'
                 THEN "writing" ELSE "paused"
    /\ UNCHANGED <<room, charged>>

\* driver/transfer.rs sets the baseline for account_leave in driver.rs.
Finish ==
    /\ phase = "writing"
    /\ charged' = IF DESIGN = "chargeAll" THEN Size ELSE Size - prefix
    /\ phase' = "done"
    /\ UNCHANGED <<room, prefix>>

Next == Admit \/ Claim \/ Finish \/ (phase \in {"done", "paused"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
TypeOK == /\ phase \in {"inspected", "queued", "writing", "paused", "done"}
          /\ room \in 0..Size /\ prefix \in {0, Saved} /\ charged \in 0..Size
SuffixFits == phase = "paused" => Size - prefix > room
WriterFits == phase = "writing" => Size - prefix <= room
CountsOnlyPayload == phase = "done" => charged = Size - prefix
=========================================================================
