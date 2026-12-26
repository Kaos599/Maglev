---- MODULE SpeedRelease ----
CONSTANT Design
VARIABLES change, phase, current, captured, installed, acknowledged, stale
vars == <<change, phase, current, captured, installed, acknowledged, stale>>

(* The pause verdict and network stay stable. Either effective cap can change
   after the initial pass and before the guarded native allow. *)
Init ==
    /\ change \in {"download-window", "upload-window", "global-download", "global-upload"}
    /\ phase = "holds" /\ current = 0 /\ captured = 0 /\ installed = 0
    /\ acknowledged = FALSE /\ stale = FALSE

Publish ==
    /\ phase \in {"holds", "admission"} /\ current = 0 /\ current' = 1
    /\ UNCHANGED <<change, phase, captured, installed, acknowledged, stale>>

Prepare ==
    /\ phase = "holds" /\ phase' = "admission"
    /\ acknowledged' \in BOOLEAN
    /\ installed' = IF acknowledged' THEN captured ELSE installed
    /\ UNCHANGED <<change, current, captured, stale>>

GuardedRelease ==
    /\ phase = "admission"
    /\ LET fresh == captured = current \/ Design = "pause-only"
           ready == acknowledged \/ Design = "ignore-reply"
           allow == fresh /\ ready
       IN /\ phase' = IF allow THEN "released" ELSE "retry"
          /\ stale' = (allow /\ (installed # current \/ ~acknowledged))
    /\ UNCHANGED <<change, current, captured, installed, acknowledged>>

Refresh ==
    /\ phase = "retry" /\ phase' = "holds" /\ captured' = current
    /\ UNCHANGED <<change, current, installed, acknowledged, stale>>

Next == Publish \/ Prepare \/ GuardedRelease \/ Refresh
Spec == Init /\ [][Next]_vars
NoStaleLimit == ~stale
====
