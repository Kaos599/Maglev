------------------------------ MODULE NotOurs ------------------------------
\* One torrent with a file the person downloads and two they leave out. Each of the two shares a piece with the first one.
\* A file of theirs can be at either name, now or later. The shared piece is needed for the first file, so its bytes for
\* the other one have to go somewhere.
CONSTANT Design  \* "good", or a way that was tried and rejected
VARIABLES
  file,    \* at the name: "none", "person", "maglev", or "mixed" (theirs, with the torrent's bytes in it)
  ours,    \* counts as Maglev's: it was ticked, or the person said Replace
  ticked,
  parts,   \* the shared piece's bytes for the file are in Maglev's own folder
  have,    \* the shared piece is counted as there, so it is shared and trusted after a restart
  gate,    \* files that were there when they were ticked, and are being checked
  asks,    \* files that match nothing, waiting for Replace or Skip them
  lost,    \* Maglev changed or deleted a file of the person that nobody gave it
  gone     \* the torrent was removed

vars == <<file, ours, ticked, parts, have, gate, asks, lost, gone>>

Files == {1, 2}

Init ==
  /\ file \in [Files -> {"none", "person"}]
  /\ ours = [f \in Files |-> FALSE]
  /\ ticked = [f \in Files |-> FALSE]
  /\ parts = [f \in Files |-> FALSE]
  /\ have = [f \in Files |-> FALSE]
  /\ gate = {}
  /\ asks = {}
  /\ lost = FALSE
  /\ gone = FALSE

\* Nothing is downloaded while files are checked or asked about.
Runs == ~gone /\ gate = {} /\ asks = {}

\* A shared piece comes in.
Piece(f) ==
  /\ Runs
  /\ ~have[f]
  /\ have' = [have EXCEPT ![f] = TRUE]
  /\ IF ours[f] \/ Design = "writes"
     THEN /\ file' = [file EXCEPT ![f] = IF file[f] = "person" THEN "mixed" ELSE "maglev"]
          /\ lost' = (lost \/ file[f] = "person")
          /\ parts' = parts
     ELSE /\ file' = file
          /\ lost' = lost
          /\ parts' = [parts EXCEPT ![f] = (Design # "drops")]
  /\ UNCHANGED <<ours, ticked, gate, asks, gone>>

\* The person puts a file of their own at the name of one they don't download.
Appear(f) ==
  /\ ~gone
  /\ file[f] = "none"
  /\ ~ticked[f]
  /\ file' = [file EXCEPT ![f] = "person"]
  /\ UNCHANGED <<ours, ticked, parts, have, gate, asks, lost, gone>>

\* A file is wanted after all. With nothing there Maglev makes it and copies what it kept into it.
TickEmpty(f) ==
  /\ Runs
  /\ ~ticked[f]
  /\ file[f] = "none"
  /\ file' = [file EXCEPT ![f] = "maglev"]
  /\ ours' = [ours EXCEPT ![f] = TRUE]
  /\ ticked' = [ticked EXCEPT ![f] = TRUE]
  /\ UNCHANGED <<parts, have, gate, asks, lost, gone>>

\* With a file there it is checked first. Another file can be ticked while that goes on.
TickThere(f) ==
  /\ ~gone
  /\ asks = {}
  /\ ~ticked[f]
  /\ file[f] = "person"
  /\ ticked' = [ticked EXCEPT ![f] = TRUE]
  /\ ours' = [ours EXCEPT ![f] = TRUE]
  /\ IF Design = "takes"
     THEN gate' = gate /\ file' = [file EXCEPT ![f] = "mixed"] /\ lost' = TRUE
     ELSE /\ gate' = IF Design = "replaces" THEN {f} ELSE gate \cup {f}
          /\ file' = file
          /\ lost' = lost
  /\ UNCHANGED <<parts, have, asks, gone>>

\* The check ended, and the files match nothing.
Judge ==
  /\ ~gone
  /\ gate # {}
  /\ asks' = asks \cup gate
  /\ gate' = {}
  /\ UNCHANGED <<file, ours, ticked, parts, have, lost, gone>>

Skip ==
  /\ ~gone
  /\ gate = {}
  /\ asks # {}
  /\ ours' = [f \in Files |-> ours[f] /\ f \notin asks]
  /\ ticked' = [f \in Files |-> ticked[f] /\ f \notin asks]
  /\ asks' = {}
  /\ UNCHANGED <<file, parts, have, gate, lost, gone>>

\* The person gives their files up. What was kept of the shared pieces no longer counts.
Replace ==
  /\ ~gone
  /\ gate = {}
  /\ asks # {}
  /\ file' = [f \in Files |-> IF f \in asks THEN "maglev" ELSE file[f]]
  /\ have' = [f \in Files |-> have[f] /\ f \notin asks]
  /\ asks' = {}
  /\ UNCHANGED <<ours, ticked, parts, gate, lost, gone>>

\* Remove file: Maglev's own copy is deleted and not wanted any more. The shared piece is needed again.
RemoveFile(f) ==
  /\ Runs
  /\ ticked[f]
  /\ file[f] = "maglev"
  /\ file' = [file EXCEPT ![f] = "none"]
  /\ ticked' = [ticked EXCEPT ![f] = FALSE]
  /\ have' = [have EXCEPT ![f] = FALSE]
  /\ ours' = [ours EXCEPT ![f] = (Design = "forgets")]
  /\ UNCHANGED <<parts, gate, asks, lost, gone>>

\* Remove with files.
Deleted(f) == Design = "deletes" \/ (ours[f] /\ f \notin gate \cup asks)

Remove ==
  /\ ~gone
  /\ gone' = TRUE
  /\ parts' = [f \in Files |-> FALSE]
  /\ file' = [f \in Files |-> IF Deleted(f) THEN "none" ELSE file[f]]
  /\ lost' = (lost \/ \E f \in Files : Deleted(f) /\ file[f] = "person")
  /\ gate' = {}
  /\ asks' = {}
  /\ UNCHANGED <<ours, ticked, have>>

Gone == gone /\ UNCHANGED vars

Next ==
  \/ \E f \in Files : Piece(f) \/ Appear(f) \/ TickEmpty(f) \/ TickThere(f) \/ RemoveFile(f)
  \/ Judge \/ Skip \/ Replace \/ Remove \/ Gone

Spec == Init /\ [][Next]_vars

\* A file of the person's is never written, taken or deleted.
TheirsStays == ~lost
\* A piece that counts as there can be read back.
PieceHeld == \A f \in Files : (have[f] /\ ~gone) => (parts[f] \/ (file[f] \in {"maglev", "mixed"}))
\* Nothing is left in Maglev's folder of a torrent that is gone.
PartsGo == gone => \A f \in Files : ~parts[f]
=============================================================================
