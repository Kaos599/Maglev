---- MODULE ListOpportunity ----
EXTENDS Naturals
CONSTANT Design

\* One due foreground visit. A manual result already on screen can be a
\* failure. Only successes during this visit count toward the daily work.
Rows == {"sources", "filters"}
VARIABLES phase, covered, started, active, enabled, gate, visible, stale, sibling
vars == <<phase, covered, started, active, enabled, gate, visible, stale, sibling>>

Init == /\ phase = "waiting" /\ covered = {} /\ started = {}
        /\ active = TRUE /\ enabled = TRUE /\ gate = FALSE /\ visible = Rows /\ stale = FALSE /\ sibling = FALSE
Valid == active /\ enabled
Missing == IF Design = "repeat" THEN Rows ELSE Rows \ covered

ManualSuccess == /\ phase = "waiting"
                 /\ \E r \in Rows \ covered : covered' = covered \cup {r}
                 /\ UNCHANGED <<phase,started,active,enabled,gate,visible,stale,sibling>>
Reserve == /\ phase = "waiting" /\ Valid
           /\ phase' = IF Missing = {} THEN "end" ELSE "reserved"
           /\ gate' = (Missing = {})
           /\ UNCHANGED <<covered,started,active,enabled,visible,stale,sibling>>
Leave == /\ active /\ active' = FALSE
         /\ UNCHANGED <<phase,covered,started,enabled,gate,visible,stale,sibling>>
Off == /\ enabled /\ enabled' = FALSE
       /\ UNCHANGED <<phase,covered,started,active,gate,visible,stale,sibling>>

\* The second network read can fail or return after the visit has ended.
Cancel == /\ phase \in {"reserved","filters"}
          /\ phase' = "end"
          /\ gate' = (gate \/ Design = "charge")
          /\ visible' = IF Design = "erase" THEN {} ELSE visible
          /\ UNCHANGED <<covered,started,active,enabled,stale,sibling>>
Begin == /\ phase = "reserved"
         /\ enabled /\ (active \/ Design = "late")
         /\ IF "sources" \in Missing
               THEN /\ phase' = "fetch" /\ started' = {"sources"} /\ sibling' = TRUE
               ELSE /\ phase' = "end" /\ started' = {"filters"} /\ sibling' = FALSE
         /\ stale' = ~Valid /\ gate' = (started' \cup covered = Rows)
         /\ UNCHANGED <<covered,active,enabled,visible>>
\* The first failed response cancels the other request. It still owns its slot.
FirstReply == /\ phase = "fetch"
              /\ phase' = IF Design = "release" THEN "filters" ELSE "drain"
              /\ UNCHANGED <<covered,started,active,enabled,gate,visible,stale,sibling>>
Settled == /\ phase = "drain" /\ sibling' = FALSE
           /\ phase' = IF "filters" \in Missing THEN "filters" ELSE "end"
           /\ UNCHANGED <<covered,started,active,enabled,gate,visible,stale>>
StartFilters == /\ phase = "filters" /\ active /\ (enabled \/ Design = "ignoreOff")
                /\ started' = started \cup {"filters"} /\ phase' = "end" /\ gate' = TRUE
                /\ stale' = (stale \/ ~Valid)
                /\ UNCHANGED <<covered,active,enabled,visible,sibling>>

Next == ManualSuccess \/ Reserve \/ Leave \/ Off \/ Cancel \/ Begin \/ FirstReply \/ Settled \/ StartFilters
Spec == Init /\ [][Next]_vars
OwnBothRequests == sibling => phase \in {"fetch","drain"}
NoRepeat == covered \cap started = {}
CurrentVisit == ~stale
GateEarned == gate => (started \cup covered = Rows)
KeepResults == Rows \ started \subseteq visible
====
