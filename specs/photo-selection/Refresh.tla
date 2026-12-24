--------------------------- MODULE Refresh ---------------------------
EXTENDS Naturals, Sequences
CONSTANT DESIGN
VARIABLES current, phase, sent
vars == <<current,phase,sent>>
\* A photo and video picked at slots 1 and 3. Repeated media and a
\* shortened post are separate outcomes, not collapsed into a set.
Post == <<"A","B","V">>
Picks == <<"A","V">>
Unchecked == {<<"A","C","V">>, <<"A","B","V","C">>}
Reads == Unchecked \cup {Post, <<"B","A","V">>, <<"A","V">>, <<"A","B","W">>, <<"A","B","A">>}
Init == /\ phase = "tap" /\ current = Post /\ sent = <<>>
Read == /\ phase \in {"tap","queued"}
        /\ current' \in Reads
        /\ phase' = IF phase = "tap" THEN "review" ELSE "worker"
        /\ UNCHANGED sent
Resolve == LET first == IF DESIGN = "indices" THEN 2 ELSE 1
               last == IF Len(current) < 3 THEN 2 ELSE 3
           IN <<current[first],current[last]>>
Review == /\ phase = "review"
          /\ phase' = IF current = Post \/ DESIGN = "latest"
                         \/ (DESIGN = "picked" /\ current \in Unchecked) THEN "queued" ELSE "stop"
          /\ UNCHANGED <<current,sent>>
Save == /\ phase = "worker"
        /\ LET actual == IF DESIGN = "duplicate" THEN <<"A","A">> ELSE Resolve
               trust == CASE DESIGN = "indices" \/ DESIGN = "duplicate" -> TRUE
                          [] DESIGN = "fallback" -> Len(current) < 3
                          [] DESIGN = "position" -> Len(current) >= 3
                          [] OTHER -> FALSE
           IN sent' = [i \in 1..2 |-> IF trust \/ (actual[i] = Picks[i] /\ (i = 1 \/ Len(current) >= 3))
                             THEN actual[i] ELSE "failed"]
        /\ phase' = "stop" /\ UNCHANGED current
Next == Read \/ Review \/ Save \/ (phase = "stop" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
OriginalPicks == \A i \in DOMAIN sent : sent[i] \in {"failed", Picks[i]} /\ (i = 2 /\ Len(current) < 3 => sent[i] = "failed")
Reconfirm == phase = "queued" => current = Post
Settles == <>(phase = "stop")
======================================================================
