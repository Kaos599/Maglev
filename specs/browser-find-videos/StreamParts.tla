---------------------------- MODULE StreamParts ----------------------------
EXTENDS Naturals, Sequences
CONSTANT Design

\* A player asks for a main playlist (1), then one of its qualities (2), then a
\* piece of that quality (3). Each is recognised at some later moment, in any
\* order: an address that hides its type is known only by its reply. The view
\* sends rows in batches, and the app folds what it holds.
Main == 1
Quality == 2
Piece == 3
Files == 1..3

VARIABLES asked, page, found, batch, held
vars == <<asked, page, found, batch, held>>
None == [doc |-> 0, rows |-> <<>>]
Has(s, f) == \E i \in 1..Len(s) : s[i] = f
At(s, f) == CHOOSE i \in 1..Len(s) : s[i] = f

Init == asked = 0 /\ page = 1 /\ found = <<>> /\ batch = None /\ held = None

Ask == /\ asked < 3 /\ asked' = asked + 1
       /\ UNCHANGED <<page, found, batch, held>>

Recognise(f) == /\ f <= asked /\ ~Has(found, f)
                /\ found' = Append(found, f)
                /\ UNCHANGED <<asked, page, batch, held>>

\* A stream claims a file asked for after it. The claim is worked out again for
\* every batch, so a file sent as a row is withdrawn when its playlist turns up,
\* and one held back returns when no playlist claims it any more.
Claimed(s) == Has(s, Main) \/ Has(s, Quality) \/ Design = "always"
Kept(f) == IF Design = "sticky" /\ held.doc = page /\ Has(held.rows, f) THEN TRUE
           ELSE f # Piece \/ ~Claimed(found)

Send == /\ batch = None
        /\ LET rows == SelectSeq(found, Kept) IN
             /\ ~(held.doc = page /\ held.rows = rows)
             /\ batch' = [doc |-> page, rows |-> rows]
        /\ UNCHANGED <<asked, page, found, held>>

Deliver == /\ batch # None
           /\ held' = IF batch.doc = page \/ Design = "anyPage" THEN batch ELSE held
           /\ batch' = None
           /\ UNCHANGED <<asked, page, found>>

\* A frame that only named the playlist goes away. The piece was really asked for.
Withdraw(f) == /\ f # Piece /\ Has(found, f)
               /\ found' = SelectSeq(found, LAMBDA x : x # f)
               /\ UNCHANGED <<asked, page, batch, held>>

Navigate == /\ page < 2 /\ page' = page + 1
            /\ asked' = 0 /\ found' = <<>> /\ held' = None
            /\ UNCHANGED batch

Next == \/ Ask \/ (\E f \in Files : Recognise(f) \/ Withdraw(f))
        \/ Send \/ Deliver \/ Navigate \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

\* The list: a playlist asked for after another one in its folder folds into it.
Folded(s, f) == /\ f = Quality /\ Has(s, Main)
                /\ (Design = "arrival" => At(s, Main) < At(s, Quality))
Lost(s, f) == /\ Design = "arrival" /\ f = Main /\ Has(s, Quality)
              /\ At(s, Quality) < At(s, Main)
Shown == {f \in Files : Has(held.rows, f) /\ ~Folded(held.rows, f) /\ ~Lost(held.rows, f)}
\* The last batch arrived and holds everything recognised so far.
Settled == /\ batch = None /\ held.doc = page
           /\ held.rows = SelectSeq(found, Kept)

MainStands == (Settled /\ Has(found, Main)) => (Main \in Shown /\ Quality \notin Shown)
PieceFolded == (Settled /\ (Has(found, Main) \/ Has(found, Quality))) => Piece \notin Shown
FileOffered == (Settled /\ Has(found, Piece) /\ ~Has(found, Main) /\ ~Has(found, Quality)) => Piece \in Shown
OnePage == held.doc \in {0, page}
=============================================================================
