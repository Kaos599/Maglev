---- MODULE PartsClaim ----
(* A video stream goes on with the part it saved. The folder is the user's, so a
   file at the part's name can be another app's. Maglev cuts and writes only its own. *)
EXTENDS Naturals
CONSTANT DESIGN   \* "shipped", or a rejected design named in its .cfg
VARIABLES
  phase,    \* "saved" (paused, or Maglev is closed), "asking" the server, "writing", or
            \* "aside": the file is left alone and the download starts over under a new name
  owner,    \* whose file has the part's name: "ours" or "other"
  number,   \* the file at the name has the number that the checkpoint holds
  drive,    \* and so has its drive
  record    \* the checkpoint: "bare" (versions up to 1.8) or "numbers" (file, drive and ends)
vars == <<phase, owner, number, drive, record>>

TypeOK ==
  /\ phase \in {"saved", "asking", "writing", "aside"}
  /\ owner \in {"ours", "other"} /\ number \in BOOLEAN /\ drive \in BOOLEAN
  /\ record \in {"bare", "numbers"}

Init == phase = "saved" /\ owner = "ours" /\ number = TRUE /\ drive = TRUE /\ record \in {"bare", "numbers"}

PhoneRestarts ==
  /\ phase' = IF phase = "aside" THEN "aside" ELSE "saved"
  /\ drive' = FALSE /\ UNCHANGED <<owner, number, record>>

\* A new file can get the number of the deleted one, and a file written over in place keeps it.
AnotherAppTakesTheName ==
  /\ phase = "saved" /\ owner' = "other" /\ number' \in BOOLEAN /\ UNCHANGED <<phase, drive, record>>

YouPause ==
  /\ phase \in {"asking", "writing"} /\ phase' = "saved" /\ UNCHANGED <<owner, number, drive, record>>

\* With numbers the phone itself can tell. Without them the server has to. The ends of the parts are the saved ones
\* only in the file Maglev wrote.
EndsFit == owner = "ours"
Known == CASE DESIGN = "byNumber" -> number
           [] DESIGN = "byDrive" -> number /\ drive /\ EndsFit
           [] OTHER -> number /\ EndsFit
Resume ==
  /\ phase = "saved"
  /\ phase' = CASE DESIGN = "byName" -> "writing"
                 [] DESIGN = "asksEveryTime" \/ record = "bare" -> "asking"
                 [] OTHER -> IF Known THEN "writing" ELSE "aside"
  /\ UNCHANGED <<owner, number, drive, record>>

ServerAnswers ==
  /\ phase = "asking"
  /\ phase' = IF owner = "ours" THEN "writing" ELSE "aside"
  /\ UNCHANGED <<owner, number, drive, record>>

ServerFails ==
  /\ phase = "asking"
  /\ phase' = IF DESIGN = "failureIsNo" THEN "aside" ELSE "asking"
  /\ UNCHANGED <<owner, number, drive, record>>

CheckpointSaved ==
  /\ phase = "writing" /\ record' = "numbers" /\ number' = TRUE /\ drive' = TRUE
  /\ UNCHANGED <<phase, owner>>

Next ==
  \/ PhoneRestarts \/ AnotherAppTakesTheName \/ YouPause
  \/ Resume \/ ServerAnswers \/ ServerFails \/ CheckpointSaved
Spec == Init /\ [][Next]_vars

\* Another app's file is never cut or written.
OthersStayWhole == phase = "writing" => owner = "ours"
\* What was saved is never left behind for a new copy.
OursIsKept == phase = "aside" => owner = "other"
\* Saved segments are asked for again only while the checkpoint can't tell.
AsksOnce == phase = "asking" => record = "bare"
====
