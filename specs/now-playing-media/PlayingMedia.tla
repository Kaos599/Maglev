--------------------------- MODULE PlayingMedia ---------------------------
\* The mark beside the file that plays in the browser's Files tray.
\* Two frames play media: the page itself and a player inside it. Each has its own channel to Maglev.
\* One action is one message handled, or one step of the script in a frame.
EXTENDS Naturals, Sequences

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
  plays,    \* frame -> files that really play
  sure,     \* frame -> files the frame can name: decided while that player was the only one
  due,      \* frame -> TRUE while its script has a report to send
  wire,     \* frame -> messages on the way to Maglev, oldest first
  known,    \* frame -> rows Maglev holds for it
  from,     \* frame -> the document those rows were reported for
  stale,    \* TRUE while the tray has not been told about the last change
  marked,   \* rows the tray marks
  draws,    \* tray updates since the last pause between two updates
  trace     \* TRUE once the page could have seen Maglev

vars == <<page, alive, bound, binding, loaded, plays, sure, due, wire, known, from, stale, marked, draws, trace>>

TypeOK ==
  /\ page \in 1..2 /\ alive \subseteq Frames
  /\ bound \in [Frames -> 1..2] /\ binding \in [Frames -> BOOLEAN]
  /\ loaded \in [Frames -> SUBSET Rows] /\ plays \in [Frames -> SUBSET Rows] /\ sure \in [Frames -> SUBSET Rows]
  /\ due \in [Frames -> BOOLEAN] /\ \A f \in Frames : Len(wire[f]) <= 2
  /\ known \in [Frames -> SUBSET Seen] /\ from \in [Frames -> 1..2]
  /\ stale \in BOOLEAN /\ marked \subseteq Seen /\ draws \in 0..2 /\ trace \in BOOLEAN

Empty == [f \in Frames |-> {}]
No == [f \in Frames |-> FALSE]

Init ==
  /\ page = 1 /\ alive = Frames /\ bound = [f \in Frames |-> 1] /\ binding = No
  /\ loaded = Empty /\ plays = Empty /\ sure = Empty /\ due = No
  /\ wire = [f \in Frames |-> <<>>] /\ known = Empty /\ from = [f \in Frames |-> 1]
  /\ stale = FALSE /\ marked = {} /\ draws = 0 /\ trace = FALSE

\* What the frame says. The rejected design names a file even when two players make it a guess.
Told(f) == IF DESIGN = "guess" /\ plays[f] # {} /\ ~(plays[f] \subseteq sure[f])
           THEN {CHOOSE r \in loaded[f] : TRUE}
           ELSE plays[f] \cap sure[f]

\* A player fetches its playlist. The frame can only tell which file is whose while it holds one player.
PlayerLoads(f, r) ==
  /\ f \in alive /\ r \notin loaded[f]
  /\ loaded' = [loaded EXCEPT ![f] = @ \cup {r}]
  /\ sure' = IF loaded[f] = {} THEN [sure EXCEPT ![f] = {r}] ELSE sure
  /\ UNCHANGED <<page, alive, bound, binding, plays, due, wire, known, from, stale, marked, draws, trace>>

PlayOrPause(f, r) ==
  /\ f \in alive /\ r \in loaded[f]
  /\ plays' = [plays EXCEPT ![f] = IF r \in @ THEN @ \ {r} ELSE @ \cup {r}]
  /\ due' = [due EXCEPT ![f] = TRUE]
  /\ UNCHANGED <<page, alive, bound, binding, loaded, sure, wire, known, from, stale, marked, draws, trace>>

\* The player asks for a variant playlist or a segment. The rejected design took that request for what plays.
PlayerRequests(f) ==
  /\ f \in alive /\ plays[f] # {}
  /\ IF DESIGN = "request" /\ known[f] # {}
       THEN known' = [known EXCEPT ![f] = {Hidden}] /\ stale' = TRUE
       ELSE UNCHANGED <<known, stale>>
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, sure, due, wire, from, marked, draws, trace>>

\* The script's timer: everything since the last report goes out as one message.
FrameReports(f) ==
  /\ f \in alive /\ due[f] /\ Len(wire[f]) < 1
  /\ due' = [due EXCEPT ![f] = FALSE]
  /\ wire' = [wire EXCEPT ![f] = Append(@, [doc |-> bound[f], rows |-> Told(f), gone |-> FALSE])]
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, sure, known, from, stale, marked, draws, trace>>

InnerFrameGoes ==
  /\ "inner" \in alive /\ alive' = alive \ {"inner"}
  /\ loaded' = [loaded EXCEPT !["inner"] = {}] /\ plays' = [plays EXCEPT !["inner"] = {}]
  /\ sure' = [sure EXCEPT !["inner"] = {}] /\ due' = [due EXCEPT !["inner"] = FALSE]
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
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, sure, due, trace>>

\* The page changes its address in place and keeps its players. Maglev forgets the old marks and tells every frame.
AddressChanges ==
  /\ page = 1 /\ page' = 2
  /\ known' = Empty /\ marked' = {} /\ stale' = FALSE
  /\ binding' = [f \in Frames |-> f \in alive]
  /\ trace' = (DESIGN = "pageEvent")
  /\ UNCHANGED <<alive, bound, loaded, plays, sure, due, wire, from, draws>>

\* The frame hears it. It reports again, for the new document.
FrameIsBound(f) ==
  /\ f \in alive /\ binding[f]
  /\ binding' = [binding EXCEPT ![f] = FALSE] /\ bound' = [bound EXCEPT ![f] = page]
  /\ due' = IF DESIGN = "mainOnly" /\ f = "inner" THEN due ELSE [due EXCEPT ![f] = TRUE]
  /\ UNCHANGED <<page, alive, loaded, plays, sure, wire, known, from, stale, marked, draws, trace>>

\* Maglev tells the tray, once, then waits.
TrayUpdates ==
  /\ stale /\ draws = 0 /\ stale' = FALSE /\ draws' = 1
  /\ marked' = UNION {known[f] : f \in Frames}
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, sure, due, wire, known, from, trace>>

WaitIsOver ==
  /\ draws > 0 /\ draws' = 0
  /\ UNCHANGED <<page, alive, bound, binding, loaded, plays, sure, due, wire, known, from, stale, marked, trace>>

Next ==
  \/ \E f \in Frames, r \in Rows : PlayerLoads(f, r) \/ PlayOrPause(f, r)
  \/ \E f \in Frames : PlayerRequests(f) \/ FrameReports(f) \/ MaglevReceives(f) \/ FrameIsBound(f)
  \/ InnerFrameGoes \/ AddressChanges \/ TrayUpdates \/ WaitIsOver

Spec == Init /\ [][Next]_vars

Playing == UNION {plays[f] : f \in Frames}
Certain == UNION {plays[f] \cap sure[f] : f \in Frames}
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
