-------------------------- MODULE AllFilesAsk --------------------------
CONSTANT Design
\* Maglev does not go ahead without Android's access to all files. One link comes from another app while it is off.
VARIABLES
  access,  \* what Android answers: "off", "on", or "unavailable" where nobody can give the access
  page,    \* TRUE when the phone has a settings page with the switch; Maglev learns that only by opening it
  app,     \* "closed" (no process), "back" or "front"
  seen,    \* the answer the screen goes by: "unknown" until this process has asked Android
  setup,   \* setup is done; on disk
  link,    \* "none", "held" (handed over, waits for the access), "opened" or "lost"
  flag     \* on disk, only in the design that saves the answer
vars == <<access, page, app, seen, setup, link, flag>>

TypeOK == /\ access \in {"off", "on", "unavailable"} /\ page \in BOOLEAN /\ app \in {"closed", "back", "front"}
          /\ seen \in {"unknown", "off", "on", "unavailable"} /\ setup \in BOOLEAN
          /\ link \in {"none", "held", "opened", "lost"} /\ flag \in BOOLEAN

\* A new install, or an update over a version that never asked.
Init == /\ access \in {"off", "on", "unavailable"} /\ page \in BOOLEAN /\ setup \in BOOLEAN
        /\ app = "closed" /\ seen = "unknown" /\ link = "none" /\ flag = FALSE

Locks == seen = "off" \/ (Design = "lockall" /\ seen = "unavailable")
Shown == IF app # "front" \/ seen = "unknown" THEN "nothing"
         ELSE IF ~setup THEN "setup" ELSE IF Locks THEN "question" ELSE "app"
\* What is left of the link when the process ends.
Survives == IF Design = "memory" /\ link = "held" THEN "lost" ELSE link

Open == /\ app # "front" /\ app' = "front" /\ UNCHANGED <<access, page, seen, setup, link, flag>>
Leave == /\ app = "front" /\ app' = "back" /\ UNCHANGED <<access, page, seen, setup, link, flag>>
Die == /\ app # "closed" /\ app' = "closed" /\ seen' = "unknown" /\ link' = Survives
       /\ UNCHANGED <<access, page, setup, flag>>
\* Android ends the app when the access is taken away, and leaves it running when the access is given.
Revoke == /\ access = "on" /\ access' = "off" /\ app' = "closed" /\ seen' = "unknown" /\ link' = Survives
          /\ UNCHANGED <<page, setup, flag>>
Grant == /\ access = "off" /\ page /\ access' = "on" /\ UNCHANGED <<page, app, seen, setup, link, flag>>
\* "Open settings" on a phone that has no such page: that is remembered, and Android is asked again at once.
NoPage == /\ app = "front" /\ seen = "off" /\ access = "off" /\ ~page
          /\ access' = "unavailable" /\ seen' = "unavailable" /\ UNCHANGED <<page, app, setup, link, flag>>
\* Finished or skipped. Skipping doesn't need the access.
EndSetup == /\ Shown = "setup" /\ setup' = TRUE /\ UNCHANGED <<access, page, app, seen, link, flag>>

\* Another app hands a link over, which brings Maglev to the front.
HandOver == /\ access = "off" /\ link = "none" /\ link' = "held" /\ app' = "front"
            /\ UNCHANGED <<access, page, seen, setup, flag>>
TenMinutes == /\ Design = "limit" /\ link = "held" /\ link' = "lost"
              /\ UNCHANGED <<access, page, app, seen, setup, flag>>

Answer == IF Design = "flag" /\ flag THEN "on" ELSE access
\* Before the first frame, and each time the person is back in Maglev.
Read == /\ app = "front" /\ seen # Answer /\ (Design = "once" => seen = "unknown")
        /\ seen' = Answer /\ flag' = (flag \/ (Design = "flag" /\ access = "on"))
        /\ UNCHANGED <<access, page, app, setup, link>>
OpenLink == /\ Shown = "app" /\ link = "held" /\ link' = "opened"
            /\ UNCHANGED <<access, page, app, seen, setup, flag>>

Work == Read \/ OpenLink
Next == Open \/ Leave \/ Die \/ Revoke \/ Grant \/ NoPage \/ EndSetup \/ HandOver \/ TenMinutes \/ Work
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NeverWithout == Shown = "app" => access # "off"
LinkKept == link # "lost"
NobodyLockedOut == Shown = "question" => access # "unavailable"
OpensAfter == [][(link = "held" /\ link' = "opened") => access # "off"]_vars
OpensByItself == (app = "front" /\ setup /\ access # "off") ~> (Shown = "app" \/ app # "front" \/ access = "off")
LinkOpens == (Shown = "app" /\ link = "held") ~> (link = "opened" \/ Shown # "app")
=======================================================================
