--------------------------- MODULE ClosingScreen ---------------------------
(* A link another app hands over in the moment an add screen closes itself.

   You press Start, the add runs, and then the screen asks to be closed. The
   router puts everything it is asked into one line and does it in order, a
   moment later. A link of the same kind reuses the open add screen; a link of
   another kind goes on top of it. So a close asked right behind a link takes
   that link's screen away, and nobody sees the link.

   DESIGN picks how the screen closes:
     "atOnce"     it asks as soon as its add has ended, if it still shows the
                  link it added. A link that waits in the line is not seen.
     "afterLink"  while a link waits in the line it waits too, then looks again.
                  With another screen on top only the finished one is removed.
                  This is what the code does (utils/useLeaveScreen.ts).       *)

EXTENDS Naturals, Sequences

CONSTANTS
  First,   \* the link the add screen is open for at the start
  Same,    \* links that open the same screen
  Other,   \* links that open another screen
  DESIGN   \* how the screen closes (see above)

None == "none"

VARIABLES
  shows,   \* the link the add screen is open for, or None when there is no add screen
  over,    \* the link of the other screen on top of it, or None
  line,    \* what the router was asked and has not done yet, oldest first
  adding,  \* links whose add runs
  done,    \* links you pressed Start for
  newest   \* the link handed over last, or None

vars == <<shows, over, line, adding, done, newest>>

Links == Same \cup Other
Open(l) == [do |-> "open", link |-> l]
Close == [do |-> "close", link |-> None]          \* back to Transfers
CloseOwn == [do |-> "closeOwn", link |-> None]    \* only the add screen, from under the other one
LinkWaits == \E i \in 1..Len(line) : line[i].do = "open"

TypeOK ==
  /\ shows \in Same \cup {First, None}
  /\ over \in Other \cup {None}
  /\ line \in Seq({Open(l) : l \in Links} \cup {Close, CloseOwn})
  /\ adding \subseteq Links \cup {First}
  /\ done \subseteq Links \cup {First}
  /\ newest \in Links \cup {None}

Init ==
  /\ shows = First /\ over = None /\ line = <<>>
  /\ adding = {} /\ done = {} /\ newest = None

(* You press Start on the add screen. *)
YouPressStart ==
  /\ shows # None /\ over = None /\ shows \notin done
  /\ adding' = adding \cup {shows}
  /\ done' = done \cup {shows}
  /\ UNCHANGED <<shows, over, line, newest>>

(* You share a link into Maglev from another app: one that isn't on screen, on its way there or started already. *)
AnotherAppSendsLink(l) ==
  /\ l # newest /\ l \notin done /\ l # shows /\ l # over
  /\ \A i \in 1..Len(line) : line[i].link # l
  /\ line' = Append(line, Open(l))
  /\ newest' = l
  /\ UNCHANGED <<shows, over, adding, done>>

(* The add of `l` has ended and its button has settled: the screen decides whether to close. *)
AddEnds(l) ==
  /\ l \in adding
  /\ DESIGN = "afterLink" => ~LinkWaits
  /\ adding' = adding \ {l}
  /\ line' = IF shows # l THEN line
             ELSE IF DESIGN = "afterLink" /\ over # None THEN Append(line, CloseOwn)
             ELSE Append(line, Close)
  /\ UNCHANGED <<shows, over, done, newest>>

(* The router does the oldest thing it was asked. *)
RouterDoesNext ==
  /\ line # <<>>
  /\ line' = Tail(line)
  /\ LET next == Head(line) IN
       CASE next.do = "open" /\ next.link \in Same -> shows' = next.link /\ over' = None
         [] next.do = "open" /\ next.link \in Other -> shows' = shows /\ over' = next.link
         [] next.do = "close" -> shows' = None /\ over' = None
         [] next.do = "closeOwn" -> shows' = None /\ over' = over
  /\ UNCHANGED <<adding, done, newest>>

Next ==
  \/ YouPressStart
  \/ \E l \in Links : AnotherAppSendsLink(l)
  \/ \E l \in adding : AddEnds(l)
  \/ RouterDoesNext

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* The link handed over last is on screen or on its way there, until you press Start for it. *)
NoLinkLost ==
  \/ newest = None
  \/ newest \in done
  \/ over = newest
  \/ shows = newest /\ over = None
  \/ \E i \in 1..Len(line) : line[i] = Open(newest)

(* Once everything has happened, no add screen is left behind for a link whose add has ended. *)
NoLeftover == line = <<>> /\ shows \in done => shows \in adding
=============================================================================
