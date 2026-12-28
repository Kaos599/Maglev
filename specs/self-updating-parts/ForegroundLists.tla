---- MODULE ForegroundLists ----
EXTENDS Naturals
CONSTANT Design
VARIABLES enabled, busy, pending, preflight, reserved, started, missed, wrong
vars == <<enabled, busy, pending, preflight, reserved, started, missed, wrong>>
Init == /\ enabled = TRUE /\ busy = FALSE /\ pending = FALSE
        /\ preflight = FALSE /\ reserved = FALSE /\ started = FALSE /\ missed = FALSE /\ wrong = FALSE
Manual == /\ ~busy /\ ~reserved /\ ~started /\ busy' = TRUE
          /\ UNCHANGED <<enabled,pending,preflight,reserved,started,missed,wrong>>
Active == /\ ~pending /\ ~preflight /\ ~reserved /\ ~started
          /\ IF busy THEN /\ pending' = (Design # "drop") /\ missed' = (Design = "drop")
                          /\ preflight' = FALSE
                     ELSE /\ preflight' = TRUE /\ UNCHANGED <<pending,missed>>
          /\ UNCHANGED <<enabled,busy,reserved,started,wrong>>
Done == /\ busy /\ busy' = FALSE
        /\ UNCHANGED <<enabled,pending,preflight,reserved,started,missed,wrong>>
Retry == /\ pending /\ ~busy /\ ~preflight /\ ~reserved /\ ~started
         /\ preflight' = enabled /\ pending' = FALSE
         /\ UNCHANGED <<enabled,busy,reserved,started,missed,wrong>>
Off == /\ enabled /\ enabled' = FALSE
       /\ UNCHANGED <<busy,pending,preflight,reserved,started,missed,wrong>>
Ready == /\ preflight /\ ~busy /\ preflight' = FALSE
         /\ reserved' = (enabled \/ Design = "stale")
         /\ wrong' = (~enabled /\ Design = "stale")
         /\ UNCHANGED <<enabled,busy,pending,started,missed>>
Collision == /\ preflight /\ busy /\ preflight' = FALSE
             /\ pending' = (Design # "drop") /\ missed' = (Design = "drop")
             /\ UNCHANGED <<enabled,busy,reserved,started,wrong>>
Run == /\ reserved /\ (enabled \/ Design = "stale")
       /\ reserved' = FALSE /\ started' = TRUE /\ wrong' = ~enabled
       /\ UNCHANGED <<enabled,busy,pending,preflight,missed>>
Cancel == /\ reserved /\ ~enabled /\ reserved' = FALSE
          /\ UNCHANGED <<enabled,busy,pending,preflight,started,missed,wrong>>
Next == Manual \/ Active \/ Done \/ Retry \/ Off \/ Ready \/ Collision \/ Run \/ Cancel
Spec == Init /\ [][Next]_vars
NoMiss == ~missed
RespectOff == ~wrong
====
