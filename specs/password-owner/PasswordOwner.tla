--------------------------- MODULE PasswordOwner ---------------------------
(* Who fills in and saves the sign-ins on a page of Maglev's browser: the
   phone's password app or Maglev. The person can pick one at any time, and the
   phone's app can be set or removed in Android's settings while Maglev runs.
   The rule worth checking: the two never ask on the same page. *)

CONSTANTS
  SwitchesNow,   \* TRUE: Maglev follows a pick at once, while the page keeps what it told Android until the next load
  ClosesOpen,    \* TRUE: a pick that changes who is in charge closes the requests still open on the page
  KeepsDefault   \* TRUE: the first page load saves the default as if the person had picked it

VARIABLES
  choice,      \* what Maglev has saved: "none", "phone" or "maglev"
  picked,      \* what the person really picked last (Maglev has no such value; it is here to check `choice`)
  phoneApp,    \* the phone has a password app set
  page,        \* who is in charge of the page on screen; "none" before the first one
  promised,    \* who should have been in charge of it, by the person's pick and the phone when it started to load
  phoneAsks,   \* the phone's app has something open for this page
  maglevAsks,  \* Maglev has something open for this page
  justPicked   \* the last thing that happened was a pick that changes who is in charge

vars == <<choice, picked, phoneApp, page, promised, phoneAsks, maglevAsks, justPicked>>

Apps == {"phone", "maglev"}
ByPhone(app) == IF app THEN "phone" ELSE "maglev"
Owner == IF choice # "none" THEN choice ELSE ByPhone(phoneApp)

TypeOK ==
  /\ choice \in Apps \cup {"none"}
  /\ picked \in Apps \cup {"none"}
  /\ page \in Apps \cup {"none"}
  /\ promised \in Apps \cup {"none"}
  /\ phoneApp \in BOOLEAN
  /\ phoneAsks \in BOOLEAN
  /\ maglevAsks \in BOOLEAN
  /\ justPicked \in BOOLEAN

Init ==
  /\ choice = "none"
  /\ picked = "none"
  /\ phoneApp \in BOOLEAN
  /\ page = "none"
  /\ promised = "none"
  /\ phoneAsks = FALSE
  /\ maglevAsks = FALSE
  /\ justPicked = FALSE

\* The person picks an app on the Passwords page. The page on screen keeps the app it was loaded with.
YouPick(c) ==
  /\ c # choice
  /\ choice' = c
  /\ picked' = c
  /\ justPicked' = (page # "none" /\ c # page)
  /\ phoneAsks' = (phoneAsks /\ ~(ClosesOpen /\ c # page))
  /\ maglevAsks' = (maglevAsks /\ ~(ClosesOpen /\ c # page))
  /\ UNCHANGED <<phoneApp, page, promised>>

\* Android's settings: a password app is set or removed. Maglev isn't told.
PhoneAppChanges ==
  /\ phoneApp' = ~phoneApp
  /\ phoneAsks' = (phoneAsks /\ ~phoneApp)
  /\ justPicked' = FALSE
  /\ UNCHANGED <<choice, picked, page, promised, maglevAsks>>

\* A page starts to load. Whatever was open belonged to the page before it.
PageStarts ==
  /\ page' = Owner
  /\ promised' = IF picked # "none" THEN picked ELSE ByPhone(phoneApp)
  /\ choice' = IF KeepsDefault THEN Owner ELSE choice
  /\ phoneAsks' = FALSE
  /\ maglevAsks' = FALSE
  /\ justPicked' = FALSE
  /\ UNCHANGED <<picked, phoneApp>>

\* The person taps a sign-in box. Android's app gets the page only if the page was loaded with it in charge.
YouTapABox ==
  /\ page # "none"
  /\ phoneAsks' = (phoneAsks \/ (page = "phone" /\ phoneApp))
  /\ maglevAsks' = (maglevAsks \/ (IF SwitchesNow THEN Owner ELSE page) = "maglev")
  /\ justPicked' = FALSE
  /\ UNCHANGED <<choice, picked, phoneApp, page, promised>>

YouFinish ==
  /\ phoneAsks \/ maglevAsks
  /\ phoneAsks' = FALSE
  /\ maglevAsks' = FALSE
  /\ justPicked' = FALSE
  /\ UNCHANGED <<choice, picked, phoneApp, page, promised>>

Next ==
  \/ \E c \in Apps : YouPick(c)
  \/ PhoneAppChanges
  \/ PageStarts
  \/ YouTapABox
  \/ YouFinish

Spec == Init /\ [][Next]_vars

\* The phone's app and Maglev never both ask.
OneAsks == ~(phoneAsks /\ maglevAsks)

\* A pick that changes who is in charge leaves nothing open.
NothingLeftOpen == justPicked => ~phoneAsks /\ ~maglevAsks

\* A page is in the hands of the app the person picked, or, until they pick, the one the phone's settings call for.
AsPromised == page = promised
=============================================================================
