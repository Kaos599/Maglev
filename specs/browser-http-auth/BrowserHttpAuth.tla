---------------------- MODULE BrowserHttpAuth ----------------------
VARIABLES phase, saved, privateTab, https, retry, used, wrote
vars == <<phase, saved, privateTab, https, retry, used, wrote>>

Init == /\ phase = "idle"
        /\ saved = FALSE
        /\ privateTab = FALSE
        /\ https = FALSE
        /\ retry = FALSE
        /\ used = FALSE
        /\ wrote = FALSE

Challenge == /\ phase = "idle"
             /\ privateTab' \in BOOLEAN
             /\ https' \in BOOLEAN
             /\ retry' \in BOOLEAN
             /\ phase' = "waiting"
             /\ UNCHANGED <<saved, used, wrote>>
CanReuse == saved /\ ~privateTab /\ https /\ ~retry
Lookup == /\ phase = "waiting"
          /\ used' = CanReuse
          /\ phase' = IF CanReuse THEN "answered" ELSE "prompt"
          /\ UNCHANGED <<saved, privateTab, https, retry, wrote>>
Submit == /\ phase = "prompt"
          /\ phase' = "submitted"
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote>>
Accept == /\ phase = "submitted"
          /\ wrote' \in IF privateTab \/ ~https THEN {FALSE} ELSE BOOLEAN
          /\ saved' = (saved \/ wrote')
          /\ phase' = "answered"
          /\ UNCHANGED <<privateTab, https, retry, used>>
Cancel == /\ phase \in {"waiting", "prompt", "submitted"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote>>
Finish == /\ phase \in {"cancelled", "answered"}
          /\ phase' = "idle"
          /\ used' = FALSE
          /\ wrote' = FALSE
          /\ UNCHANGED <<saved, privateTab, https, retry>>
Manage == /\ phase = "idle" /\ saved
          /\ saved' \in BOOLEAN
          /\ UNCHANGED <<phase, privateTab, https, retry, used, wrote>>
Next == Challenge \/ Lookup \/ Submit \/ Accept \/ Cancel \/ Finish \/ Manage
Spec == Init /\ [][Next]_vars

Isolated == (privateTab \/ ~https) => ~(used \/ wrote)
Reprompt == retry => ~used
Once == (used \/ wrote) => (phase = "answered" /\ ~(used /\ wrote))
=====================================================================
