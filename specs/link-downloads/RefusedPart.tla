---------------------------- MODULE RefusedPart ----------------------------
(* A download over several connections, and the server refuses one of its parts: a 401, 403, 404 or 410, or a check that a
   person is there.

   That is either about one connection more, or about the download: the file is gone, the link ran out, or the site wants to
   see you. The refusal itself doesn't say which. So every part stops, the layout is saved, and one byte is asked for with
   nothing beside it (AskAlone): the connections of the parts that are done are closed as well, since a server may count an
   idle one too. A refusal of that is the server's word: the download stops and keeps every byte. When the
   byte is served, the parts go on from where each stopped, one after the other over the connection that got it, until the
   download is started again. A
   refusal of the only connection is the server's word at once, so nothing is asked for in a circle.

   A tail that a finished connection took from a slow part is refused more softly: the download needed no request for it
   before, so it waits until the others are done. Its refusal may have been sent while another connection was still open and
   be read when that one is done, so it is asked for again too, with nothing beside it.

   Two parts stand for all: `first` is the one the file starts with, `second` is everything after it. *)
EXTENDS Naturals

CONSTANTS
  DESIGN  \* "lean" (RefusedPart.cfg), or a rejected one, named in the other .cfg files

VARIABLES
  st,      \* run (several connections), alone (all stopped, one byte is asked for), one (one connection at a time), stopped (the server's word), done
  first,   \* saved: how much of the first part is there: 0 none, 1 some, 2 all
  second,  \* saved: the same for the second part
  tail,    \* the second part is a tail taken from the first
  gives,   \* the server gives the file to one connection
  strict,  \* it refuses a second connection beside it
  said,    \* the second part's request was refused, and Maglev has not read that yet
  asks,    \* ghost: requests alone since the download was last started
  lost,    \* ghost: bytes that were saved have to be fetched again
  early    \* ghost: the download stopped though the server gives the file to one connection

bytes == <<first, second>>
server == <<gives, strict>>
vars == <<st, bytes, tail, server, said, asks, lost, early>>

TypeOK ==
  /\ st \in {"run", "alone", "one", "stopped", "done"}
  /\ first \in 0..2 /\ second \in 0..2 /\ tail \in BOOLEAN /\ gives \in BOOLEAN /\ strict \in BOOLEAN
  /\ said \in BOOLEAN /\ asks \in 0..2 /\ lost \in BOOLEAN /\ early \in BOOLEAN

Init ==
  /\ st = "run" /\ first = 0 /\ second = 0 /\ tail \in BOOLEAN /\ gives = TRUE /\ strict \in BOOLEAN
  /\ said = FALSE /\ asks = 0 /\ lost = FALSE /\ early = FALSE

\* ---- The server ----

\* The file goes, the link runs out, or the site starts to check for a person. Later it may be over.
ServerRefuses == gives /\ gives' = FALSE /\ UNCHANGED <<st, bytes, tail, strict, said, asks, lost, early>>
ServerGivesAgain == ~gives /\ gives' = TRUE /\ UNCHANGED <<st, bytes, tail, strict, said, asks, lost, early>>

\* The second connection is open beside the first for as long as the first part is not done.
SecondServed == gives /\ ~(strict /\ first < 2)

\* ---- Several connections ----

Write ==
  /\ st = "run"
  /\ \/ gives /\ first < 2 /\ first' = first + 1 /\ UNCHANGED second
     \/ SecondServed /\ ~said /\ second < 2 /\ second' = second + 1 /\ UNCHANGED first
  /\ UNCHANGED <<st, tail, server, said, asks, lost, early>>

SecondRefused ==
  /\ st = "run" /\ ~said /\ second < 2 /\ ~SecondServed /\ said' = TRUE
  /\ UNCHANGED <<st, bytes, tail, server, asks, lost, early>>

\* One connection that goes on from the bytes before the first gap fetches everything after it again.
OnlyThePrefix ==
  /\ second' = (IF first < 2 THEN 0 ELSE second) /\ lost' = (lost \/ (first < 2 /\ second > 0))
  /\ UNCHANGED first

Stops == st' = "stopped" /\ early' = (early \/ gives) /\ UNCHANGED <<bytes, lost>>

\* A part was refused ("splitEnds": the split was given up at once; "endsAtOnce": the first refusal was taken for the
\* server's word).
PartIsOut ==
  IF DESIGN = "splitEnds" THEN st' = "one" /\ OnlyThePrefix /\ UNCHANGED early
  ELSE IF DESIGN = "endsAtOnce" THEN Stops
  ELSE st' = "alone" /\ UNCHANGED <<bytes, lost, early>>

FirstRefused ==
  /\ st = "run" /\ first < 2 /\ ~gives /\ said' = FALSE /\ PartIsOut
  /\ UNCHANGED <<tail, server, asks>>

\* Maglev reads what the second part was told. A tail waits while the first part runs. After that "tailWordIsFinal" took a
\* refusal sent beside another connection for one to the only connection.
SecondIsOut ==
  /\ st = "run" /\ said /\ said' = FALSE
  /\ IF tail /\ first < 2 THEN UNCHANGED <<st, bytes, lost, early>>
     ELSE IF tail /\ DESIGN = "tailWordIsFinal" THEN Stops
     ELSE PartIsOut
  /\ UNCHANGED <<tail, server, asks>>

\* ---- One request alone, then one connection at a time ----

\* "idleStays": the connections of the parts that are done stayed open, and a strict server counts them.
IdleBeside == DESIGN = "idleStays" /\ strict /\ (first = 2 \/ second = 2)

\* "servedEndsSplit": the split was given up once the byte was served. "asksAgain": every part started again.
AskAlone ==
  /\ st = "alone" /\ asks' = (IF asks < 2 THEN asks + 1 ELSE asks)
  /\ IF ~gives \/ IdleBeside THEN Stops
     ELSE IF DESIGN = "servedEndsSplit" THEN st' = "one" /\ OnlyThePrefix /\ UNCHANGED early
     ELSE st' = (IF DESIGN = "asksAgain" THEN "run" ELSE "one") /\ UNCHANGED <<bytes, lost, early>>
  /\ UNCHANGED <<tail, server, said>>

OneConnection ==
  /\ st = "one" /\ (first < 2 \/ second < 2)
  /\ IF ~gives THEN Stops
     ELSE /\ \/ first < 2 /\ first' = first + 1 /\ UNCHANGED second
             \/ second < 2 /\ second' = second + 1 /\ UNCHANGED first
          /\ UNCHANGED <<st, lost, early>>
  /\ UNCHANGED <<tail, server, said, asks>>

Finish ==
  /\ st \in {"run", "one"} /\ first = 2 /\ second = 2 /\ st' = "done"
  /\ UNCHANGED <<bytes, tail, server, said, asks, lost, early>>

\* ---- You, and Android ----

\* A new start splits again from the saved layout, where a taken tail is a part like any other.
Starts == st' = "run" /\ said' = FALSE /\ asks' = 0 /\ tail' = FALSE /\ UNCHANGED <<bytes, lost, early>>

\* Try again, and what you did in the browser. When the server still refuses, the download stays stopped.
YouTryAgain == st = "stopped" /\ gives /\ Starts /\ UNCHANGED server

\* Another link to the same file, on a server that gives it: from you, or from the page of a video site, which Maglev reads
\* again by itself. What such a link has to prove is LinkRefresh.tla.
YouGiveLink == st = "stopped" /\ Starts /\ gives' = TRUE /\ strict' \in BOOLEAN

\* You pause and resume, or Android closes Maglev and it starts again.
Restart == st \in {"run", "alone", "one"} /\ Starts /\ UNCHANGED server

Next ==
  \/ ServerRefuses \/ ServerGivesAgain
  \/ Write \/ SecondRefused \/ FirstRefused \/ SecondIsOut \/ AskAlone \/ OneConnection \/ Finish
  \/ YouTryAgain \/ YouGiveLink \/ Restart

Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* A refused part costs no saved byte, whatever the byte asked for alone gets.
BytesKept == ~lost
\* One start asks alone once at most.
AskedOnce == asks <= 1
\* A refusal of one connection too many never stops a download that one connection would get.
ServedGoesOn == ~early
=============================================================================
