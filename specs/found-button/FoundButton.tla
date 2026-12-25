---------------------------- MODULE FoundButton ----------------------------
(* The browser's Found button: a download arrow whose sign follows the downloads
   you started from the page in front. Three of its signs remember something:
   the warning stays until you open the list, the check stays a few seconds,
   and neither may come from a download of an earlier day, nor from one whose
   removal you undo.
   The rule worth checking: a failure you were not shown never goes quiet, and
   one you were shown does not come back until it fails again. *)

CONSTANTS
  Downloads,  \* a few example downloads; the .cfg sets it, e.g. {"a", "b"}
  DESIGN      \* which design to check: "shipped" (FoundButton.cfg) or one that was rejected

VARIABLES
  home,       \* the page each download was started from
  old,        \* downloads that were in Transfers before Maglev opened
  engine,     \* what each download does now, in the engine
  hidden,     \* removed in Transfers, while Undo can still bring it back; the engine keeps it until then
  rows,       \* what the app last heard about each download
  known,      \* downloads whose page the app knows; the button follows no other
  front,      \* the page in front: 1, 2, or 0 for a blank tab or a closed browser, with no button
  failed,     \* remembered: failures not shown in an opened list yet
  ticked,     \* remembered: downloads whose check is still up
  opened,     \* downloads that failed when a list was opened; only a rejected design reads it
  owed,       \* only for the rules: failures of this run you have not opened the list on
  fresh       \* only for the rules: downloads that finished in this run a moment ago

vars == <<home, old, engine, hidden, rows, known, front, failed, ticked, opened, owed, fresh>>

Pages == {1, 2}
States == {"none", "running", "stopped", "broken", "done", "gone"}

TypeOK ==
  /\ home \in [Downloads -> Pages]
  /\ old \subseteq Downloads
  /\ engine \in [Downloads -> States]
  /\ rows \in [Downloads -> States]
  /\ hidden \subseteq Downloads
  /\ known \subseteq Downloads
  /\ front \in {0} \cup Pages
  /\ failed \subseteq Downloads /\ ticked \subseteq Downloads /\ opened \subseteq Downloads
  /\ owed \subseteq Downloads /\ fresh \subseteq Downloads

\* Maglev has just opened and has heard nothing. An old download can be in any state.
Init ==
  /\ home \in [Downloads -> Pages]
  /\ old \in SUBSET Downloads
  /\ engine \in [Downloads -> {"none", "running", "stopped", "broken", "done"}]
  /\ \A d \in Downloads : (engine[d] = "none") <=> (d \notin old)
  /\ rows = [d \in Downloads |-> "none"]
  /\ hidden = {}
  /\ known = old  \* the engine saved the page of these
  /\ front = 1
  /\ failed = {} /\ ticked = {} /\ opened = {} /\ owed = {} /\ fresh = {}

\* ---- the engine ----

Moves(d, from, to) ==
  /\ engine[d] = from
  /\ d \in old => rows[d] # "none"  \* the first list arrives before an old download changes
  /\ engine' = [engine EXCEPT ![d] = to]
  /\ owed' = IF to = "broken" THEN owed \cup {d} ELSE owed \ {d}
  /\ fresh' = IF to = "done" THEN fresh \cup {d} ELSE fresh \ {d}
  /\ hidden' = IF to = "gone" THEN hidden \ {d} ELSE hidden
  /\ known' = IF from = "none" THEN known \cup {d} ELSE known
  /\ UNCHANGED <<home, old, rows, front, failed, ticked, opened>>

