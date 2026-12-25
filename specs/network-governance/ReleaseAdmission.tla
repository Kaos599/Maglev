------------------------ MODULE ReleaseAdmission ------------------------
CONSTANT Design
VARIABLES input, kind, phase, stalePublish, staleCharge, released
vars == <<input, kind, phase, stalePublish, staleCharge, released>>
Init == /\ input = "original"
        /\ kind \in {"capacity", "startup", "ordinary"}
        /\ phase = "observe"
        /\ stalePublish = FALSE /\ staleCharge = FALSE /\ released = FALSE

InputChanges == /\ input = "original"
                /\ input' \in {"network", "charging", "battery", "reserve",
                              "preferences", "schedule", "stop"}
                /\ UNCHANGED <<kind, phase, stalePublish, staleCharge, released>>

\* Read-only on the capacity path, and preparation of the hold pass on
\* the other paths. Android can publish again before or during JNI.
Prepare == /\ phase = "observe"
           /\ phase' = "prepared"
           /\ stalePublish' = (kind = "capacity" /\ Design = "eager" /\ input # "original")
           /\ UNCHANGED <<input, kind, staleCharge, released>>

CanPublish == input = "original"
              \/ (Design = "networkOnly" /\ input # "network")
              \/ (Design = "startupOnly" /\ kind = "ordinary")

AdmitPublish == /\ phase = "prepared"
                /\ phase' = IF CanPublish THEN "admitted" ELSE "skipped"
                /\ stalePublish' = (stalePublish \/ (CanPublish /\ input # "original"))
                /\ UNCHANGED <<input, kind, staleCharge, released>>

NativePublish == /\ phase = "admitted" /\ phase' = "reply"
                 /\ released' = TRUE
                 /\ UNCHANGED <<input, kind, stalePublish, staleCharge>>

Acknowledge == /\ phase = "reply"
               /\ phase' = IF input # "original" /\ Design # "noRecheck"
                            THEN "reconcile" ELSE IF kind = "capacity" THEN "retry" ELSE "done"
               /\ released' = IF input # "original" /\ kind = "startup" THEN FALSE ELSE released
               /\ UNCHANGED <<input, kind, stalePublish, staleCharge>>

Charge == /\ phase = "retry"
          /\ phase' = IF input = "original" \/ Design = "noRecheck" THEN "charged" ELSE "skipped"
          /\ staleCharge' = (phase' = "charged" /\ input # "original")
          /\ UNCHANGED <<input, kind, stalePublish, released>>

Next == InputChanges \/ Prepare \/ AdmitPublish \/ NativePublish \/ Acknowledge \/ Charge
Spec == Init /\ [][Next]_vars
NoStalePublish == ~stalePublish
NoStaleCharge == ~staleCharge
StartupReheld == (phase = "reconcile" /\ kind = "startup") => ~released
=========================================================================
