---------------------------- MODULE DuePoll -----------------------------------
EXTENDS Naturals
CONSTANT Design
\* One explicit check. A foreground check may also be due at the end.
VARIABLES phase, busy, launches, due, deferred, wake, missed
vars == <<phase, busy, launches, due, deferred, wake, missed>>

Init == /\ phase = "start" /\ busy \in BOOLEAN /\ launches = 0
        /\ due \in BOOLEAN /\ deferred = FALSE /\ wake = FALSE /\ missed = FALSE
Offer == /\ phase = "start" /\ phase' = "polling"
         /\ launches' = IF busy THEN 0 ELSE 1
         /\ deferred' = (busy /\ Design # "drop")
         /\ busy' = TRUE
         /\ UNCHANGED <<due, wake, missed>>
Release == /\ phase # "start" /\ busy /\ busy' = FALSE
           /\ wake' = (wake \/ deferred)
           /\ UNCHANGED <<phase, launches, due, deferred, missed>>
Due == /\ phase = "polling" /\ phase' = "done"
       /\ LET start == due /\ ~busy /\ (Design = "twice" \/ (Design # "skip" /\ launches = 0))
          IN /\ launches' = IF start THEN launches + 1 ELSE launches
             /\ busy' = (busy \/ start)
             /\ deferred' = (deferred /\ ~start)
       /\ missed' = (due /\ ~busy /\ launches' = 0)
       /\ UNCHANGED <<due, wake>>
Retry == /\ phase = "done" /\ wake /\ wake' = FALSE
         /\ launches' = IF deferred THEN launches + 1 ELSE launches
         /\ busy' = (busy \/ deferred) /\ deferred' = FALSE
         /\ UNCHANGED <<phase, due, missed>>
Done == /\ phase = "done" /\ UNCHANGED vars

Spec == Init /\ [][Offer \/ Release \/ Due \/ Retry \/ Done]_vars
Once == launches <= 1
CatchUp == ~missed
Retained == phase = "start" \/ launches > 0 \/ (deferred /\ (busy \/ wake))
=============================================================================
