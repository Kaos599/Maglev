-------------------------- MODULE AllFilesAsk --------------------------
EXTENDS Naturals, Sequences
CONSTANT Design
\* Maglev does not go ahead without Android's access to all files. Other apps hand things over, numbered in order.
VARIABLES
  access,  \* what Android answers: "off", "on", or "unavailable" where nobody can give the access
  page,    \* TRUE when the phone has a settings page with the switch; Maglev learns that only by opening it
  app,     \* "closed" (no process), "back" or "front"
  seen,    \* the answer the screen goes by: "unknown" until this process has asked Android
  setup,   \* setup is done; on disk
  flag,    \* on disk, only in the design that saves the answer
  given,   \* how many things were handed over
  slot,    \* 0, or the one handed over while the access was on and not opened yet; on disk
  queue,   \* what waits for the access, in order; on disk
  opened,  \* what has been shown
  told,    \* what the person was told there is no room for
  out,     \* 0, or the one of the queue handed out last; in memory
  busy     \* a page for one of them: "no", "opening" (handed out, nothing on the screen yet) or "open"
vars == <<access, page, app, seen, setup, flag, given, slot, queue, opened, told, out, busy>>
rest == <<given, slot, queue, opened, told, out, busy>>

Most == 3    \* things handed over in one behaviour
Room == 2    \* what the queue holds
Range(s) == {s[i] : i \in 1..Len(s)}

TypeOK == /\ access \in {"off", "on", "unavailable"} /\ page \in BOOLEAN /\ app \in {"closed", "back", "front"}
          /\ seen \in {"unknown", "off", "on", "unavailable"} /\ setup \in BOOLEAN /\ flag \in BOOLEAN
          /\ given \in 0..Most /\ slot \in 0..Most /\ Range(queue) \subseteq 1..Most
          /\ opened \subseteq 1..Most /\ told \subseteq 1..Most
          /\ out \in 0..Most /\ busy \in {"no", "opening", "open"}

\* A new install, or an update over a version that never asked.
Init == /\ access \in {"off", "on", "unavailable"} /\ page \in BOOLEAN /\ setup \in BOOLEAN
        /\ app = "closed" /\ seen = "unknown" /\ flag = FALSE
        /\ given = 0 /\ slot = 0 /\ queue = <<>> /\ opened = {} /\ told = {} /\ out = 0 /\ busy = "no"

Locks == seen = "off" \/ (Design = "lockall" /\ seen = "unavailable")
Shown == IF app # "front" \/ seen = "unknown" THEN "nothing"
         ELSE IF ~setup THEN "setup" ELSE IF Locks THEN "question" ELSE "app"

\* The process ends: what was only in memory is gone, and so is the page that was open or about to open.
Ends == /\ app' = "closed" /\ seen' = "unknown" /\ busy' = "no" /\ out' = 0
        /\ queue' = IF Design = "memory" THEN <<>> ELSE queue

Open == /\ app # "front" /\ app' = "front" /\ UNCHANGED <<access, page, seen, setup, flag, rest>>
Leave == /\ app = "front" /\ app' = "back" /\ UNCHANGED <<access, page, seen, setup, flag, rest>>
Die == /\ app # "closed" /\ Ends /\ UNCHANGED <<access, page, setup, flag, given, slot, opened, told>>
\* Android ends the app when the access is taken away, and leaves it running when the access is given.
Revoke == /\ access = "on" /\ access' = "off" /\ Ends /\ UNCHANGED <<page, setup, flag, given, slot, opened, told>>
Grant == /\ access = "off" /\ page /\ access' = "on" /\ UNCHANGED <<page, app, seen, setup, flag, rest>>
\* "Open settings" on a phone that has no such page: that is remembered, and Android is asked again at once.
NoPage == /\ app = "front" /\ seen = "off" /\ access = "off" /\ ~page
          /\ access' = "unavailable" /\ seen' = "unavailable" /\ UNCHANGED <<page, app, setup, flag, rest>>
\* Finished or skipped. Skipping doesn't need the access.
EndSetup == /\ Shown = "setup" /\ setup' = TRUE /\ UNCHANGED <<access, page, app, seen, flag, rest>>

Carried == IF slot = 0 \/ Design = "stays" THEN queue ELSE Append(queue, slot)
Left == IF Design = "stays" THEN slot ELSE 0

