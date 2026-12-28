---- MODULE ManualSave ----
CONSTANT Checked
VARIABLES armed, saved, retry, success
vars == <<armed, saved, retry, success>>
Init == /\ armed = TRUE /\ saved = TRUE /\ retry = FALSE /\ success = FALSE
Manual(writable) ==
    /\ (armed \/ retry)
    /\ armed' = FALSE
    /\ saved' = IF writable THEN FALSE ELSE saved
    /\ retry' = (Checked /\ ~writable)
    /\ success' = (writable \/ ~Checked)
Repeat == /\ ~armed /\ ~retry
          /\ success' = TRUE
          /\ UNCHANGED <<armed, saved, retry>>
Next == Manual(TRUE) \/ Manual(FALSE) \/ Repeat
Spec == Init /\ [][Next]_vars
Durable == success => ~saved
RetryPossible == (~armed /\ saved) => retry
====
