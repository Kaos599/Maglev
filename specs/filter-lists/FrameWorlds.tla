---------------------------- MODULE FrameWorlds ----------------------------
(* What a page's own document and the blank frames in it get from Maglev, and
   from which of the two scripts. PageBlocking.tla is about when the start
   script's part is in place; this model is about who puts in what.

   Two scripts run in a frame. The start script runs in the page's world and
   asks synchronously: it puts in the styles and the scriptlets and wraps the
   sockets. The isolated world's script asks by message, later. It gets the
   parts the start script couldn't put in: the styles when that one got no
   answer, and a copy of the few scriptlets that need nothing of the page's
   own. Two of those copies write the site's storage, which a page may be
   using already by then.

   Maglev can't tell one frame from another. It keeps a note for each address:
   whether the start scripts that asked for it got their answer ("given"), and
   whether one of them said that the page's policy let no scriptlet run
   ("told"). A blank frame has no address of its own and sends the one of the
   page around it, so all frames here share one note. The isolated world says
   when an address isn't the frame's own.

   Blocking is on for the site and there is an engine. What a site that is
   switched off gets is in PageBlocking.tla. The address may have been loaded
   in this tab before, with blocking off or under another policy, so the note
   can hold anything when the page starts. The page's own start script asks
   before any of its frames do, and begins the note anew. *)

CONSTANT
  DESIGN      \* "chosen" (FrameWorlds.cfg) or a rejected design named by its .cfg

\* "page": the document with the address. "blank": a blank frame in it that the
\* start script reaches (srcdoc). "still": one that it doesn't reach: a sandbox
\* lets no script run, or the frame still has the empty document it began with.
\* There the isolated world of the page asks for it, as for any borrowed address.
Frames == {"page", "blank", "still"}
Own    == {"page"}
Runs   == {"page", "blank"}   \* frames where the start script runs

VARIABLES
  strict,     \* the page's Content-Security-Policy forbids the scriptlets; its blank frames inherit it
  view,       \* whether the view holds the page yet: a new tab has none until the page's start reaches it
  given,      \* the note: "none", "yes", or "no" once a start script got nothing
  told,       \* the note: a start script said its scriptlets were stopped
  started,    \* frames where the start script has run
  asked,      \* frames whose isolated world has its answer
  styles,     \* frames with the site's styles
  checked,    \* frames whose sockets are wrapped
  wrote,      \* frames where the scriptlets wrote the storage, in the page's world
  wroteLate   \* frames where the isolated copies did

vars == <<strict, view, given, told, started, asked, styles, checked, wrote, wroteLate>>

TypeOK ==
  /\ strict \in BOOLEAN /\ view \in BOOLEAN /\ told \in BOOLEAN
  /\ given \in {"none", "yes", "no"}
  /\ started \subseteq Runs /\ asked \subseteq Frames
  /\ styles \subseteq Frames /\ checked \subseteq Runs
  /\ wrote \subseteq Runs /\ wroteLate \subseteq Frames

Init ==
  /\ strict \in BOOLEAN
  /\ view = FALSE
  /\ given \in {"none", "yes", "no"}
  /\ told \in (IF given = "none" THEN {FALSE} ELSE BOOLEAN)
  /\ started = {} /\ asked = {}
  /\ styles = {} /\ checked = {}
  /\ wrote = {} /\ wroteLate = {}

\* The page's start reaches the view, on the UI thread.
ViewMoves ==
  /\ ~view
  /\ view' = TRUE
  /\ UNCHANGED <<strict, given, told, started, asked, styles, checked, wrote, wroteLate>>

\* The note a start script adds to. The page's own begins a new one;
\* "noteKept" goes on with what an earlier load left.
Anew(f) == f \in Own /\ DESIGN # "noteKept"

\* The start script runs in a frame, before anything of the page does. While
\* the view holds no page, nothing can be looked up: the sockets are wrapped all
\* the same. "noPageIsOff" takes that moment for a site that is switched off.
Start(f) ==
  /\ f \in Runs \ started
  /\ f \in Own \/ "page" \in started
  /\ started' = started \cup {f}
  /\ IF view
       THEN /\ given' = IF given = "no" /\ ~Anew(f) THEN "no" ELSE "yes"
            /\ styles' = styles \cup {f}
            /\ checked' = checked \cup {f}
            /\ told' = ((told /\ ~Anew(f)) \/ strict)
            /\ wrote' = IF strict THEN wrote ELSE wrote \cup {f}
       ELSE /\ given' = "no"
            /\ told' = (told /\ ~Anew(f))
            /\ checked' = IF DESIGN = "noPageIsOff" THEN checked ELSE checked \cup {f}
            /\ UNCHANGED <<styles, wrote>>
  /\ UNCHANGED <<strict, view, asked, wroteLate>>

\* What the isolated world's answer holds, by the note as it is then.
\* "stylesByAddress" leaves the styles out whenever the start script got them
\* for this address, also for a frame no start script ever ran in.
SendsStyles(f) ==
  given # "yes" \/ (f \notin Own /\ DESIGN # "stylesByAddress")

\* The storage copies are for a document whose own scriptlets didn't run. A
\* blank frame shares the storage of the page that wrote it, so they have
\* nothing to do there. "copiesTwice" sends them every time.
SendsStorage(f) ==
  DESIGN = "copiesTwice" \/ (f \in Own /\ (given # "yes" \/ told))

\* The isolated world gets its answer. The start script came before it in every
\* document it runs in. Without a page in the view there is no answer yet, and
\* the world asks again; "noPageIsOff" gives it an empty one for good.
World(f) ==
  /\ f \in Frames \ asked
  /\ (IF f \in Runs THEN f ELSE "page") \in started
  /\ view \/ DESIGN = "noPageIsOff"
  /\ asked' = asked \cup {f}
  /\ styles' = IF view /\ SendsStyles(f) THEN styles \cup {f} ELSE styles
  /\ wroteLate' = IF view /\ SendsStorage(f) THEN wroteLate \cup {f} ELSE wroteLate
  /\ UNCHANGED <<strict, view, given, told, started, checked, wrote>>

Next == ViewMoves \/ \E f \in Frames : Start(f) \/ World(f)

Spec == Init /\ [][Next]_vars

\* Rules.

\* No frame that can open a socket is left without its checks, however early it asks.
SocketsChecked == started \subseteq checked

\* Once both scripts have had their turn, a frame has the site's styles.
StylesArrive == asked \subseteq styles

\* A storage rule runs once in a document, never a second time while the page is using what it wrote.
StorageOnce == wrote \cap wroteLate = {}

\* The late copies stay out of blank frames, which share the storage of the page.
LateInOwnOnly == wroteLate \subseteq Own

\* A page whose policy stops the scriptlets, or that asked too early, still gets its storage rules.
StorageArrives == "page" \in asked => "page" \in wrote \cup wroteLate
=============================================================================
