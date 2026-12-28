-------------------------- MODULE PlayingIdentity --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES document, listed, reportDoc, reported, marked
vars == <<document, listed, reportDoc, reported, marked>>

\* Both file requests have the same normalized tray address, so only the first is listed.
Requests == {"whole", "range"}
Init == /\ document = 1 /\ listed \in Requests
        /\ reportDoc = 0 /\ reported = "" /\ marked = ""
Report(d, r) ==
  /\ d <= document
  /\ d = document \/ Broken = "document"
  /\ reportDoc' = d /\ reported' = r
  /\ marked' = IF r = listed \/ Broken = "alias" THEN listed ELSE ""
  /\ UNCHANGED <<document, listed>>
Navigate ==
  /\ document = 1 /\ document' = 2 /\ listed' \in Requests /\ marked' = ""
  /\ UNCHANGED <<reportDoc, reported>>
Next == Navigate \/ (\E d \in {1, 2}, r \in Requests \cup {"absent"}: Report(d, r))
Spec == Init /\ [][Next]_vars
ExactRequest == marked = "" \/ (reportDoc = document /\ marked = listed /\ marked = reported)
=============================================================================