\* Another app hands something over while the question stands. It brings Maglev to the front.
HandOver == /\ access = "off" /\ given < Most /\ given' = given + 1 /\ app' = "front" /\ slot' = Left
            /\ IF Design = "oneplace" THEN queue' = <<given + 1>> /\ told' = told
               ELSE IF Len(Carried) < Room THEN queue' = Append(Carried, given + 1) /\ told' = told
               ELSE queue' = Carried /\ told' = told \cup {given + 1}
            /\ UNCHANGED <<access, page, seen, setup, flag, opened, out, busy>>
\* Handed over while the access is on. It takes the slot, and Maglev may not get to open it at once.
Share == /\ access = "on" /\ slot = 0 /\ given < Most /\ given' = given + 1 /\ slot' = given + 1
         /\ UNCHANGED <<access, page, app, seen, setup, flag, queue, opened, told, out, busy>>
\* Maglev runs with the access off: what is still in the slot joins the queue, where no time limit applies.
Carry == /\ app = "front" /\ seen = "off" /\ access = "off" /\ slot # 0 /\ Design # "stays"
         /\ queue' = Carried /\ slot' = 0 /\ UNCHANGED <<access, page, app, seen, setup, flag, given, opened, told, out, busy>>
\* The rejected designs' time limit, on what waits for the access.
TenMinutes == \/ /\ Design = "limit" /\ queue # <<>> /\ queue' = Tail(queue)
                 /\ UNCHANGED <<access, page, app, seen, setup, flag, given, slot, opened, told, out, busy>>
              \/ /\ Design = "stays" /\ slot # 0 /\ access = "off" /\ slot' = 0
                 /\ UNCHANGED <<access, page, app, seen, setup, flag, given, queue, opened, told, out, busy>>

Answer == IF Design = "flag" /\ flag THEN "on" ELSE access
\* Before the first frame, and each time the person is back in Maglev.
Read == /\ app = "front" /\ seen # Answer /\ (Design = "once" => seen = "unknown")
        /\ seen' = Answer /\ flag' = (flag \/ (Design = "flag" /\ access = "on"))
        /\ UNCHANGED <<access, page, app, setup, rest>>
\* A page handed out before it comes up first: the app opens them in turn.
OpenSlot == /\ Shown = "app" /\ access # "off" /\ slot # 0 /\ busy # "opening" /\ opened' = opened \cup {slot} /\ slot' = 0 /\ busy' = "open"
            /\ UNCHANGED <<access, page, app, seen, setup, flag, given, queue, told, out>>
\* The queue without the one that was shown. A design that takes it off at once has nothing left to take off here.
Waits == IF queue # <<>> /\ out # 0 /\ Head(queue) = out THEN Tail(queue) ELSE queue
\* Transfers is in front: the page of the one before was there and is closed, so that one goes. The next one is handed
\* out and stays first in the queue. Android is asked at the take itself.
Take == /\ Shown = "app" /\ access # "off" /\ busy = "no" /\ slot = 0 /\ queue # <<>>
        /\ IF Waits = <<>> THEN queue' = <<>> /\ out' = 0 /\ busy' = "no"
           ELSE /\ queue' = IF Design = "early" THEN Tail(Waits) ELSE Waits
                /\ out' = Head(Waits) /\ busy' = "opening"
        /\ UNCHANGED <<access, page, app, seen, setup, flag, given, slot, opened, told>>
\* Its page is on the screen.
Shows == /\ app = "front" /\ busy = "opening" /\ busy' = "open" /\ opened' = opened \cup {out}
         /\ UNCHANGED <<access, page, app, seen, setup, flag, given, slot, queue, told, out>>
Back == /\ app = "front" /\ busy = "open" /\ busy' = "no"
        /\ UNCHANGED <<access, page, app, seen, setup, flag, given, slot, queue, opened, told, out>>

Work == Read \/ Carry \/ OpenSlot \/ Take \/ Shows \/ Back
Next == Open \/ Leave \/ Die \/ Revoke \/ Grant \/ NoPage \/ EndSetup \/ HandOver \/ Share \/ TenMinutes \/ Work
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NeverWithout == Shown = "app" => access # "off"
\* Everything handed over waits, has been shown, or the person was told.
AllKept == \A i \in 1..given : i \in Range(queue) \cup opened \cup told \cup {slot}
InOrder == \A i, j \in 1..Len(queue) : i < j => queue[i] < queue[j]
NobodyLockedOut == Shown = "question" => access # "unavailable"
OpensAfter == [][(busy' # "no" /\ busy = "no") => access # "off"]_vars
OpensByItself == (app = "front" /\ setup /\ access # "off") ~> (Shown = "app" \/ app # "front" \/ access = "off")
AllOpen == (Shown = "app" /\ queue # <<>>) ~> (queue = <<>> \/ Shown # "app")
=======================================================================
