--------------------------- MODULE PasswordStore ---------------------------
(* What happens to one saved password ("mail") and its neighbour ("shop") when
   sign-ins, edits, an import, its undo, a clear and Android closing Maglev come
   in any order. Each action is one locked write of the whole file. *)

CONSTANTS
  LateChecked,  \* TRUE: clearing or deleting also ends the saves that still wait for their site
  OneWrite,     \* TRUE: an import is one write
  KeepsOlder,   \* TRUE: a changed password leaves the one before it in the row
  GuessDrops,   \* TRUE: a sign-in that only seems to have worked drops the previous passwords
  UndoLooks,    \* TRUE: undoing an import leaves a row alone that changed after it
  AreaCounts    \* TRUE: the area is part of the account. "shop" has the site and the name of "mail" but another area

Entries == {"mail", "shop"}
Words == {"a", "b", "c"}   \* the import file holds "c" for both entries
Empty == [cur |-> "none", older |-> {}]
Rows == [cur : Words \cup {"none"}, older : SUBSET Words]
NoUndo == [by |-> {}, before |-> [e \in Entries |-> Empty]]

VARIABLES
  row,        \* the saved row of each entry: its password and the previous ones
  touched,    \* rows that changed after the import wrote them
  undo,       \* the rows the last import changed, as they were before
  late,       \* a sign-in the person wants saved, waiting for the site; in memory
  ended,      \* the row was cleared or deleted while that sign-in waited
  importing,  \* an import that writes row by row is halfway
  good,       \* the password the site takes for "mail". Maglev can't read this
  known,      \* the row has held the good password since the person last removed anything
  back, half, trampled, crossed   \* something went wrong: see the rules

vars == <<row, touched, undo, late, ended, importing, good, known, back, half, trampled, crossed>>

Held(r) == r.older \cup ({r.cur} \ {"none"})
Put(r, p) == [cur |-> p, older |-> IF KeepsOlder THEN Held(r) \ {p} ELSE {}]

TypeOK ==
  /\ row \in [Entries -> Rows]
  /\ touched \in [Entries -> BOOLEAN]
  /\ undo.by \subseteq Entries
  /\ undo.before \in [Entries -> Rows]
  /\ late \in Words \cup {"none"}
  /\ good \in Words
  /\ {ended, importing, known, back, half, trampled, crossed} \subseteq BOOLEAN

Init ==
  /\ row = [e \in Entries |-> Empty]
  /\ touched = [e \in Entries |-> FALSE]
  /\ undo = NoUndo
  /\ late = "none"
  /\ ended = FALSE
  /\ importing = FALSE
  /\ good \in Words
  /\ known = FALSE
  /\ back = FALSE
  /\ half = FALSE
  /\ trampled = FALSE
  /\ crossed = FALSE

\* A write adds what it brought to what was known. Only the person takes something away.
Learn == known' = (known \/ good \in Held(row'["mail"]))
Recount == known' = (good \in Held(row'["mail"]))

\* The person signs in and asks to save. The site has not answered yet.
Send(p) ==
  /\ late = "none"
  /\ late' = p
  /\ ended' = FALSE
  /\ UNCHANGED <<row, touched, undo, importing, good, known, back, half, trampled, crossed>>

\* The row a sign-in to "mail" is written to. By site and name alone, the other area's row looks like the same account.
Target == IF ~AreaCounts /\ row["mail"].cur = "none" /\ row["shop"].cur # "none" THEN "shop" ELSE "mail"

\* The site let the person in.
Arrive ==
  /\ late # "none"
  /\ IF LateChecked /\ ended
       THEN UNCHANGED <<row, touched, crossed>>
       ELSE /\ row' = [row EXCEPT ![Target] = Put(row[Target], late)]
            /\ touched' = [touched EXCEPT ![Target] = TRUE]
            /\ crossed' = (crossed \/ Target # "mail")
  /\ back' = (back \/ (ended /\ ~LateChecked))
  /\ late' = "none"
  /\ ended' = FALSE
  /\ Learn
  /\ UNCHANGED <<undo, importing, good, half, trampled>>

Refuse ==
  /\ late # "none"
  /\ late' = "none"
  /\ ended' = FALSE
  /\ UNCHANGED <<row, touched, undo, importing, good, known, back, half, trampled, crossed>>

\* Update, or an edit by hand.
Edit(p) ==
  /\ row["mail"].cur \notin {"none", p}
  /\ row' = [row EXCEPT !["mail"] = Put(row["mail"], p)]
  /\ touched' = [touched EXCEPT !["mail"] = TRUE]
  /\ Learn
  /\ UNCHANGED <<undo, late, ended, importing, good, back, half, trampled, crossed>>

RestorePrevious(p) ==
  /\ p \in row["mail"].older
  /\ row' = [row EXCEPT !["mail"] = [cur |-> p, older |-> Held(row["mail"]) \ {p}]]
  /\ touched' = [touched EXCEPT !["mail"] = TRUE]
  /\ Learn
  /\ UNCHANGED <<undo, late, ended, importing, good, back, half, trampled, crossed>>

