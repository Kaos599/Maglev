---------------------- MODULE BrowserHttpAuth ----------------------
VARIABLES phase, saved, privateTab, https, retry, used, wrote, cleared
vars == <<phase, saved, privateTab, https, retry, used, wrote, cleared>>

Init == /\ phase = "idle"
        /\ saved = FALSE
        /\ privateTab = FALSE
        /\ https = FALSE
        /\ retry = FALSE
        /\ used = FALSE
        /\ wrote = FALSE
        /\ cleared = FALSE

Challenge == /\ phase = "idle"
             /\ privateTab' \in BOOLEAN
             /\ https' \in BOOLEAN
             /\ retry' \in BOOLEAN
             /\ phase' = "waiting"
             /\ UNCHANGED <<saved, used, wrote, cleared>>
CanReuse == saved /\ ~privateTab /\ https /\ ~retry
Lookup == /\ phase = "waiting"
          /\ used' = CanReuse
          /\ phase' = IF CanReuse THEN "answered" ELSE "prompt"
          /\ UNCHANGED <<saved, privateTab, https, retry, wrote, cleared>>
Submit == /\ phase = "prompt"
          /\ phase' = "submitted"
          /\ cleared' = FALSE
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote>>
Accept == /\ phase = "submitted"
          /\ wrote' \in IF privateTab \/ ~https \/ cleared THEN {FALSE} ELSE BOOLEAN
          /\ saved' = (saved \/ wrote')
          /\ phase' = "answered"
          /\ UNCHANGED <<privateTab, https, retry, used, cleared>>
Cancel == /\ phase \in {"waiting", "prompt", "submitted"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote, cleared>>
Finish == /\ phase \in {"cancelled", "answered"}
          /\ phase' = "idle"
          /\ cleared' = FALSE
          /\ used' = FALSE
          /\ wrote' = FALSE
          /\ UNCHANGED <<saved, privateTab, https, retry>>
Manage == /\ phase = "idle" /\ saved
          /\ saved' \in BOOLEAN
          /\ UNCHANGED <<phase, privateTab, https, retry, used, wrote, cleared>>
Clear == /\ saved' = FALSE
         /\ cleared' = TRUE
         /\ used' = FALSE
         /\ wrote' = FALSE
         /\ UNCHANGED <<phase, privateTab, https, retry>>
Next == Challenge \/ Lookup \/ Submit \/ Accept \/ Cancel \/ Finish \/ Manage \/ Clear
Spec == Init /\ [][Next]_vars

Isolated == (privateTab \/ ~https) => ~(used \/ wrote)
Reprompt == retry => ~used
Forgotten == cleared => ~(saved \/ used \/ wrote)
Once == (used \/ wrote) => (phase = "answered" /\ ~(used /\ wrote))
=====================================================================
