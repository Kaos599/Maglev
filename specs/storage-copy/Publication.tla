--------------------------- MODULE Publication ---------------------------
CONSTANT Design
VARIABLES phase, grant, service, receipt, selected, saved, tracked, stale
vars == <<phase,grant,service,receipt,selected,saved,tracked,stale>>
Init == /\ phase = "transfer" /\ grant = TRUE /\ service = TRUE
        /\ receipt = "none" /\ selected = "A" /\ saved = FALSE /\ tracked = TRUE /\ stale = FALSE
Finish == /\ phase = "transfer" /\ phase' = "ready"
          /\ saved' = (Design = "early")
          /\ UNCHANGED <<grant,service,receipt,selected,tracked,stale>>
Claim == /\ phase = "ready" /\ phase' = "writing"
         /\ service' = (Design # "idle")
         /\ UNCHANGED <<grant,receipt,selected,saved,tracked,stale>>
Fail == /\ phase = "writing" /\ ~grant /\ phase' = "waiting" /\ service' = FALSE
        /\ UNCHANGED <<grant,receipt,selected,saved,tracked,stale>>
Retry == /\ phase = "waiting" /\ grant /\ phase' = "ready" /\ service' = TRUE
         /\ UNCHANGED <<grant,receipt,selected,saved,tracked,stale>>
Publish == /\ phase = "writing" /\ grant /\ phase' = "published"
           /\ receipt' = selected /\ service' = FALSE
           /\ UNCHANGED <<grant,selected,saved,tracked,stale>>
Notice == /\ phase = "published" /\ ~saved /\ saved' = TRUE
          /\ UNCHANGED <<phase,grant,service,receipt,selected,tracked,stale>>
Restart == /\ phase \in {"writing","published"}
           /\ phase' = IF phase = "writing" THEN "ready" ELSE phase
           /\ UNCHANGED <<grant,service,receipt,selected,saved,tracked,stale>>
Switch == /\ phase = "published" /\ selected = "A" /\ selected' = "B"
          /\ phase' = IF Design = "rebind" THEN "ready" ELSE phase
          /\ UNCHANGED <<grant,service,receipt,saved,tracked,stale>>
GroupClear == /\ tracked /\ (phase = "published" \/ (phase # "transfer" /\ Design = "group"))
              /\ tracked' = FALSE /\ UNCHANGED <<phase,grant,service,receipt,selected,saved,stale>>
Access == /\ grant' = ~grant /\ UNCHANGED <<phase,service,receipt,selected,saved,tracked,stale>>
Lookup == /\ phase = "writing" /\ ~stale /\ stale' = TRUE
          /\ UNCHANGED <<phase,grant,service,receipt,selected,saved,tracked>>
LateClaim == /\ stale /\ phase = "published" /\ stale' = FALSE
             /\ phase' = IF Design = "stale" THEN "ready" ELSE phase
             /\ UNCHANGED <<grant,service,receipt,selected,saved,tracked>>
Next == Lookup \/ LateClaim \/ Finish \/ Claim \/ Fail \/ Retry \/ Publish \/ Notice \/ Restart \/ Switch \/ GroupClear \/ Access
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish) /\ WF_vars(Claim) /\ WF_vars(Retry) /\ SF_vars(Publish)
Protected == phase = "writing" => service
Verified == saved => receipt # "none"
Retained == ~tracked => receipt # "none"
Stable == receipt # "none" => phase = "published"
Delivered == (<>[]grant) => <>(phase = "published")
==========================================================================
