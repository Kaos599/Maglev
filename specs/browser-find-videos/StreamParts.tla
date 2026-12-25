---------------------------- MODULE StreamParts ----------------------------
EXTENDS Naturals, Sequences
CONSTANT Design

\* A player asks for a main playlist (1), then one of its qualities (2), then a
\* piece of that quality (3). Another film of the same folder (4), such as a
\* short one before the main film, can be asked for at any moment. Each is
\* recognised at some later moment, in any order: an address that hides its type
\* is known only by its reply. The main playlist's text may be read at any time
\* after that, or never. The view sends rows in batches with what was read, and
\* the app folds what it holds.
Main == 1
Quality == 2
Piece == 3
Other == 4
Files == 1..4
Playlists == {Main, Quality, Other}

\* called: the main playlist's own name says it is one.
VARIABLES called, asked, page, found, read, batch, held
vars == <<called, asked, page, found, read, batch, held>>
None == [doc |-> 0, rows |-> <<>>, read |-> FALSE]
Has(s, f) == \E i \in 1..Len(s) : s[i] = f
At(s, f) == CHOOSE i \in 1..Len(s) : s[i] = f

Init == /\ called \in BOOLEAN /\ asked = <<>> /\ page = 1 /\ found = <<>>
        /\ read = FALSE /\ batch = None /\ held = None

Ask(f) == /\ ~Has(asked, f)
          /\ f \in {Quality, Piece} => Has(asked, f - 1)
          /\ asked' = Append(asked, f)
          /\ UNCHANGED <<called, page, found, read, batch, held>>

Recognise(f) == /\ Has(asked, f) /\ ~Has(found, f)
                /\ found' = Append(found, f)
                /\ UNCHANGED <<called, asked, page, read, batch, held>>

Read == /\ ~read /\ Has(found, Main) /\ read' = TRUE
        /\ UNCHANGED <<called, asked, page, found, batch, held>>

\* A stream claims a file asked for after it. The claim is worked out again for
\* every batch, so a file sent as a row is withdrawn when its playlist turns up,
\* and one held back returns when no playlist claims it any more.
Claimed(s) == Has(s, Main) \/ Has(s, Quality) \/ Design = "always"
Kept(f) == IF Design = "sticky" /\ held.doc = page /\ Has(held.rows, f) THEN TRUE
           ELSE f # Piece \/ ~Claimed(found)
Rows == SelectSeq(found, Kept)

Send == /\ batch = None
        /\ held # [doc |-> page, rows |-> Rows, read |-> read]
        /\ batch' = [doc |-> page, rows |-> Rows, read |-> read]
        /\ UNCHANGED <<called, asked, page, found, read, held>>

Deliver == /\ batch # None
           /\ held' = IF batch.doc = page \/ Design = "anyPage" THEN batch ELSE held
           /\ batch' = None
           /\ UNCHANGED <<called, asked, page, found, read>>

\* A frame that only named the playlist goes away. The piece was really asked for.
Withdraw(f) == /\ f # Piece /\ Has(found, f)
               /\ found' = SelectSeq(found, LAMBDA x : x # f)
               /\ UNCHANGED <<called, asked, page, read, batch, held>>

Navigate == /\ page < 2 /\ page' = page + 1
            /\ asked' = <<>> /\ found' = <<>> /\ read' = FALSE /\ held' = None
            /\ UNCHANGED <<called, batch>>

Next == \/ (\E f \in Files : Ask(f) \/ Recognise(f) \/ Withdraw(f))
        \/ Read \/ Send \/ Deliver \/ Navigate \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

\* The list. A quality folds into the main playlist once that one was read. Until
\* then a main playlist whose name says so stands for all of its folder. The
\* rejected designs let the first row, or the first one asked for, stand for the
\* others, or go on trusting the name after the text said otherwise.
Before(s, f) == \E g \in Playlists : Has(s, g) /\ g # f /\ At(s, g) < At(s, f)
Folded(h, f) ==
    /\ f \in Playlists
    /\ \/ Design = "arrival" /\ Before(h.rows, f)
       \/ Design = "order" /\ \E g \in Playlists : Has(h.rows, g) /\ g # f /\ At(asked, g) < At(asked, f)
       \/ Has(h.rows, Main) /\ f = Quality /\ h.read
       \/ Has(h.rows, Main) /\ f # Main /\ called /\ (~h.read \/ Design = "cover")
Shown == {f \in Files : Has(held.rows, f) /\ ~Folded(held, f)}
\* The last batch arrived and holds everything recognised so far.
Settled == batch = None /\ held = [doc |-> page, rows |-> Rows, read |-> read]

MainStands == (Settled /\ Has(found, Main)) => Main \in Shown
OtherStands == (Settled /\ Has(found, Other) /\ (read \/ ~called)) => Other \in Shown
QualityFolded == (Settled /\ Has(found, Main) /\ (read \/ called)) => Quality \notin Shown
PieceFolded == (Settled /\ (Has(found, Main) \/ Has(found, Quality))) => Piece \notin Shown
FileOffered == (Settled /\ Has(found, Piece) /\ ~Has(found, Main) /\ ~Has(found, Quality)) => Piece \in Shown
OnePage == held.doc \in {0, page}
=============================================================================
