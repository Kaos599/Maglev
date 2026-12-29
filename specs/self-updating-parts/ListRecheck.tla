--------------------------- MODULE ListRecheck ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES phase, permitted, manual, outcome, delay, transport, siblingDue, scheduled, feedback, sentBlocked
vars == <<phase, permitted, manual, outcome, delay, transport, siblingDue, scheduled, feedback, sentBlocked>>
Init == /\ phase = "first" /\ permitted = TRUE /\ manual \in BOOLEAN
        /\ outcome = "none" /\ delay = FALSE /\ transport = TRUE
        /\ siblingDue = FALSE /\ scheduled = FALSE /\ feedback = "manual" /\ sentBlocked = FALSE
Change == /\ permitted /\ permitted' = FALSE
          /\ UNCHANGED <<phase, manual, outcome, delay, transport, siblingDue, scheduled, feedback, sentBlocked>>
Expire == /\ phase # "done" /\ siblingDue' = TRUE
          /\ UNCHANGED <<phase, permitted, manual, outcome, delay, transport, scheduled, feedback, sentBlocked>>
Request == /\ phase = "first" /\ phase' = "reply"
           /\ sentBlocked' = (~permitted /\ manual /\ Broken = "network")
           /\ UNCHANGED <<permitted, manual, outcome, delay, transport, siblingDue, scheduled, feedback>>
Finish == /\ phase = "reply" /\ phase' = "done"
          /\ outcome' \in (IF permitted THEN {"http", "skip", "success"} ELSE {"skip"})
          /\ delay' = (~manual /\ outcome' = "http" /\ (Broken # "delay" \/ ~transport))
          /\ scheduled' = (~manual /\ siblingDue /\ (Broken # "expiry" \/ outcome' = "success"))
          /\ feedback' = IF ~manual /\ outcome' = "skip" /\ Broken # "erase" THEN feedback ELSE outcome'
          /\ UNCHANGED <<permitted, manual, transport, siblingDue, sentBlocked>>
Drain == /\ transport /\ transport' = FALSE
         /\ UNCHANGED <<phase, permitted, manual, outcome, delay, siblingDue, scheduled, feedback, sentBlocked>>
Next == Change \/ Expire \/ Request \/ Finish \/ Drain
Spec == Init /\ [][Next]_vars
CurrentNetwork == ~sentBlocked
TerminalDelay == (~manual /\ outcome = "http") => delay
OtherRow == (~manual /\ phase = "done" /\ siblingDue) => scheduled
KeepFeedback == (~manual /\ outcome = "skip") => feedback = "manual"
==========================================================================
