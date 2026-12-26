-------------------------- MODULE PlayingInference --------------------------
CONSTANT Broken
VARIABLES observed, proof, visible, marked, ambiguousProof
vars == <<observed, proof, visible, marked, ambiguousProof>>
Requests == {"first", "second"}
Init == /\ observed = {} /\ proof = "" /\ visible \in SUBSET Requests /\ marked = "" /\ ambiguousProof = FALSE
Fetch(r) == /\ observed' = observed \cup {r} /\ UNCHANGED <<proof, visible, marked, ambiguousProof>>
Segment(r) ==
  /\ proof = "" /\ r \in observed
  /\ observed = {r} \/ Broken = "proof"
  /\ ambiguousProof' = (observed # {r})
  /\ proof' = r /\ UNCHANGED <<observed, visible, marked>>
Report == /\ marked' = IF proof \in visible /\ (visible = {proof} \/ Broken = "alias") THEN proof ELSE ""
          /\ UNCHANGED <<observed, proof, visible, ambiguousProof>>
Next == (\E r \in Requests: Fetch(r) \/ Segment(r)) \/ Report
Spec == Init /\ [][Next]_vars
\* Another listed request at this path makes the report ambiguous, even after a segment.
NoListedAlias == marked = "" \/ visible = {marked}
\* A candidate can be established only before competing requests were heard.
UniqueProof == ~ambiguousProof
=============================================================================
