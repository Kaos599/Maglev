---------------------------- MODULE PieceOwner ----------------------------
(* One wanted piece while peers come, go, choke us and take it from each other. README.md maps actions to code.  *)
CONSTANTS
  Peers,    \* example peers
  Blocks,   \* the blocks of the piece
  DESIGN    \* "staysInFlight" ships; the others were rejected

VARIABLES
  running,  \* the torrent is running, not paused
  place,    \* "queue", "flight", "have", or "nowhere": in none of them
  owner,    \* the peer fetching it, or "nobody"
  written,  \* blocks written so far
  checking, \* every block is written and the hash is being checked
  choked    \* peers that choke us, or are not connected

vars == <<running, place, owner, written, checking, choked>>

TypeOK ==
  /\ running \in BOOLEAN /\ checking \in BOOLEAN
  /\ place \in {"queue", "flight", "have", "nowhere"}
  /\ owner \in Peers \cup {"nobody"}
  /\ written \subseteq Blocks
  /\ choked \subseteq Peers

Init ==
  /\ running = TRUE /\ checking = FALSE
  /\ place = "queue" /\ owner = "nobody" /\ written = {} /\ choked = Peers

\* Back to the queue with the written blocks. With all of them written nobody would be left to ask for.
Requeue ==
  /\ place' = "queue" /\ owner' = "nobody"
  /\ written' = IF written = Blocks /\ DESIGN # "keepsAll" THEN {} ELSE written

PeerTakes(p) ==
  /\ running /\ place = "queue" /\ p \notin choked
  /\ place' = "flight" /\ owner' = p
  /\ UNCHANGED <<running, written, checking, choked>>

PeerSteals(p) ==
  /\ running /\ place = "flight" /\ ~checking /\ p \notin choked /\ owner # p
  /\ owner' = p
  /\ UNCHANGED <<running, place, written, checking, choked>>

BlockArrives(b) ==
  /\ running /\ place = "flight" /\ ~checking /\ owner \notin choked /\ b \notin written
  /\ written' = written \cup {b}
  /\ checking' = (written' = Blocks)
  /\ place' = IF checking' /\ DESIGN = "takenOut" THEN "nowhere" ELSE "flight"
  /\ UNCHANGED <<running, owner, choked>>

\* One task handles a peer's messages and its piece checks, so its own check is never cut short by its choke.
PeerChokes(p) ==
  /\ running /\ p \notin choked /\ ~(checking /\ owner = p)
  /\ choked' = choked \cup {p}
  /\ IF place = "flight" /\ owner = p /\ DESIGN # "flagOnly"
       THEN Requeue
       ELSE UNCHANGED <<place, owner, written>>
  /\ UNCHANGED <<running, checking>>

PeerUnchokes(p) ==
  /\ running /\ p \in choked
  /\ choked' = choked \ {p}
  /\ UNCHANGED <<running, place, owner, written, checking>>

PeerGoes(p) ==
  /\ running /\ ~(checking /\ owner = p)
  /\ choked' = choked \cup {p}
  /\ IF place = "flight" /\ owner = p THEN Requeue ELSE UNCHANGED <<place, owner, written>>
  /\ UNCHANGED <<running, checking>>

CheckPasses ==
  /\ running /\ checking
  /\ place' = "have" /\ owner' = "nobody" /\ checking' = FALSE
  /\ UNCHANGED <<running, written, choked>>

CheckFails ==
  /\ running /\ checking
  /\ place' = "queue" /\ owner' = "nobody" /\ written' = {} /\ checking' = FALSE
  /\ UNCHANGED <<running, choked>>

\* The piece can't be read back from the disk.
ReadFails ==
  /\ running /\ checking
  /\ owner' = "nobody" /\ checking' = FALSE
  /\ IF DESIGN = "takenOut"
       THEN UNCHANGED <<place, written>>
       ELSE place' = "queue" /\ written' = {}
  /\ UNCHANGED <<running, choked>>

\* You pause, or a rule does. The result of a check still running is thrown away.
YouPause ==
  /\ running
  /\ running' = FALSE /\ checking' = FALSE /\ choked' = Peers
  /\ IF place = "flight" THEN Requeue
     ELSE owner' = "nobody" /\ UNCHANGED <<place, written>>

YouResume ==
  /\ ~running
  /\ running' = TRUE
  /\ UNCHANGED <<place, owner, written, checking, choked>>

Next ==
  \/ \E p \in Peers :
       PeerTakes(p) \/ PeerSteals(p) \/ PeerChokes(p) \/ PeerUnchokes(p) \/ PeerGoes(p)
  \/ \E b \in Blocks : BlockArrives(b)
  \/ CheckPasses \/ CheckFails \/ ReadFails \/ YouPause \/ YouResume

Spec == Init /\ [][Next]_vars

\* A wanted piece is always somewhere: it can be fetched, is being fetched or checked, or we have it.
NeverForgotten == place = "nowhere" => checking

\* No piece waits for a peer that will not send it.
NoWaitOnAChoke == place = "flight" => owner \notin choked

\* Whoever takes a piece from the queue has something to ask for.
QueuedHasMissingBlocks == place = "queue" => written # Blocks
=============================================================================
