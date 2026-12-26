---------------------------- MODULE AbsentBefore ----------------------------
\* May Maglev remove a copy from AllDebrid or Offcloud? Neither service says
\* whether an add made the copy whose ID it returns. Maglev reads the account's
\* complete list just before the create. The copy is Maglev's when that list did
\* not hold the torrent and the create's own answer gave the ID.
\* Another app on the account can add the same torrent in the moment between the
\* list and the create, and that copy looks the same. This small chance is
\* accepted (AbsentBefore-gap.cfg shows it). Nothing else may lead to a delete.
CONSTANT Design
VARIABLES
  phase,    \* "list", "slow" (Maglev spaces out its calls), "leaving", "lost" (no answer), "got", "clean" or "done"
  other,    \* when another app added the torrent: "none", "before", "slow", "gap" or "later"
  mine,     \* TRUE once Maglev's create made a copy
  listing,  \* "unread", "absent", "present" or "partial" (it failed or has a row that can't be read)
  old,      \* TRUE when the list was several seconds old as the create left, counted from when it was asked for
  via,      \* where the ID came from: "none", "answer" or "lookup"
  holds,    \* who made the copy with that ID: "none", "maglev" or "other"
  receipt,  \* disk: the copy may be removed
  deleted
vars == <<phase, other, mine, listing, old, via, holds, receipt, deleted>>

Init ==
  /\ phase = "list" /\ other \in {"none", "before"} /\ mine = FALSE /\ listing = "unread"
  /\ old = FALSE /\ via = "none" /\ holds = "none" /\ receipt = FALSE /\ deleted = FALSE

OtherAppAdds ==
  /\ other = "none" /\ ~mine /\ phase \in {"slow", "leaving", "lost"}
  /\ other' = CASE phase = "slow" -> "slow" [] phase = "leaving" -> "gap" [] OTHER -> "later"
  /\ UNCHANGED <<phase, mine, listing, old, via, holds, receipt, deleted>>

\* No create leaves after a list that can't be read in full. It is read again.
ReadList ==
  /\ phase = "list"
  /\ listing' \in (IF other = "none" /\ ~mine THEN {"absent"} ELSE {"present"}) \cup {"partial"}
  /\ IF listing' = "partial" /\ Design # "partialList"
       THEN phase' = "list" /\ old' = FALSE
       ELSE \/ phase' = "leaving" /\ old' = FALSE
            \/ phase' = "slow" /\ old' = TRUE
  /\ UNCHANGED <<other, mine, via, holds, receipt, deleted>>

TurnComes ==
  /\ phase = "slow" /\ phase' = "leaving"
  /\ UNCHANGED <<other, mine, listing, old, via, holds, receipt, deleted>>

\* The service gives the copy it already has, or makes one.
Answer ==
  /\ phase = "leaving" /\ phase' = "got" /\ via' = "answer"
  /\ mine' = (mine \/ other = "none")
  /\ holds' = IF other = "none" THEN "maglev" ELSE "other"
  /\ UNCHANGED <<other, listing, old, receipt, deleted>>

\* The create may have arrived or not.
NoAnswer ==
  /\ phase = "leaving" /\ phase' = "lost"
  /\ mine' \in IF other = "none" THEN BOOLEAN ELSE {mine}
  /\ UNCHANGED <<other, listing, old, via, holds, receipt, deleted>>

LookUp ==
  /\ phase = "lost"
  /\ IF mine \/ other # "none"
       THEN phase' = "got" /\ via' = "lookup" /\ holds' = IF mine THEN "maglev" ELSE "other"
       ELSE phase' = "list" /\ UNCHANGED <<via, holds>>
  /\ UNCHANGED <<other, mine, listing, old, receipt, deleted>>

Record ==
  /\ phase = "got" /\ phase' = "clean"
  /\ receipt' = \/ via = "answer" /\ listing = "absent" /\ (~old \/ Design = "oldList")
                \/ via = "answer" /\ listing = "partial" /\ Design = "partialList"
                \/ via = "lookup" /\ Design = "lookedUp"
  /\ UNCHANGED <<other, mine, listing, old, via, holds, deleted>>

Clean ==
  /\ phase = "clean" /\ phase' = "done" /\ deleted' = receipt
  /\ UNCHANGED <<other, mine, listing, old, via, holds, receipt>>

Next == OtherAppAdds \/ ReadList \/ TurnComes \/ Answer \/ NoAnswer \/ LookUp \/ Record \/ Clean
Spec == Init /\ [][Next]_vars /\ WF_vars(Record) /\ WF_vars(Clean)

\* The one accepted way to remove a copy another app made.
OnlyTheGap == (deleted /\ holds = "other") => other = "gap"
\* The strict rule, which no client can keep on these two services while it removes anything.
NoForeignDelete == deleted => holds = "maglev"
RemovesItsOwn == (phase = "got" /\ via = "answer" /\ listing = "absent" /\ ~old) ~> deleted
=============================================================================
