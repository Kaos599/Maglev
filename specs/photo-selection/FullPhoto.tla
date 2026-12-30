--------------------------- MODULE FullPhoto ---------------------------
CONSTANT Automatic
VARIABLES eligible, visible, missing, pressed, phase, checked
vars == <<eligible, visible, missing, pressed, phase, checked>>
Init == /\ eligible \in BOOLEAN /\ visible \in BOOLEAN /\ missing \in BOOLEAN
        /\ pressed = FALSE /\ phase = "closed" /\ checked = TRUE
Open == /\ phase = "closed" /\ eligible /\ visible /\ missing
        /\ pressed' = ~Automatic /\ phase' = "loading"
        /\ UNCHANGED <<eligible, visible, missing, checked>>
Finish == /\ phase = "loading" /\ phase' \in {"shown", "failed"}
          /\ UNCHANGED <<eligible, visible, missing, pressed, checked>>
Toggle == /\ phase = "closed" /\ checked' = ~checked
          /\ UNCHANGED <<eligible, visible, missing, pressed, phase>>
Dismiss == /\ phase' = "closed" /\ pressed' = FALSE
           /\ eligible' \in BOOLEAN /\ visible' \in BOOLEAN /\ missing' \in BOOLEAN
           /\ UNCHANGED checked
Next == Open \/ Finish \/ Toggle \/ Dismiss
Spec == Init /\ [][Next]_vars
OnlyOnPress == phase # "closed" => eligible /\ visible /\ missing /\ pressed
NoRetry == [][phase = "failed" => phase' \in {"failed","closed"}]_vars
========================================================================
