---------------------- MODULE BrowserHttpAuth ----------------------
CONSTANTS
  Guarded,    \* TRUE: a challenge is refused while another origin's page still runs in the tab
  ClearKeeps, \* TRUE: clearing cookies ends the live sign-in and leaves the saved one alone
  ByTap       \* TRUE: a saved sign-in is sent only after the person taps it and confirms that it is them

\* mine: the challenge came from the address the prompt names. WebView gives only a host and a realm, so the app
\* cannot read this. Another origin's page on the same host (another port, plain http) can make it FALSE.
\* session: WebView holds an accepted sign-in in memory. cleared: cookies were cleared and nobody signed in since.
\* lost: a saved sign-in went away without the person removing it on its own page.
\* used: this answer is a saved one. yes: the person tapped it and confirmed that it is them.
VARIABLES phase, saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes
vars == <<phase, saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>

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
        /\ yes = FALSE

Challenge == /\ phase = "idle"
             /\ privateTab' \in BOOLEAN
             /\ https' \in BOOLEAN
             /\ retry' \in BOOLEAN
             /\ \E foreign \in BOOLEAN :
                  /\ phase' = IF Guarded /\ foreign THEN "refused" ELSE "waiting"
                  /\ mine' \in IF foreign THEN BOOLEAN ELSE {TRUE}
             /\ UNCHANGED <<saved, session, used, wrote, cleared, lost, yes>>
\* The site's own 401 page has replaced the other page, and the address is loaded again. CallbackOrder.tla checks
\* that this step always comes, whatever order WebView's callbacks arrive in.
AskAgain == /\ phase = "refused"
            /\ phase' = "waiting"
            /\ mine' = TRUE
            /\ retry' = FALSE
            /\ UNCHANGED <<saved, session, privateTab, https, used, wrote, cleared, lost, yes>>
CanReuse == saved /\ https
\* The box opens. The design that answers by itself sends a saved sign-in here instead, unless it was just refused.
Prompt == /\ phase = "waiting"
          /\ IF ~ByTap /\ CanReuse /\ ~privateTab /\ ~retry
             THEN phase' = "submitted" /\ used' = TRUE
             ELSE phase' = "prompt" /\ used' = FALSE
          /\ UNCHANGED <<saved, session, privateTab, https, retry, wrote, cleared, lost, mine, yes>>
Submit == /\ phase = "prompt"
          /\ phase' = "submitted"
          /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>
TapSaved == /\ phase = "prompt" /\ CanReuse
            /\ phase' = "unlocking"
            /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>
\* The tab may have moved on meanwhile (Cancel). Then there is no request left and nothing is sent.
Unlocked == /\ phase = "unlocking"
            /\ phase' = "submitted"
            /\ used' = TRUE
            /\ yes' = TRUE
            /\ UNCHANGED <<saved, session, privateTab, https, retry, wrote, cleared, lost, mine>>
\* The person closed the unlock. Nothing was sent and the box is still there.
NotUnlocked == /\ phase = "unlocking"
               /\ phase' = "prompt"
               /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>
\* A redirect on the same origin moves the wait to its target. The phase stays "submitted".
\* Clearing cookies meanwhile doesn't take back the person's choice to save.
Accept == /\ phase = "submitted"
          /\ wrote' \in IF privateTab \/ ~https \/ used THEN {FALSE} ELSE BOOLEAN
          /\ saved' = (saved \/ wrote')
          /\ session' = TRUE
          /\ cleared' = FALSE
          /\ phase' = "answered"
          /\ UNCHANGED <<privateTab, https, retry, used, lost, mine, yes>>
Cancel == /\ phase \in {"refused", "waiting", "prompt", "unlocking", "submitted"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<saved, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>
Finish == /\ phase \in {"cancelled", "answered"}
          /\ phase' = "idle"
          /\ used' = FALSE
          /\ wrote' = FALSE
          /\ mine' = TRUE
          /\ yes' = FALSE
          /\ UNCHANGED <<saved, session, privateTab, https, retry, cleared, lost>>
\* Edit or delete on the Saved passwords page.
Manage == /\ phase = "idle" /\ saved
          /\ saved' \in BOOLEAN
          /\ UNCHANGED <<phase, session, privateTab, https, retry, used, wrote, cleared, lost, mine, yes>>
\* Clear browsing data with cookies ticked.
Clear == /\ saved' = (saved /\ ClearKeeps)
         /\ lost' = (lost \/ (saved /\ ~ClearKeeps))
         /\ session' = FALSE
         /\ cleared' = TRUE
         /\ UNCHANGED <<phase, privateTab, https, retry, used, wrote, mine, yes>>
Next == Challenge \/ AskAgain \/ Prompt \/ Submit \/ TapSaved \/ Unlocked \/ NotUnlocked \/ Accept \/ Cancel \/ Finish \/ Manage \/ Clear
Spec == Init /\ [][Next]_vars

Isolated == /\ (privateTab \/ ~https) => ~wrote
            /\ ~https => ~used
Tapped == used => yes
\* Nothing is filled in or asked for on behalf of an address that did not ask.
Owned == (used \/ phase \in {"prompt", "unlocking", "submitted"}) => mine
Kept == ~lost
SignedOut == cleared => ~session
Once == /\ wrote => (phase = "answered" /\ ~used)
        /\ used => phase \in {"submitted", "answered", "cancelled"}
=====================================================================
