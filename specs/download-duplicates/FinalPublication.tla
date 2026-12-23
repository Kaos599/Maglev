---- MODULE FinalPublication ----
CONSTANT Design
VARIABLES phase, part, opened, captured, final, competed, kept
vars == <<phase, part, opened, captured, final, competed, kept>>

Init ==
    /\ phase = "ready" /\ part = "ours" /\ opened = "none"
    /\ captured = "none" /\ final = "empty" /\ competed = FALSE /\ kept = TRUE

OpenPart ==
    /\ phase = "ready"
    /\ phase' = IF part = "ours" THEN "checked" ELSE "retry"
    /\ opened' = part
    /\ UNCHANGED <<part, captured, final, competed, kept>>

Substitute ==
    /\ phase \in {"ready", "checked", "captured"} /\ part = "ours"
    /\ part' = "foreign"
    /\ UNCHANGED <<phase, opened, captured, final, competed, kept>>

\* Pin with a hard link or move into a fresh directory with exclusive rename.
Capture ==
    /\ phase = "checked"
    /\ captured' = part
    /\ phase' = IF captured' = opened \/ Design = "unchecked-part" THEN "captured" ELSE "retry"
    /\ UNCHANGED <<part, opened, final, competed, kept>>

Compete ==
    /\ phase = "captured" /\ final = "empty"
    /\ final' = "other" /\ competed' = TRUE
    /\ UNCHANGED <<phase, part, opened, captured, kept>>

Publish ==
    /\ phase = "captured"
    /\ final = "empty" \/ Design = "replace"
    /\ phase' = "done"
    /\ final' = captured
    /\ kept' = FALSE
    /\ UNCHANGED <<part, opened, captured, competed>>

Retry ==
    /\ phase \in {"checked", "captured"}
    /\ phase' = "retry"
    /\ UNCHANGED <<part, opened, captured, final, competed, kept>>

Next == OpenPart \/ Substitute \/ Capture \/ Compete \/ Publish \/ Retry \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

NoClobber == competed => final = "other"
OnlyVerifiedPart == phase = "done" => final = "ours"
FailureRetainsPart == phase = "retry" => kept
====
