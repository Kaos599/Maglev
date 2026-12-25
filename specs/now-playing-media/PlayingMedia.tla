--------------------------- MODULE PlayingMedia ---------------------------
\* The mark beside the file that plays in the browser's Files tray.
\* Two frames play media: the page itself and a player inside it. Each has its own channel to Maglev.
\* One action is one message handled, or one step of the script in a frame.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS DESIGN \* "shipped", or one of the rejected designs named in the .cfg files

Frames == {"page", "inner"}
Rows == {"A", "B"}      \* files the tray lists
Hidden == "variant"     \* a playlist the tray folds behind its master
Seen == Rows \cup {Hidden}

VARIABLES
  page,     \* which document the tab shows: 1, or 2 after a history change
  alive,    \* frames that still exist
  bound,    \* frame -> the document its script reports for
  binding,  \* frame -> TRUE while Maglev's "this is now document 2" is on its way
  loaded,   \* frame -> files its players hold, playing or not
  seen,     \* frame -> files whose playlist was fetched there, for a player or ahead of one
  plays,    \* frame -> files that really play
  name,     \* frame -> what the script calls the player of each file, "none" until it is decided
  due,      \* frame -> TRUE while its script has a report to send
  wire,     \* frame -> messages on the way to Maglev, oldest first
  known,    \* frame -> rows Maglev holds for it
  from,     \* frame -> the document those rows were reported for
  stale,    \* TRUE while the tray has not been told about the last change
  marked,   \* rows the tray marks
  draws,    \* tray updates since the last pause between two updates
  trace     \* TRUE once the page could have seen Maglev

vars == <<page, alive, bound, binding, loaded, seen, plays, name, due, wire, known, from, stale, marked, draws, trace>>

TypeOK ==
  /\ page \in 1..2 /\ alive \subseteq Frames
  /\ bound \in [Frames -> 1..2] /\ binding \in [Frames -> BOOLEAN]
  /\ loaded \in [Frames -> SUBSET Rows] /\ seen \in [Frames -> SUBSET Rows] /\ plays \in [Frames -> SUBSET Rows]
  /\ name \in [Frames -> [Rows -> Rows \cup {"none"}]]
  /\ due \in [Frames -> BOOLEAN] /\ \A f \in Frames : Len(wire[f]) <= 2
  /\ known \in [Frames -> SUBSET Seen] /\ from \in [Frames -> 1..2]
  /\ stale \in BOOLEAN /\ marked \subseteq Seen /\ draws \in 0..2 /\ trace \in BOOLEAN

Empty == [f \in Frames |-> {}]
No == [f \in Frames |-> FALSE]
Unnamed == [r \in Rows |-> "none"]
\* The page can hold two players, the frame inside it one. That is enough for every rule here.
Files(f) == IF f = "page" THEN Rows ELSE {"B"}

Init ==
  /\ page = 1 /\ alive = Frames /\ bound = [f \in Frames |-> 1] /\ binding = No
  /\ loaded = Empty /\ seen = Empty /\ plays = Empty /\ name = [f \in Frames |-> Unnamed] /\ due = No
  /\ wire = [f \in Frames |-> <<>>] /\ known = Empty /\ from = [f \in Frames |-> 1]
  /\ stale = FALSE /\ marked = {} /\ draws = 0 /\ trace = FALSE

\* What the frame says: the names of the players that play. One without a name is left out.
Told(f) == {name[f][r] : r \in plays[f]} \ {"none"}

PlayerOpens(f, r) ==
  /\ f \in alive /\ r \in Files(f) \ loaded[f]
  /\ loaded' = [loaded EXCEPT ![f] = @ \cup {r}]
  /\ UNCHANGED <<page, alive, bound, binding, seen, plays, name, due, wire, known, from, stale, marked, draws, trace>>

\* The frame sees a playlist being fetched. It can't see whether a player asked for it or the page fetched it ahead.
\* The rejected design named a lone player after the first one.
PlaylistFetched(f, x) ==
  /\ f \in alive /\ x \in Files(f) \ seen[f]
  /\ seen' = [seen EXCEPT ![f] = @ \cup {x}]
  /\ name' = IF DESIGN = "firstFetched" /\ seen[f] = {} /\ Cardinality(loaded[f]) = 1
                THEN [name EXCEPT ![f] = [r \in Rows |-> IF r \in loaded[f] THEN x ELSE "none"]] ELSE name
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, due, wire, known, from, stale, marked, draws, trace>>

\* A player gets its name when it first plays: only while it is alone, and only when no other playlist could be its own.
\* Two rejected designs name it anyway: with a second player there ("guess"), or with a second playlist ("anyList").
Named(f, r) ==
  IF name[f][r] # "none" \/ DESIGN = "firstFetched" THEN name[f][r]
  ELSE IF loaded[f] = {r} /\ seen[f] = {r} THEN r
  ELSE IF DESIGN = "guess" /\ loaded[f] # {r} THEN CHOOSE x \in loaded[f] : TRUE
  ELSE IF DESIGN = "anyList" /\ loaded[f] = {r} THEN CHOOSE x \in seen[f] : TRUE
  ELSE "none"

\* A player can only play once its playlist was fetched.
PlayOrPause(f, r) ==
  /\ f \in alive /\ r \in loaded[f] \cap seen[f]
  /\ plays' = [plays EXCEPT ![f] = IF r \in @ THEN @ \ {r} ELSE @ \cup {r}]
  /\ name' = [name EXCEPT ![f][r] = Named(f, r)]
  /\ due' = [due EXCEPT ![f] = TRUE]
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, wire, known, from, stale, marked, draws, trace>>

