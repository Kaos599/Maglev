---------------------- MODULE BrowserHttpAuth ----------------------
CONSTANTS
  Guarded,    \* TRUE: a challenge is refused while another origin's page still runs in the tab
  ClearKeeps  \* TRUE: clearing cookies ends the live sign-in and leaves the saved one alone

\* mine: the challenge came from the address the prompt names. WebView gives only a host and a realm, so the app
\* cannot read this. Another origin's page on the same host (another port, plain http) can make it FALSE.
\* session: WebView holds an accepted sign-in in memory. cleared: cookies were cleared and nobody signed in since.
\* lost: a saved sign-in went away without the person removing it on its own page.
VARIABLES phase, saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine
vars == <<phase, saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine>>

Init == /\ phase = "idle"
        /\ saved = FALSE
        /\ session = FALSE
        /\ privateTab = FALSE
        /\ https = FALSE
        /\ retry = FALSE
        /\ used = FALSE
        /\ wrote = FALSE
        /\ cleared = FALSE
        /\ lost = FALSE
        /\ mine = TRUE

Challenge == /\ phase = "idle"
             /\ privateTab' \in BOOLEAN
             /\ https' \in BOOLEAN
             /\ retry' \in BOOLEAN
             /\ \E foreign \in BOOLEAN :
                  /\ phase' = IF Guarded /\ foreign THEN "refused" ELSE "waiting"
                  /\ mine' \in IF foreign THEN BOOLEAN ELSE {TRUE}
             /\ UNCHANGED <<saved, session, used, wrote, cleared, lost>>
\* The site's own 401 page has replaced the other page, and the address is loaded again. CallbackOrder.tla checks
\* that this step always comes, whatever order WebView's callbacks arrive in.
AskAgain == /\ phase = "refused"
            /\ phase' = "waiting"
            /\ mine' = TRUE
            /\ retry' = FALSE
            /\ UNCHANGED <<saved, session, privateTab, https, used, wrote, cleared, lost>>
CanReuse == saved /\ ~privateTab /\ https /\ ~retry
Lookup == /\ phase = "waiting"
          /\ used' = CanReuse
          /\ phase' = IF CanReuse THEN "answered" ELSE "prompt"
          /\ session' = (session \/ CanReuse)
          /\ cleared' = (cleared /\ ~CanReuse)
          /\ UNCHANGED <<saved, privateTab, https, retry, wrote, lost, mine>>
Submit == /\ phase = "prompt"
          /\ phase' = "submitted"
          /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine>>
\* A redirect on the same origin moves the wait to its target. The phase stays "submitted".
\* Clearing cookies meanwhile doesn't take back the person's choice to save.
Accept == /\ phase = "submitted"
          /\ wrote' \in IF privateTab \/ ~https THEN {FALSE} ELSE BOOLEAN
          /\ saved' = (saved \/ wrote')
          /\ session' = TRUE
          /\ cleared' = FALSE
          /\ phase' = "answered"
          /\ UNCHANGED <<privateTab, https, retry, used, lost, mine>>
Cancel == /\ phase \in {"refused", "waiting", "prompt", "submitted"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine>>
Finish == /\ phase \in {"cancelled", "answered"}
          /\ phase' = "idle"
          /\ used' = FALSE
          /\ wrote' = FALSE
          /\ mine' = TRUE
          /\ UNCHANGED <<saved, session, privateTab, https, retry, cleared, lost>>
\* Edit or remove on the Saved sign-ins page.
Manage == /\ phase = "idle" /\ saved
          /\ saved' \in BOOLEAN
          /\ UNCHANGED <<phase, session, privateTab, https, retry, used, wrote, cleared, lost, mine>>
\* Clear browsing data with cookies ticked.
Clear == /\ saved' = (saved /\ ClearKeeps)
         /\ lost' = (lost \/ (saved /\ ~ClearKeeps))
         /\ session' = FALSE
         /\ cleared' = TRUE
         /\ UNCHANGED <<phase, privateTab, https, retry, used, wrote, mine>>
Next == Challenge \/ AskAgain \/ Lookup \/ Submit \/ Accept \/ Cancel \/ Finish \/ Manage \/ Clear
Spec == Init /\ [][Next]_vars

Isolated == (privateTab \/ ~https) => ~(used \/ wrote)
Reprompt == retry => ~used
\* Nothing is filled in or asked for on behalf of an address that did not ask.
Owned == (used \/ phase \in {"prompt", "submitted"}) => mine
Kept == ~lost
SignedOut == cleared => ~session
Once == (used \/ wrote) => (phase = "answered" /\ ~(used /\ wrote))
=====================================================================