\* A sign-in box gives a plain yes or no, so a yes ends the wait of the previous passwords.
SurelyWorked ==
  /\ row["mail"].cur = good
  /\ row' = [row EXCEPT !["mail"].older = {}]
  /\ touched' = [touched EXCEPT !["mail"] = touched["mail"] \/ row["mail"].older # {}]
  /\ Learn
  /\ UNCHANGED <<undo, late, ended, importing, good, back, half, trampled, crossed>>

\* A page gives no answer. It only looks as if the person got in, whatever the password was.
SeemsToHaveWorked ==
  /\ GuessDrops
  /\ row["mail"].cur # "none"
  /\ row' = [row EXCEPT !["mail"].older = {}]
  /\ Learn
  /\ UNCHANGED <<touched, undo, late, ended, importing, good, back, half, trampled, crossed>>

SiteChanges(p) ==
  /\ p # good
  /\ good' = p
  /\ known' = (p \in Held(row["mail"]))
  /\ UNCHANGED <<row, touched, undo, late, ended, importing, back, half, trampled, crossed>>

Delete(e) ==
  /\ row[e].cur # "none"
  /\ row' = [row EXCEPT ![e] = Empty]
  /\ touched' = [touched EXCEPT ![e] = TRUE]
  /\ ended' = (ended \/ (e = "mail" /\ late # "none"))
  /\ Recount
  /\ UNCHANGED <<undo, late, importing, good, back, half, trampled, crossed>>

Clear ==
  /\ row' = [e \in Entries |-> Empty]
  /\ touched' = [e \in Entries |-> FALSE]
  /\ undo' = NoUndo
  /\ ended' = (late # "none")
  /\ importing' = FALSE
  /\ known' = FALSE
  /\ UNCHANGED <<late, good, back, half, trampled, crossed>>

\* The rows an import changes. replace: "Use the file's" for the ones that differ.
Hit(replace) == {e \in Entries : row[e].cur = "none" \/ (replace /\ row[e].cur # "c")}

Import(replace) ==
  /\ OneWrite
  /\ Hit(replace) # {}
  /\ row' = [e \in Entries |-> IF e \in Hit(replace) THEN Put(row[e], "c") ELSE row[e]]
  /\ touched' = [e \in Entries |-> touched[e] /\ e \notin Hit(replace)]
  /\ undo' = [by |-> Hit(replace), before |-> row]
  /\ Learn
  /\ UNCHANGED <<late, ended, importing, good, back, half, trampled, crossed>>

\* The rejected import: one write for each row.
ImportFirst ==
  /\ ~OneWrite
  /\ ~importing
  /\ row["mail"].cur = "none"
  /\ row["shop"].cur = "none"
  /\ row' = [row EXCEPT !["mail"] = Put(row["mail"], "c")]
  /\ importing' = TRUE
  /\ Learn
  /\ UNCHANGED <<touched, undo, late, ended, good, back, half, trampled, crossed>>

ImportSecond ==
  /\ importing
  /\ row' = [row EXCEPT !["shop"] = Put(row["shop"], "c")]
  /\ importing' = FALSE
  /\ UNCHANGED <<touched, undo, late, ended, good, known, back, half, trampled, crossed>>

PutBack == {e \in undo.by : ~(UndoLooks /\ touched[e])}

UndoImport ==
  /\ undo.by # {}
  /\ row' = [e \in Entries |-> IF e \in PutBack THEN undo.before[e] ELSE row[e]]
  /\ trampled' = (trampled \/ \E e \in PutBack : touched[e])
  /\ undo' = NoUndo
  /\ Recount
  /\ UNCHANGED <<touched, late, ended, importing, good, back, half, crossed>>

\* Android closes Maglev. What was in memory is gone, the file and its undo are not.
Close ==
  /\ late' = "none"
  /\ ended' = FALSE
  /\ half' = (half \/ importing)
  /\ importing' = FALSE
  /\ UNCHANGED <<row, touched, undo, good, known, back, trampled, crossed>>

Next ==
  \/ \E p \in Words : Send(p) \/ Edit(p) \/ RestorePrevious(p) \/ SiteChanges(p)
  \/ Arrive \/ Refuse \/ SurelyWorked \/ SeemsToHaveWorked
  \/ \E e \in Entries : Delete(e)
  \/ Clear
  \/ \E replace \in BOOLEAN : Import(replace)
  \/ ImportFirst \/ ImportSecond \/ UndoImport \/ Close

Spec == Init /\ [][Next]_vars

\* A password that was cleared or deleted never comes back by itself.
ClearedStays == ~back
\* The password the site takes is still in the row, as the current or a previous one.
GoodKept == known => good \in Held(row["mail"])
\* An import never leaves some of its rows behind.
ImportWhole == ~half
\* Undoing an import never throws away what the person did after it.
LaterKept == ~trampled
\* A sign-in to one area never changes the password of another.
AreasApart == ~crossed
=============================================================================
