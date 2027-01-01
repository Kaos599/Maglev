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
  choked,   \* peers that choke us, or are not connected
  from,     \* peers whose blocks are among the written ones
  failed    \* the piece failed a check, or could not be read for it, and has not passed one since

vars == <<running, place, owner, written, checking, choked, from, failed>>

TypeOK ==
  /\ running \in BOOLEAN /\ checking \in BOOLEAN
  /\ place \in {"queue", "flight", "have", "nowhere"}
  /\ owner \in Peers \cup {"nobody"}
  /\ written \subseteq Blocks
  /\ choked \subseteq Peers
  /\ from \subseteq Peers /\ failed \in BOOLEAN

Init ==
  /\ running = TRUE /\ checking = FALSE
  /\ place = "queue" /\ owner = "nobody" /\ written = {} /\ choked = Peers
  /\ from = {} /\ failed = FALSE

StartOver == written' = {} /\ from' = {}

\* Back to the queue with the written blocks. With all of them written nobody would be left to ask for.
Requeue ==
  /\ place' = "queue" /\ owner' = "nobody"
  /\ IF failed \/ (written = Blocks /\ DESIGN # "keepsAll")
       THEN StartOver
       ELSE UNCHANGED <<written, from>>

PeerTakes(p) ==
  /\ running /\ place = "queue" /\ p \notin choked
  /\ place' = "flight" /\ owner' = p
  /\ UNCHANGED <<running, written, checking, choked, from, failed>>

PeerSteals(p) ==
  /\ running /\ place = "flight" /\ ~checking /\ p \notin choked /\ owner # p
  /\ owner' = p
  /\ IF failed /\ DESIGN # "stealKeeps" THEN StartOver ELSE UNCHANGED <<written, from>>
  /\ UNCHANGED <<running, place, checking, choked, failed>>

BlockArrives(b) ==
  /\ running /\ place = "flight" /\ ~checking /\ owner \notin choked /\ b \notin written
  /\ written' = written \cup {b} /\ from' = from \cup {owner}
  /\ checking' = (written' = Blocks)
  /\ place' = IF checking' /\ DESIGN = "takenOut" THEN "nowhere" ELSE "flight"
  /\ UNCHANGED <<running, owner, choked, failed>>

\* One task handles a peer's messages and its piece checks, so its own check is never cut short by its choke.
PeerChokes(p) ==
  /\ running /\ p \notin choked /\ ~(checking /\ owner = p)
  /\ choked' = choked \cup {p}
  /\ IF place = "flight" /\ owner = p /\ DESIGN # "flagOnly"
       THEN Requeue
       ELSE UNCHANGED <<place, owner, written, from>>
  /\ UNCHANGED <<running, checking, failed>>

PeerUnchokes(p) ==
  /\ running /\ p \in choked
  /\ choked' = choked \ {p}
  /\ UNCHANGED <<running, place, owner, written, checking, from, failed>>

PeerGoes(p) ==
  /\ running /\ ~(checking /\ owner = p)
  /\ choked' = choked \cup {p}
  /\ IF place = "flight" /\ owner = p THEN Requeue ELSE UNCHANGED <<place, owner, written, from>>
  /\ UNCHANGED <<running, checking, failed>>

CheckPasses ==
  /\ running /\ checking
  /\ place' = "have" /\ owner' = "nobody" /\ checking' = FALSE /\ failed' = FALSE
  /\ UNCHANGED <<running, written, choked, from>>

CheckFails ==
  /\ running /\ checking
  /\ place' = "queue" /\ owner' = "nobody" /\ checking' = FALSE /\ failed' = TRUE
  /\ StartOver
  /\ UNCHANGED <<running, choked>>

\* The piece can't be read back from the disk.
ReadFails ==
  /\ running /\ checking
  /\ owner' = "nobody" /\ checking' = FALSE
  /\ IF DESIGN = "takenOut"
       THEN UNCHANGED <<place, written, from, failed>>
       ELSE place' = "queue" /\ failed' = TRUE /\ StartOver
  /\ UNCHANGED <<running, choked>>

\* You pause, or a rule does. The result of a check still running is thrown away.
YouPause ==
  /\ running
  /\ running' = FALSE /\ checking' = FALSE /\ choked' = Peers
  /\ IF place = "flight" THEN Requeue
     ELSE owner' = "nobody" /\ UNCHANGED <<place, written, from>>
  /\ UNCHANGED failed

YouResume ==
  /\ ~running
  /\ running' = TRUE
  /\ UNCHANGED <<place, owner, written, checking, choked, from, failed>>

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

\* A piece that failed a check is fetched from one peer alone, so the next failure shows who sends bad blocks.
OneSourceAfterAFail == failed => \A p, q \in from : p = q
=============================================================================
