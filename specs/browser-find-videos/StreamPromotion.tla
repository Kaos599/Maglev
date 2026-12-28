------------------------- MODULE StreamPromotion -------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES step, request, sent, files, streams, displayed
vars == <<step, request, sent, files, streams, displayed>>

\* Both requests have the same file URL after range removal. Only one is HLS.
Key(r) == IF Design = "normalized" THEN "file" ELSE r
Init ==
  /\ step = 0 /\ request \in {"first", "second"} /\ sent \in BOOLEAN
  /\ files = {} /\ streams = {} /\ displayed = {}
Link ==
  /\ step \in {0, 2}
  /\ files' = files \cup {r \in {"first", "second"} : Key(r) \notin streams}
  /\ displayed' = IF step = 0 /\ sent THEN {Key(r) : r \in files'} ELSE displayed
  /\ UNCHANGED streams
Response ==
  /\ step = 1
  /\ streams' = {request}
  /\ files' = {r \in files : Key(r) # request /\ Design # "allAliases"}
  \* An existing row keeps its file URL if the batch only updates its type.
  /\ displayed' = IF Design = "typeOnly" THEN displayed ELSE displayed \ {request}
Next ==
  /\ Link \/ Response
  /\ step' = step + 1
  /\ UNCHANGED <<request, sent>>
Spec == Init /\ [][Next]_vars
Promoted == step >= 2 => (streams = {request} /\ request \notin files)
Independent == step >= 2 => ({"first", "second"} \ {request}) \subseteq files
ExactURL == displayed \intersect streams = {}
=============================================================================
