---- MODULE Whose ----
\* One row, the file at its part's name, and the record beside it. Every action is one lock in the code. Between any two of
\* them the card can go or come back, Android can close Maglev, and another app can put its own file at the name.
CONSTANT Design
VARIABLES pc, card, home,
    same,    \* the file still has the number the row saved: a card that is put back can change it
    record,  \* "zero" and "held": the row's saved position; "none": a design that makes none for a server without ranges
    whole,   \* every byte of the row's own file is in, saved in the record or not
    facts, recFacts,  \* the address, ETag and length the row has, and the ones its record was saved with
    handle,  \* the file that is open for writing
    taken,   \* another app has used its one turn
    hurt, again, name
vars == <<pc, card, home, same, record, whole, facts, recFacts, handle, taken, hurt, again, name>>

Init ==
    /\ pc = "idle" /\ card = "in" /\ home = "own" /\ same = TRUE
    /\ record \in (IF Design = "no-record" THEN {"none"} ELSE {"zero", "held"}) /\ whole \in BOOLEAN
    /\ facts = "old" /\ recFacts = "old" /\ handle = "none" /\ taken = FALSE
    /\ hurt = FALSE /\ again = FALSE /\ name = "first"

\* What the row's own file can be known by, beside a record that fits the row: its number, or the bytes before a position.
Known == record # "none" /\ recFacts = facts /\ (same \/ record = "held")
Whose ==
    IF card = "out" THEN (IF Design = "blind-card" THEN "nobody" ELSE "cannot-tell")
    ELSE IF home = "none" THEN "nobody"
    ELSE IF home = "own" THEN (IF Known THEN "own" ELSE "not-own")
    ELSE IF Design = "length" /\ record # "none" THEN "own" ELSE "not-own"

CardOut == card = "in" /\ card' = "out" /\ handle' = "none" /\ pc' = (IF pc \in {"finished", "removed"} THEN pc ELSE "idle")
    /\ UNCHANGED <<home, same, record, whole, facts, recFacts, taken, hurt, again, name>>
CardIn == card = "out" /\ card' = "in" /\ same' \in (IF same THEN BOOLEAN ELSE {FALSE})
    /\ UNCHANGED <<pc, home, record, whole, facts, recFacts, handle, taken, hurt, again, name>>
Kill == pc \notin {"finished", "removed"} /\ pc' = "idle" /\ handle' = "none"
    /\ UNCHANGED <<card, home, same, record, whole, facts, recFacts, taken, hurt, again, name>>
Swap == ~taken /\ card = "in" /\ taken' = TRUE /\ home' = "foreign" /\ same' = FALSE
    /\ UNCHANGED <<pc, card, record, whole, facts, recFacts, handle, hurt, again, name>>

\* before_new_facts: the link is checked again and ends at another address of the same file. The record follows first; one
\* that can't be saved changes nothing.
Probe ==
    /\ pc = "idle" /\ facts = "old"
    /\ CASE Whose = "cannot-tell" -> UNCHANGED <<facts, recFacts>>
         [] Whose = "own" /\ record # "none" ->
              \/ facts' = "new" /\ recFacts' = "new"
              \/ facts' = (IF Design = "ignore-save" THEN "new" ELSE "old") /\ recFacts' = "old"
         [] OTHER -> facts' = "new" /\ UNCHANGED recFacts
    /\ UNCHANGED <<pc, card, home, same, record, whole, handle, taken, hurt, again, name>>

\* claim_part, for Resume, Try again and every start of a transfer.
Claim ==
    /\ pc = "idle" /\ Whose # "cannot-tell"
    /\ LET w == Whose IN
       /\ pc' = (IF w = "own" /\ whole /\ record = "held" /\ Design # "again" THEN "finished" ELSE "claimed")
       /\ again' = (again \/ (w = "own" /\ whole /\ record = "held" /\ pc' = "claimed"))
       /\ name' = IF w = "not-own" THEN "free" ELSE name
       /\ home' = IF w = "not-own" THEN "none" ELSE home
       /\ record' = IF w = "own" \/ Design = "no-record" THEN record ELSE "zero"
       /\ whole' = (w = "own" /\ whole)
       /\ recFacts' = IF w = "own" THEN recFacts ELSE facts
       /\ same' = (w # "own" \/ same)
    /\ UNCHANGED <<card, facts, handle, taken, hurt>>

\* open_download_part looks once more, and later steps work on the open file, never on the name.
Open ==
    /\ pc = "claimed" /\ Whose \in {"own", "nobody"}
    /\ home' = (IF home = "none" THEN "own" ELSE home) /\ handle' = home' /\ pc' = "open" /\ same' = TRUE
    /\ UNCHANGED <<card, record, whole, facts, recFacts, taken, hurt, again, name>>
OpenRefused == pc = "claimed" /\ Whose = "not-own" /\ pc' = "idle"
    /\ UNCHANGED <<card, home, same, record, whole, facts, recFacts, handle, taken, hurt, again, name>>
\* start_from_zero, then set_len: only for a start from 0.
Empty ==
    /\ pc = "open" /\ record # "held"
    /\ hurt' = (hurt \/ handle = "foreign")
    /\ whole' = FALSE /\ pc' = "writing"
    /\ UNCHANGED <<card, home, same, record, facts, recFacts, handle, taken, again, name>>
Write == pc \in {"open", "writing"} /\ (pc = "open" => record = "held") /\ whole' = TRUE /\ pc' = "full"
    /\ hurt' = (hurt \/ handle = "foreign")
    /\ UNCHANGED <<card, home, same, record, facts, recFacts, handle, taken, again, name>>
\* finish: the record says that every byte is in before the file moves. It describes only the file that was opened.
Record == pc = "full" /\ pc' = "idle" /\ handle' = "none"
    /\ record' = (IF record # "none" /\ same THEN "held" ELSE record) /\ recFacts' = (IF same THEN facts ELSE recFacts)
    /\ UNCHANGED <<card, home, same, whole, facts, taken, hurt, again, name>>

\* Remove with its files, and Start over: only a file that is known is deleted.
Remove == pc = "idle" /\ pc' = "removed"
    /\ home' = (IF Whose = "own" THEN "none" ELSE home) /\ hurt' = (hurt \/ (Whose = "own" /\ home = "foreign"))
    /\ UNCHANGED <<card, same, record, whole, facts, recFacts, handle, taken, again, name>>

Next == CardOut \/ CardIn \/ Kill \/ Swap \/ Probe \/ Claim \/ Open \/ OpenRefused \/ Empty \/ Write \/ Record \/ Remove \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

NeverHurt == ~hurt
\* A file that is all there and known is never downloaded a second time.
NeverTwice == ~again
\* The untouched part of a download goes with it.
NothingLeft == [][(Remove /\ card = "in" /\ home = "own" /\ same) => home' = "none"]_vars
\* With the card out nothing about the row changes, so the file is known again when the card is back.
WaitsUnchanged == [][card = "out" => UNCHANGED <<facts, recFacts, record, name>>]_vars
RecordFollows == (home = "own" /\ record = "held" /\ card = "in" /\ ~taken) => recFacts = facts
\* No state is a refusal for good: with the card in, a tap always goes on.
NeverStuck == (pc = "idle" /\ card = "in") => ENABLED Claim
====
