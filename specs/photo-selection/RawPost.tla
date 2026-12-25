-------------------------- MODULE RawPost --------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES formats, ids, phase, visible, available, sent, omitted
vars == <<formats, ids, phase, visible, available, sent, omitted>>
Videos == {1,3}
Photo == {2}
Eligible == Photo \cup (formats \cap ids)
Init == /\ formats \in SUBSET Videos /\ ids \in SUBSET Videos
        /\ phase = "raw" /\ visible = {} /\ available = {}
        /\ sent = {} /\ omitted = 0
Trim == /\ phase = "raw" /\ phase' = "tiles"
        /\ visible' = Photo \cup (IF Design = "drop" THEN formats ELSE Videos)
        /\ available' = Photo \cup (IF Design = "trustId" THEN ids ELSE formats \cap ids)
        /\ UNCHANGED <<formats,ids,sent,omitted>>
HandOff == /\ phase = "tiles" /\ phase' = "queue"
           /\ sent' = available
           /\ omitted' = Cardinality(IF Design = "idOnly" THEN Videos \ ids ELSE visible \ available)
           /\ UNCHANGED <<formats,ids,visible,available>>
Next == Trim \/ HandOff \/ (phase = "queue" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Visible == phase # "raw" => visible = {1,2,3}
Selectable == phase # "raw" => available = Eligible
Accounted == phase = "queue" => sent = Eligible /\ omitted = Cardinality(Videos \ Eligible)
Settles == <>(phase = "queue")
=====================================================================
