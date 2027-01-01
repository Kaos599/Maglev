---- MODULE PartsClaim ----
(* A video stream goes on with the part it saved. The folder is the user's, so a
   file at the part's name can be another app's. Maglev cuts and writes only its own. *)
EXTENDS Naturals
CONSTANT DESIGN   \* "shipped", or a rejected design named in its .cfg
VARIABLES
  phase,    \* "saved" (paused, or Maglev is closed), "asking" the server, "writing", or
            \* "aside": the file is left alone and the download starts over under a new name
  owner,    \* whose file has the part's name: "ours" or "other"
  drive,    \* the drive still has the number that the checkpoint holds
  record    \* the checkpoint: "bare" (versions up to 1.8) or "numbers" (file, drive and ends)
vars == <<phase, owner, drive, record>>

TypeOK ==
  /\ phase \in {"saved", "asking", "writing", "aside"}
  /\ owner \in {"ours", "other"} /\ drive \in BOOLEAN /\ record \in {"bare", "numbers"}

Init == phase = "saved" /\ owner = "ours" /\ drive = TRUE /\ record \in {"bare", "numbers"}

PhoneRestarts ==
  /\ phase' = IF phase = "aside" THEN "aside" ELSE "saved"
  /\ drive' = FALSE /\ UNCHANGED <<owner, record>>

AnotherAppTakesTheName ==
  /\ phase = "saved" /\ owner' = "other" /\ UNCHANGED <<phase, drive, record>>

YouPause ==
  /\ phase \in {"asking", "writing"} /\ phase' = "saved" /\ UNCHANGED <<owner, drive, record>>

\* With numbers the phone itself can tell. Without them the server has to.
Known == IF DESIGN = "byDrive" THEN owner = "ours" /\ drive ELSE owner = "ours"
Resume ==
  /\ phase = "saved"
  /\ phase' = CASE DESIGN = "byName" -> "writing"
                 [] DESIGN = "asksEveryTime" \/ record = "bare" -> "asking"
                 [] OTHER -> IF Known THEN "writing" ELSE "aside"
  /\ UNCHANGED <<owner, drive, record>>

ServerAnswers ==
  /\ phase = "asking"
  /\ phase' = IF owner = "ours" THEN "writing" ELSE "aside"
  /\ UNCHANGED <<owner, drive, record>>

ServerFails ==
  /\ phase = "asking"
  /\ phase' = IF DESIGN = "failureIsNo" THEN "aside" ELSE "asking"
  /\ UNCHANGED <<owner, drive, record>>

CheckpointSaved ==
  /\ phase = "writing" /\ record' = "numbers" /\ drive' = TRUE /\ UNCHANGED <<phase, owner>>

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
