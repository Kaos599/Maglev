---------------------- MODULE BrowserHttpAuth ----------------------
CONSTANT Guarded  \* TRUE: a challenge is refused while another origin's page still runs in the tab

\* mine: the challenge came from the address the prompt names. WebView gives only a host and a realm, so the app
\* cannot read this. Another origin's page on the same host (another port, plain http) can make it FALSE.
VARIABLES phase, saved, privateTab, https, retry, used, wrote, cleared, mine
vars == <<phase, saved, privateTab, https, retry, used, wrote, cleared, mine>>

Init == /\ phase = "idle"
        /\ saved = FALSE
        /\ privateTab = FALSE
        /\ https = FALSE
        /\ retry = FALSE
        /\ used = FALSE
        /\ wrote = FALSE
        /\ cleared = FALSE
        /\ mine = TRUE

Challenge == /\ phase = "idle"
             /\ privateTab' \in BOOLEAN
             /\ https' \in BOOLEAN
             /\ retry' \in BOOLEAN
             /\ \E foreign \in BOOLEAN :
                  /\ phase' = IF Guarded /\ foreign THEN "refused" ELSE "waiting"
                  /\ mine' \in IF foreign THEN BOOLEAN ELSE {TRUE}
             /\ UNCHANGED <<saved, used, wrote, cleared>>
\* The site's own 401 page has replaced the other page, and the address is loaded again.
AskAgain == /\ phase = "refused"
            /\ phase' = "waiting"
            /\ mine' = TRUE
            /\ retry' = FALSE
            /\ UNCHANGED <<saved, privateTab, https, used, wrote, cleared>>
CanReuse == saved /\ ~privateTab /\ https /\ ~retry
Lookup == /\ phase = "waiting"
          /\ used' = CanReuse
          /\ phase' = IF CanReuse THEN "answered" ELSE "prompt"
          /\ UNCHANGED <<saved, privateTab, https, retry, wrote, cleared, mine>>
Submit == /\ phase = "prompt"
          /\ phase' = "submitted"
          /\ cleared' = FALSE
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote, mine>>
\* A redirect on the same origin moves the wait to its target. The phase stays "submitted".
Accept == /\ phase = "submitted"
          /\ wrote' \in IF privateTab \/ ~https \/ cleared THEN {FALSE} ELSE BOOLEAN
          /\ saved' = (saved \/ wrote')
          /\ phase' = "answered"
          /\ UNCHANGED <<privateTab, https, retry, used, cleared, mine>>
Cancel == /\ phase \in {"refused", "waiting", "prompt", "submitted"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<saved, privateTab, https, retry, used, wrote, cleared, mine>>
Finish == /\ phase \in {"cancelled", "answered"}
          /\ phase' = "idle"
          /\ cleared' = FALSE
          /\ used' = FALSE
          /\ wrote' = FALSE
          /\ mine' = TRUE
          /\ UNCHANGED <<saved, privateTab, https, retry>>
Manage == /\ phase = "idle" /\ saved
          /\ saved' \in BOOLEAN
          /\ UNCHANGED <<phase, privateTab, https, retry, used, wrote, cleared, mine>>
Clear == /\ saved' = FALSE
         /\ cleared' = TRUE
         /\ used' = FALSE
         /\ wrote' = FALSE
         /\ UNCHANGED <<phase, privateTab, https, retry, mine>>
Next == Challenge \/ AskAgain \/ Lookup \/ Submit \/ Accept \/ Cancel \/ Finish \/ Manage \/ Clear
Spec == Init /\ [][Next]_vars

Isolated == (privateTab \/ ~https) => ~(used \/ wrote)
Reprompt == retry => ~used
\* Nothing is filled in or asked for on behalf of an address that did not ask.
Owned == (used \/ phase \in {"prompt", "submitted"}) => mine
Forgotten == cleared => ~(saved \/ used \/ wrote)
Once == (used \/ wrote) => (phase = "answered" /\ ~(used /\ wrote))
=====================================================================
