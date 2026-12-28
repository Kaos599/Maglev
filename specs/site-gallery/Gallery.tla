--------------------------- MODULE Gallery ---------------------------
EXTENDS Naturals
CONSTANTS Count, Design
VARIABLES current, focus, pending, centered, destination, opened
vars == <<current, focus, pending, centered, destination, opened>>
Slides == 1..Count
Init == /\ current = 1 /\ focus = 0 /\ pending = FALSE /\ centered = 1
        /\ destination = 1 /\ opened = 0
\* Focus 0 is outside the pictures. A shortcut also transfers focus.
Move(i, swipe, shortcut) ==
    /\ current' = i
    /\ focus' = IF shortcut THEN i
                ELSE IF focus = 0 \/ (swipe /\ Design = "StaleFocus") THEN focus ELSE i
    /\ pending' = swipe
    /\ centered' = IF swipe THEN centered ELSE i
    /\ destination' = IF swipe /\ Design = "StaleLink" THEN destination ELSE i
    /\ opened' = 0
NextSlide == (current % Count) + 1
Previous == ((current + Count - 2) % Count) + 1
Settle == /\ pending
          /\ centered' = IF Design = "StaleCenter" THEN centered ELSE current
          /\ pending' = FALSE
          /\ UNCHANGED <<current, focus, destination, opened>>
Enter == /\ focus # 0 /\ opened' = destination
         /\ UNCHANGED <<current, focus, pending, centered, destination>>
Next == \/ \E i \in {NextSlide, Previous}: Move(i, FALSE, FALSE)
        \/ \E i \in Slides: Move(i, FALSE, TRUE)
        \/ \E i \in Slides: Move(i, TRUE, FALSE)
        \/ /\ focus' \in {0, current}
           /\ UNCHANGED <<current, pending, centered, destination, opened>>
        \/ Settle
        \/ Enter
Spec == Init /\ [][Next]_vars /\ WF_vars(Settle)
TypeOK == /\ current \in Slides /\ focus \in 0..Count /\ centered \in Slides /\ pending \in BOOLEAN
          /\ destination \in Slides /\ opened \in 0..Count
FocusMatches == focus = 0 \/ focus = current
CenteredWhenIdle == ~pending => centered = current
OpensCaptionedImage == opened = 0 \/ opened = current
EventuallyIdle == pending ~> ~pending
======================================================================
