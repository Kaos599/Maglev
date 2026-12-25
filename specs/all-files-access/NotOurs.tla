------------------------------ MODULE NotOurs ------------------------------
\* One torrent of two files that share a piece. The person downloads the first and leaves the second out. A file of
\* theirs can be at the second one's name, now or later. The shared piece is needed for the first file, so its bytes
\* for the second one have to go somewhere.
VARIABLES
  file,    \* at the second file's name: "none", "person", "maglev", or "mixed" (theirs, with the torrent's bytes in it)
  ours,    \* Maglev took the second file: it was ticked and made by Maglev, or the person said Replace
  ticked,
  parts,   \* the shared piece's bytes for the second file are in Maglev's own folder
  have,    \* the shared piece is counted as there, so it is shared and trusted after a restart
  lost,    \* Maglev changed or deleted a file of the person that nobody gave it
  state    \* "run", "asks" (waiting for Replace or Skip them), "gone"

CONSTANT Design  \* "good", or a way that was tried and rejected
ASSUME Design \in {"good", "writes", "drops", "deletes", "takes"}

vars == <<file, ours, ticked, parts, have, lost, state>>

Init ==
  /\ file \in {"none", "person"}
  /\ ours = FALSE
  /\ ticked = FALSE
  /\ parts = FALSE
  /\ have = FALSE
  /\ lost = FALSE
  /\ state = "run"

\* The shared piece comes in.
Piece ==
  /\ state = "run"
  /\ ~have
  /\ have' = TRUE
  /\ IF ours \/ Design = "writes"
     THEN /\ file' = IF file = "person" THEN "mixed" ELSE "maglev"
          /\ lost' = (lost \/ (file = "person"))
          /\ parts' = parts
     ELSE /\ file' = file
          /\ lost' = lost
          /\ parts' = (Design /= "drops")
  /\ UNCHANGED <<ours, ticked, state>>

\* The person puts a file of their own at the name.
Appear ==
  /\ state /= "gone"
  /\ file = "none"
  /\ ~ours
  /\ file' = "person"
  /\ UNCHANGED <<ours, ticked, parts, have, lost, state>>

\* The second file is wanted after all. With nothing there Maglev makes it and copies what it kept into it.
TickEmpty ==
  /\ state = "run"
  /\ ~ticked
  /\ file = "none"
  /\ file' = "maglev"
  /\ ours' = TRUE
  /\ ticked' = TRUE
  /\ UNCHANGED <<parts, have, lost, state>>

\* With a file there the torrent asks, as an add does.
TickThere ==
  /\ state = "run"
  /\ ~ticked
  /\ file = "person"
  /\ ticked' = TRUE
  /\ IF Design = "takes"
     THEN ours' = TRUE /\ state' = state /\ file' = "mixed" /\ lost' = TRUE
     ELSE ours' = ours /\ state' = "asks" /\ file' = file /\ lost' = lost
  /\ UNCHANGED <<parts, have>>

Skip ==
  /\ state = "asks"
  /\ state' = "run"
  /\ ticked' = FALSE
  /\ UNCHANGED <<file, ours, parts, have, lost>>

\* The person gives their file up. What was kept of the shared piece no longer counts.
Replace ==
  /\ state = "asks"
  /\ state' = "run"
  /\ file' = "maglev"
  /\ ours' = TRUE
  /\ have' = FALSE
  /\ UNCHANGED <<ticked, parts, lost>>

\* Remove with files.
Remove ==
  /\ state /= "gone"
  /\ state' = "gone"
  /\ parts' = FALSE
  /\ IF ours \/ Design = "deletes"
     THEN file' = "none" /\ lost' = (lost \/ (~ours /\ file = "person"))
     ELSE file' = file /\ lost' = lost
  /\ UNCHANGED <<ours, ticked, have>>

Gone == state = "gone" /\ UNCHANGED vars

Next == Piece \/ Appear \/ TickEmpty \/ TickThere \/ Skip \/ Replace \/ Remove \/ Gone

Spec == Init /\ [][Next]_vars

\* A file of the person's is never written, taken or deleted.
TheirsStays == ~lost
\* A piece that counts as there can be read back.
PieceHeld == (have /\ state /= "gone") => (parts \/ (file \in {"maglev", "mixed"}))
\* Nothing is left in Maglev's folder of a torrent that is gone.
PartsGo == (state = "gone") => ~parts
=============================================================================
