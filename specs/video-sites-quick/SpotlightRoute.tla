---- MODULE SpotlightRoute ----
EXTENDS Naturals
CONSTANT Design
VARIABLES hop, phase, stopped, explicit, unsafe
vars == <<hop, phase, stopped, explicit, unsafe>>
Init == /\ hop = "share" /\ phase = "resolve" /\ stopped = FALSE
        /\ explicit \in BOOLEAN /\ unsafe = FALSE
Stop == /\ ~stopped /\ stopped' = TRUE
        /\ phase' = IF phase = "active" THEN "done" ELSE phase
        /\ UNCHANGED <<hop,explicit,unsafe>>
Resolve ==
    LET local == hop = "localClip" \/ (explicit /\ hop = "localCanonical")
        handoff == explicit /\ hop \in {"clip","localClip","localCanonical"}
        reject == hop = "otherClip" \/ (local /\ ~(handoff /\ (Design = "earlyAccount" \/ (Design = "alias" /\ hop = "localCanonical"))))
                  \/ (stopped /\ Design # "noStop")
    IN /\ phase = "resolve"
       /\ phase' = IF reject THEN "done" ELSE IF handoff THEN "account" ELSE "active"
       /\ unsafe' = (~reject /\ (stopped \/ local \/ hop = "otherClip"))
       /\ UNCHANGED <<hop,stopped,explicit>>
Response ==
    /\ phase = "active"
    /\ IF hop = "share" THEN hop' \in {"clip","localClip","localCanonical","otherClip"} /\ phase' = "resolve"
       ELSE hop' = hop /\ phase' = "done"
    /\ UNCHANGED <<stopped,explicit,unsafe>>
Next == Stop \/ Resolve \/ Response \/ (phase \in {"done","account"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Resolve) /\ WF_vars(Response)
Checked == ~unsafe
Settles == <>(phase \in {"done","account"})
====