\* The player asks for a variant playlist or a segment. The rejected design took that request for what plays.
PlayerRequests(f) ==
  /\ f \in alive /\ plays[f] # {}
  /\ IF DESIGN = "request" /\ known[f] # {}
       THEN known' = [known EXCEPT ![f] = {Hidden}] /\ stale' = TRUE
       ELSE UNCHANGED <<known, stale>>
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, plays, name, due, wire, from, marked, draws, trace>>

\* The script's timer: everything since the last report goes out as one message.
FrameReports(f) ==
  /\ f \in alive /\ due[f] /\ Len(wire[f]) < 1
  /\ due' = [due EXCEPT ![f] = FALSE]
  /\ wire' = [wire EXCEPT ![f] = Append(@, [doc |-> bound[f], rows |-> Told(f), gone |-> FALSE])]
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, plays, name, known, from, stale, marked, draws, trace>>

InnerFrameGoes ==
  /\ "inner" \in alive /\ alive' = alive \ {"inner"}
  /\ loaded' = [loaded EXCEPT !["inner"] = {}] /\ plays' = [plays EXCEPT !["inner"] = {}]
  /\ seen' = [seen EXCEPT !["inner"] = {}] /\ name' = [name EXCEPT !["inner"] = Unnamed] /\ due' = [due EXCEPT !["inner"] = FALSE]
  /\ binding' = [binding EXCEPT !["inner"] = FALSE]
  /\ wire' = [wire EXCEPT !["inner"] = Append(@, [doc |-> bound["inner"], rows |-> {}, gone |-> TRUE])]
  /\ UNCHANGED <<page, bound, known, from, stale, marked, draws, trace>>

\* Maglev handles one message. A report for another document is dropped.
MaglevReceives(f) ==
  /\ wire[f] # <<>>
  /\ LET m == Head(wire[f])
         taken == IF m.gone THEN DESIGN # "keepGone" ELSE m.doc = page \/ DESIGN = "late"
     IN /\ known' = IF taken THEN [known EXCEPT ![f] = m.rows] ELSE known
        /\ from' = IF taken THEN [from EXCEPT ![f] = m.doc] ELSE from
        /\ IF DESIGN = "every" /\ taken /\ draws < 2
             THEN draws' = draws + 1 /\ marked' = UNION {known'[g] : g \in Frames} /\ stale' = FALSE
             ELSE stale' = (stale \/ known' # known) /\ UNCHANGED <<draws, marked>>
  /\ wire' = [wire EXCEPT ![f] = Tail(@)]
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, plays, name, due, trace>>

\* The page changes its address in place and keeps its players. Maglev forgets the old marks and tells every frame.
AddressChanges ==
  /\ page = 1 /\ page' = 2
  /\ known' = Empty /\ marked' = {} /\ stale' = FALSE
  /\ binding' = [f \in Frames |-> f \in alive]
  /\ trace' = (DESIGN = "pageEvent")
  /\ UNCHANGED <<alive, bound, loaded, seen, plays, name, due, wire, from, draws>>

\* The frame hears it. It reports again, for the new document.
FrameIsBound(f) ==
  /\ f \in alive /\ binding[f]
  /\ binding' = [binding EXCEPT ![f] = FALSE] /\ bound' = [bound EXCEPT ![f] = page]
  /\ due' = IF DESIGN = "mainOnly" /\ f = "inner" THEN due ELSE [due EXCEPT ![f] = TRUE]
  /\ UNCHANGED <<page, alive, loaded, seen, plays, name, wire, known, from, stale, marked, draws, trace>>

\* Maglev tells the tray, once, then waits.
TrayUpdates ==
  /\ stale /\ draws = 0 /\ stale' = FALSE /\ draws' = 1
  /\ marked' = UNION {known[f] : f \in Frames}
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, plays, name, due, wire, known, from, trace>>

WaitIsOver ==
  /\ draws > 0 /\ draws' = 0
  /\ UNCHANGED <<page, alive, bound, binding, loaded, seen, plays, name, due, wire, known, from, stale, marked, trace>>

Next ==
  \/ \E f \in Frames, r \in Rows : PlayerOpens(f, r) \/ PlaylistFetched(f, r) \/ PlayOrPause(f, r)
  \/ \E f \in Frames : PlayerRequests(f) \/ FrameReports(f) \/ MaglevReceives(f) \/ FrameIsBound(f)
  \/ InnerFrameGoes \/ AddressChanges \/ TrayUpdates \/ WaitIsOver

Spec == Init /\ [][Next]_vars

Playing == UNION {plays[f] : f \in Frames}
Certain == UNION {{r \in plays[f] : name[f][r] = r} : f \in Frames}
\* Nothing is on its way: what the tray shows now is what it keeps showing.
Quiet == ~stale /\ \A f \in Frames : ~due[f] /\ ~binding[f] /\ wire[f] = <<>>

\* A row stays marked only while its file plays, and a hidden playlist is never marked.
OnlyWhatPlays == Quiet => marked \subseteq Playing
\* A file the frame can name keeps its mark: through requests, address changes and other frames.
KeepsMark == Quiet => Certain \subseteq marked
\* What Maglev holds was reported for the page it shows.
ThisPage == \A f \in Frames : known[f] # {} => from[f] = page
\* However often a page starts and stops a player, the tray redraws once per wait.
OneRedraw == draws <= 1
\* Nothing Maglev does here can be seen by the page.
NoTrace == ~trace
=============================================================================
