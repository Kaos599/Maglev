---------------------- MODULE PhotoSelection ----------------------
EXTENDS Naturals, Sequences
CONSTANT DESIGN
VARIABLES eligible, off, visible, preview, before, sent
vars == <<eligible, off, visible, preview, before, sent>>
Photos == {1,3}
Items == Photos \cup {2}
Available == visible \cap eligible
Picked == Available \ off
Ordered(p) == SelectSeq(<<1,2,3>>, LAMBDA i : i \in p)
Flip(i) == (off \ {i}) \cup ({i} \ off)
Init == /\ eligible \in {Photos, Items} /\ off = {} /\ visible = Items /\ preview = 0 /\ before = {} /\ sent = <<>>
Edit == /\ preview = 0 /\ sent = <<>>
        /\ UNCHANGED <<before, preview, sent>>
        /\ \/ /\ visible' = visible
              /\ off' \in {off \ Available, off \cup Available} \cup {Flip(i) : i \in Available}
           \/ /\ visible' = IF visible = Items THEN Photos ELSE Items
              /\ off' = off
Open == /\ preview = 0 /\ sent = <<>>
        /\ preview' \in visible /\ before' = off
        /\ off' = IF DESIGN = "toggle" THEN Flip(preview') ELSE off
        /\ UNCHANGED <<visible, sent>>
\* The one button under a picture on the whole screen.
Press == /\ preview \in eligible /\ off' = Flip(preview) /\ before' = off'
         /\ UNCHANGED <<visible, preview, sent>>
Close == /\ preview # 0 /\ preview' = 0 /\ UNCHANGED <<off, visible, before, sent>>
Save == /\ preview = 0 /\ sent = <<>> /\ Picked # {}
        /\ sent' = CASE DESIGN = "all" -> Ordered(Available)
                        [] DESIGN = "unknown" -> Ordered(visible \ off)
                        [] DESIGN = "twice" -> Append(Ordered(Picked), Head(Ordered(Picked)))
                        [] OTHER -> Ordered(Picked)
        /\ UNCHANGED <<off, visible, before, preview>>
Next == /\ UNCHANGED eligible
        /\ (Edit \/ Open \/ Press \/ Close \/ Save \/ (sent # <<>> /\ UNCHANGED vars))
Spec == Init /\ [][Next]_vars
PreviewPreservesSelection == preview = 0 \/ off = before
ExactQueue == sent = <<>> \/ sent = Ordered(Picked)
==================================================================
