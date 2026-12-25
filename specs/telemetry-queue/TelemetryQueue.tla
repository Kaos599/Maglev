--------------------------- MODULE TelemetryQueue ---------------------------
(* The list of downloads on its way from Kotlin to the screen. Kotlin asks the
   engine for the whole list after every change and hands it to the JavaScript
   thread, which may be busy for seconds. Each list that waits there keeps all
   its rows in memory, so 500 small files that start and finish one after the
   other once piled up some 280 MB. The rules: at most one list waits, the
   newest state always arrives, and the screen never goes back to an older
   one. *)
EXTENDS Naturals, Sequences

CONSTANTS
  Changes,    \* how often a download changes
  Asks,       \* how often JavaScript asks for the list itself (listTorrents)
  Stops,      \* how often the listener goes away and comes back (a reload)
  DESIGN      \* "oneAtATime" is the design built; the others were rejected

VARIABLES
  engine,     \* the newest state in the engine, counted up by each change
  asked,      \* a poll is asked for and has not run yet
  queue,      \* what waits for the JavaScript thread, first in first out
  sent,       \* the number of the last list handed over
  onWay,      \* the number of the list JavaScript has not taken yet, 0 for none
  owed,       \* a list was held back while another was on its way
  held,       \* sendsOldAfter only: the state in the list held back, 0 for none
  before,     \* lists up to this number were sent before the listener started
  listening,  \* JavaScript has a listener for the lists
  shown,      \* the state the screen shows
  older,      \* the screen once went back to an older state
  asks,       \* JavaScript's own questions so far
  stops       \* times the listener went away so far

vars == <<engine, asked, queue, sent, onWay, owed, held, before, listening, shown, older, asks, stops>>

\* A list has its number; the answer to JavaScript's own question has number 0.
Messages == [no : 0..(2 * Changes + Stops + 1), v : 0..Changes]

TypeOK ==
  /\ engine \in 0..Changes
  /\ asked \in BOOLEAN
  /\ \A i \in 1..Len(queue) : queue[i] \in Messages
  /\ sent \in 0..(2 * Changes + Stops + 1)
  /\ onWay \in 0..sent
  /\ owed \in BOOLEAN
  /\ held \in 0..Changes
  /\ before \in 0..sent
  /\ listening \in BOOLEAN
  /\ shown \in 0..Changes
  /\ older \in BOOLEAN
  /\ asks \in 0..Asks
  /\ stops \in 0..Stops

Init ==
  /\ engine = 0
  /\ asked = FALSE
  /\ queue = <<>>
  /\ sent = 0
  /\ onWay = 0
  /\ owed = FALSE
  /\ held = 0
  /\ before = 0
  /\ listening = TRUE
  /\ shown = 0
  /\ older = FALSE
  /\ asks = 0
  /\ stops = 0

\* A download starts, moves on or finishes, and a poll is asked for.
DownloadChanges ==
  /\ engine < Changes
  /\ engine' = engine + 1
  /\ asked' = TRUE
  /\ UNCHANGED <<queue, sent, onWay, owed, held, before, listening, shown, older, asks, stops>>

\* The poll reads the list and hands it over, or holds it back.
Poll ==
  /\ asked
  /\ asked' = FALSE
  /\ IF onWay = 0 \/ DESIGN = "unbounded"
     THEN /\ queue' = Append(queue, [no |-> sent + 1, v |-> engine])
          /\ sent' = sent + 1
          /\ onWay' = sent + 1
          /\ UNCHANGED <<owed, held>>
     ELSE /\ owed' = (DESIGN \notin {"dropsLast", "sendsOldAfter"})
          /\ held' = IF DESIGN = "sendsOldAfter" THEN engine ELSE held
          /\ UNCHANGED <<queue, sent, onWay>>
  /\ UNCHANGED <<engine, before, listening, shown, older, asks, stops>>

\* JavaScript reads the list itself, for example after Pause all.
JsAsks ==
  /\ listening
  /\ asks < Asks
  /\ asks' = asks + 1
  /\ queue' = Append(queue, [no |-> 0, v |-> engine])
  /\ UNCHANGED <<engine, asked, sent, onWay, owed, held, before, listening, shown, older, stops>>

\* The JavaScript thread gets to the next message. A list says by its number
\* that it was taken; with no listener it is dropped and nothing says so.
JsTakes ==
  /\ queue # <<>>
  /\ LET m == Head(queue)
         heard == m.no = 0 \/ listening
         taken == /\ m.no # 0
                  /\ listening
                  /\ onWay # 0
                  /\ m.no = onWay \/ DESIGN = "noNumber"
         old == taken /\ held # 0
     IN /\ shown' = IF heard THEN m.v ELSE shown
        /\ older' = (older \/ (heard /\ m.v < shown))
        /\ queue' = IF old THEN Append(Tail(queue), [no |-> sent + 1, v |-> held]) ELSE Tail(queue)
        /\ sent' = IF old THEN sent + 1 ELSE sent
        /\ onWay' = IF old THEN sent + 1 ELSE IF taken THEN 0 ELSE onWay
        /\ held' = IF old THEN 0 ELSE held
        \* Something was held back: read the list again instead of sending the old one.
        /\ asked' = (asked \/ (taken /\ owed))
        /\ owed' = (owed /\ ~taken)
  /\ UNCHANGED <<engine, before, listening, asks, stops>>

ListenerStops ==
  /\ listening
  /\ stops < Stops
  /\ stops' = stops + 1
  /\ listening' = FALSE
  /\ UNCHANGED <<engine, asked, queue, sent, onWay, owed, held, before, shown, older, asks>>

\* A new listener. A list sent before may have gone unheard, so it no longer
\* counts as on its way, and the list is read again.
ListenerStarts ==
  /\ ~listening
  /\ listening' = TRUE
  /\ IF DESIGN = "noReset"
     THEN UNCHANGED <<asked, onWay, owed, before>>
     ELSE /\ asked' = (asked \/ onWay # 0)
          /\ onWay' = 0
          /\ owed' = FALSE
          /\ before' = sent
  /\ UNCHANGED <<engine, queue, sent, held, shown, older, asks, stops>>

Next ==
  \/ DownloadChanges
  \/ Poll
  \/ JsAsks
  \/ JsTakes
  \/ ListenerStops
  \/ ListenerStarts

Spec == Init /\ [][Next]_vars

\* Rules: each one is an invariant, true in every state TLC can reach.

\* However slow the screen is, at most one list waits for it.
SentToThisListener(m) == m.no > before
OneOnTheWay == Len(SelectSeq(queue, SentToThisListener)) <= 1

\* When everything is taken and no poll is due, the screen shows the newest state.
NothingLost == (listening /\ queue = <<>> /\ ~asked) => shown = engine

\* The screen never goes back from a newer state to an older one.
NeverOlder == ~older
=============================================================================
