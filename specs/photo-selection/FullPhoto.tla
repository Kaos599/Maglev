--------------------------- MODULE FullPhoto ---------------------------
CONSTANT Eager
VARIABLES visible, eligible, thumbnail, failed, checked, enlarged
vars == <<visible, eligible, thumbnail, failed, checked, enlarged>>
Original == (visible \/ Eager) /\ eligible /\ ~thumbnail /\ ~failed
Showing == (visible /\ thumbnail) \/ Original
Init == /\ visible = TRUE /\ eligible \in BOOLEAN /\ thumbnail \in BOOLEAN
        /\ failed = FALSE /\ checked = TRUE /\ enlarged = FALSE
Scroll == /\ ~enlarged /\ visible' = ~visible
          /\ UNCHANGED <<eligible, thumbnail, failed, checked, enlarged>>
Block == /\ eligible /\ eligible' = FALSE /\ enlarged' = FALSE
         /\ UNCHANGED <<visible, thumbnail, failed, checked>>
Return == /\ ~eligible /\ eligible' = TRUE /\ failed' = FALSE
          /\ UNCHANGED <<visible, thumbnail, checked, enlarged>>
Error == /\ Showing /\ ~enlarged /\ thumbnail' = FALSE
         /\ failed' = Original
         /\ UNCHANGED <<visible, eligible, checked, enlarged>>
Inspect == /\ Showing /\ enlarged' = ~enlarged
           /\ UNCHANGED <<visible, eligible, thumbnail, failed, checked>>
Toggle == /\ ~enlarged /\ checked' = ~checked
          /\ UNCHANGED <<visible, eligible, thumbnail, failed, enlarged>>
Next == Scroll \/ Block \/ Return \/ Error \/ Inspect \/ Toggle
Spec == Init /\ [][Next]_vars
OnlyVisible == Original => visible /\ eligible /\ ~thumbnail /\ ~failed
Fallback == visible /\ eligible /\ ~thumbnail /\ ~failed => Original
InspectShown == enlarged => Showing
========================================================================
