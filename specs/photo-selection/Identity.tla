--------------------------- MODULE Identity ---------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Design
VARIABLES phase, current, selected, saved, owner, recovered, renewed, held
vars == <<phase,current,selected,saved,owner,recovered,renewed,held>>
Original == <<"A","B","C">>
Reads == {Original, <<"B","C","A">>, <<"B","C">>, <<"A","A","C">>}
Chosen == {"A","C"}
Unique(x) == Cardinality({i \in DOMAIN current : current[i] = x}) = 1
Expected == {i \in DOMAIN current : current[i] \in Chosen /\ Unique(current[i])}
Init == /\ phase = "open" /\ current = Original /\ selected = {1,3}
        /\ owner \in {"ours","unmarked","foreign"} /\ recovered = FALSE
        /\ saved = "none" /\ renewed \in BOOLEAN /\ held \in BOOLEAN
Quiet == /\ phase = "open" /\ phase' = "changed" /\ current' \in Reads
         /\ UNCHANGED <<selected,saved,owner,recovered,renewed,held>>
Rebind == /\ phase = "changed" /\ phase' = "ready"
          /\ selected' = CASE Design = "slots" -> {1,3} \cap DOMAIN current
                              [] Design = "signature" /\ renewed -> {}
                              [] OTHER -> Expected
          /\ UNCHANGED <<current,saved,owner,recovered,renewed,held>>
\* Independent interrupted add for A. Same-page copies may have no mark or a different one.
Recover == /\ phase = "ready" /\ phase' = "recovered"
           /\ recovered' = (owner = "ours" \/ (Design = "page" /\ owner = "unmarked"))
           /\ UNCHANGED <<current,selected,saved,owner,renewed,held>>
Transfer == /\ phase = "recovered" /\ phase' = "done"
            /\ current' \in Reads
            /\ saved' = IF Design = "place" THEN current'[1]
                        ELSE IF Design = "newPage" /\ held /\ current'[1] # "A" THEN "none"
                        ELSE IF Unique("A")' THEN "A" ELSE "none"
            /\ UNCHANGED <<selected,owner,recovered,renewed,held>>
Next == Quiet \/ Rebind \/ Recover \/ Transfer \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
SameSelection == phase = "ready" => selected = Expected
OwnAdd == phase \in {"recovered","done"} => (recovered = (owner = "ours"))
SameTransfer == phase = "done" => saved = (IF Unique("A") THEN "A" ELSE "none")
Settles == <>(phase = "done")
======================================================================
