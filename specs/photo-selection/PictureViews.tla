--------------------------- MODULE PictureViews ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES view, place, top, off, whole, card, was
vars == <<view, place, top, off, whole, card, was>>
\* Three pictures. The album shows two of them at a time, from top on.
Items == 1..3
Shown(t) == {t, t + 1}
Flip(i) == (off \ {i}) \cup ({i} \ off)
Before(act) == [act |-> act, place |-> place, off |-> off, whole |-> whole]
Other == [act |-> "other", place |-> 1, off |-> {}, whole |-> 0]
Init == /\ view = "one" /\ place = 1 /\ top = 1 /\ off = {} /\ whole = 0 /\ card = TRUE /\ was = Other
OnCard == card /\ whole = 0
Swipe == /\ OnCard /\ view = "one" /\ place' \in Items \ {place}
         /\ was' = Other /\ UNCHANGED <<view, top, off, whole, card>>
Scroll == /\ OnCard /\ view = "album" /\ top' = 3 - top
          /\ place' = IF place \in Shown(top') THEN place ELSE top'
          /\ was' = Other /\ UNCHANGED <<view, off, whole, card>>
Tick == /\ OnCard /\ \E i \in Items : off' = Flip(i)
        /\ was' = Other /\ UNCHANGED <<view, place, top, whole, card>>
Switch == /\ OnCard /\ view' = IF view = "one" THEN "album" ELSE "one"
          /\ place' = IF Design = "forget" THEN 1 ELSE place
          /\ off' = IF Design = "clear" THEN {} ELSE off
          /\ top' = IF Design = "top" \/ place' = 1 THEN 1 ELSE 2
          /\ was' = Before("switch") /\ UNCHANGED <<whole, card>>
Open == /\ OnCard /\ whole' \in IF view = "one" THEN Items ELSE Shown(top)
        /\ place' = whole' /\ was' = Other /\ UNCHANGED <<view, top, off, card>>
Press == /\ card /\ whole # 0 /\ off' = Flip(whole)
         /\ was' = Other /\ UNCHANGED <<view, place, top, whole, card>>
Back == /\ card /\ whole' = 0 /\ card' = (whole # 0 /\ Design # "both")
        /\ was' = Before("back") /\ UNCHANGED <<view, place, top, off>>
Next == Swipe \/ Scroll \/ Tick \/ Switch \/ Open \/ Press \/ Back \/ (~card /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
SwitchKeeps == was.act = "switch" => place = was.place /\ off = was.off
PlaceShown == view = "album" => place \in Shown(top)
BackOnce == was.act = "back" /\ was.whole # 0 => card /\ off = was.off
=============================================================================