\* You start it from the page in front, and the app notes that page. The engine may have saved another one: a player in a
\* blog has the address of the video's own site.
YouStart(d) == home[d] = front /\ Moves(d, "none", "running")
YouPause(d) == Moves(d, "running", "stopped")
YouResume(d) == Moves(d, "stopped", "running")
\* Try again, or Download again on a finished one.
YouRunAgain(d) == Moves(d, "broken", "running") \/ Moves(d, "done", "running")
\* A new try runs long enough for the app to hear of it before it ends the same way. That holds while a browser screen
\* is there and Maglev is in front. "notListening" is what happens otherwise.
Breaks(d) == (rows[d] # "broken" \/ DESIGN = "notListening") /\ Moves(d, "running", "broken")
Finishes(d) == (rows[d] # "done" \/ DESIGN = "notListening") /\ Moves(d, "running", "done")

\* Remove in Transfers takes the row away. The engine drops the download once Undo is gone.
YouRemove(d) ==
  /\ rows[d] \notin {"none", "gone"} /\ engine[d] # "gone" /\ d \notin hidden
  /\ hidden' = hidden \cup {d}
  /\ UNCHANGED <<home, old, engine, rows, known, front, failed, ticked, opened, owed, fresh>>
YouUndo(d) ==
  /\ d \in hidden
  /\ hidden' = hidden \ {d}
  /\ UNCHANGED <<home, old, engine, rows, known, front, failed, ticked, opened, owed, fresh>>
RemovalEnds(d) == d \in hidden /\ Moves(d, engine[d], "gone")

\* ---- the app ----

\* What the app hears of each download. One hidden for Undo is still heard as it is; it is only left out of the sign.
Told == [d \in Downloads |-> IF DESIGN = "undoIsNew" /\ d \in hidden THEN "gone" ELSE engine[d]]

\* Downloads now in this state whose mark is up: it was up already, or they came to the state in this run.
Marked(marks, state) ==
  {d \in Downloads :
    /\ Told[d] = state
    /\ \/ (rows[d] = state /\ d \in marks)
       \/ (rows[d] # state /\ (rows[d] # "none" \/ d \notin old \/ DESIGN = "marksOld"))}

\* The list of downloads arrives, whatever page or tab is on screen.
AppHears ==
  /\ rows # Told
  /\ rows' = Told
  /\ failed' = Marked(failed, "broken") \ (IF DESIGN = "openedForGood" THEN opened ELSE {})
  /\ ticked' = Marked(ticked, "done")
  /\ UNCHANGED <<home, old, engine, hidden, known, front, opened, owed, fresh>>

\* The list of the page in front opens, from the button, the menu or a notice.
YouOpenList ==
  /\ front # 0
  /\ LET here == IF DESIGN = "opensAll" THEN Downloads ELSE {d \in known : home[d] = front}
         mine == {d \in Downloads : home[d] = front}
     IN /\ failed' = failed \ here
        /\ opened' = opened \cup (failed \cap here)
        /\ owed' = owed \ (failed \cap mine)
  /\ UNCHANGED <<home, old, engine, hidden, rows, known, front, ticked, fresh>>

\* A link, Back, another tab or a blank tab.
YouChangePage(p) ==
  /\ p # front
  /\ front' = p
  /\ failed' = IF DESIGN = "pageForgets" THEN {} ELSE failed
  /\ UNCHANGED <<home, old, engine, hidden, rows, known, ticked, opened, owed, fresh>>

\* The last browser screen goes: Back out of it, or a start in Add a link while the Browser tab is hidden. The tabs
\* are kept, so opening it again is YouChangePage. The pages of a private session are forgotten here; the model has none.
YouCloseBrowser ==
  /\ front' = 0
  /\ known' = IF DESIGN = "closeForgets" THEN known \cap old ELSE known
  /\ UNCHANGED <<home, old, engine, hidden, rows, failed, ticked, opened, owed, fresh>>

CheckTimesOut(d) ==
  /\ d \in ticked
  /\ ticked' = ticked \ {d}
  /\ fresh' = fresh \ {d}
  /\ UNCHANGED <<home, old, engine, hidden, rows, known, front, failed, opened, owed>>

Next ==
  \/ \E d \in Downloads :
       \/ YouStart(d) \/ YouPause(d) \/ YouResume(d) \/ YouRunAgain(d)
       \/ YouRemove(d) \/ YouUndo(d) \/ RemovalEnds(d)
       \/ Breaks(d) \/ Finishes(d) \/ CheckTimesOut(d)
  \/ AppHears
  \/ YouOpenList
  \/ YouCloseBrowser
  \/ \E p \in {0} \cup Pages : YouChangePage(p)

Spec == Init /\ [][Next]_vars /\ \A d \in Downloads : WF_vars(CheckTimesOut(d))

\* ---- the sign ----

Mine == {d \in Downloads : home[d] = front /\ d \notin hidden}
\* What the button can speak of: it follows only downloads whose page the app knows.
Followed == Mine \cap known
Says(state) == \E d \in Followed : rows[d] = state
Warns == IF DESIGN = "stateOnly" THEN Says("broken") ELSE Followed \cap failed # {}

Sign ==
  IF Warns THEN "failed"
  ELSE IF Says("running") THEN "downloading"
  ELSE IF Says("stopped") THEN "waiting"
  ELSE IF Followed \cap ticked # {} THEN "finished"
  ELSE "found"

\* ---- the rules ----

\* The app has heard everything there is to hear.
Heard == rows = Told

\* A failure you have not opened the list on shows whenever its page is in front, also after the browser was closed.
FailureStays == Heard /\ Mine \cap owed # {} => Sign = "failed"
\* A warning always stands for a failure of this run that you have not opened the list on.
WarningIsNews == Heard /\ Sign = "failed" => Mine \cap owed # {}
\* A check always stands for a download that finished in this run a moment ago.
CheckIsNews == Heard /\ Sign = "finished" => Mine \cap fresh # {}
\* The check never stays.
CheckEnds == \A d \in Downloads : (d \in ticked) ~> (d \notin ticked)
=============================================================================
