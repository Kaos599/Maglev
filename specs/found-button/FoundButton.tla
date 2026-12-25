---------------------------- MODULE FoundButton ----------------------------
(* The browser's Found button: a download arrow whose sign follows the downloads
   you started from the page in front. Three of its signs remember something:
   the warning stays until you open the list, the check stays a few seconds,
   and neither may come from a download of an earlier day.
   The rule worth checking: a failure you were not shown never goes quiet, and
   one you were shown does not come back until it fails again. *)

CONSTANTS
  Downloads,  \* a few example downloads; the .cfg sets it, e.g. {"a", "b"}
  DESIGN      \* which design to check: "shipped" (FoundButton.cfg) or one that was rejected

VARIABLES
  home,       \* the page each download was started from
  old,        \* downloads that were in Transfers before Maglev opened
  engine,     \* what each download does now, in the engine
  rows,       \* what the app last heard about each download
  front,      \* the page in front: 1, 2, or 0 for a blank tab with no button
  failed,     \* remembered: failures not shown in an opened list yet
  ticked,     \* remembered: downloads whose check is still up
  opened,     \* downloads that failed when a list was opened; only a rejected design reads it
  owed,       \* only for the rules: failures of this run you have not opened the list on
  fresh       \* only for the rules: downloads that finished in this run a moment ago

vars == <<home, old, engine, rows, front, failed, ticked, opened, owed, fresh>>

Pages == {1, 2}
States == {"none", "running", "stopped", "broken", "done", "gone"}

TypeOK ==
  /\ home \in [Downloads -> Pages]
  /\ old \subseteq Downloads
  /\ engine \in [Downloads -> States]
  /\ rows \in [Downloads -> States]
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
  /\ front = 1
  /\ failed = {} /\ ticked = {} /\ opened = {} /\ owed = {} /\ fresh = {}

\* ---- the engine ----

Moves(d, from, to) ==
  /\ engine[d] = from
  /\ d \in old => rows[d] # "none"  \* the first list arrives before an old download changes
  /\ engine' = [engine EXCEPT ![d] = to]
  /\ owed' = IF to = "broken" THEN owed \cup {d} ELSE owed \ {d}
  /\ fresh' = IF to = "done" THEN fresh \cup {d} ELSE fresh \ {d}
  /\ UNCHANGED <<home, old, rows, front, failed, ticked, opened>>

\* You start it from the page in front.
YouStart(d) == home[d] = front /\ Moves(d, "none", "running")
YouPause(d) == Moves(d, "running", "stopped")
YouResume(d) == Moves(d, "stopped", "running")
\* Try again, or Download again on a finished one.
YouRunAgain(d) == Moves(d, "broken", "running") \/ Moves(d, "done", "running")
\* A new try runs long enough for the app to hear of it before it ends the same way.
Breaks(d) == rows[d] # "broken" /\ Moves(d, "running", "broken")
Finishes(d) == rows[d] # "done" /\ Moves(d, "running", "done")
YouRemove(d) == engine[d] \notin {"none", "gone"} /\ Moves(d, engine[d], "gone")

\* ---- the app ----

\* Downloads now in this state whose mark is up: it was up already, or they came to the state in this run.
Marked(marks, state) ==
  {d \in Downloads :
    /\ engine[d] = state
    /\ \/ (rows[d] = state /\ d \in marks)
       \/ (rows[d] # state /\ (rows[d] # "none" \/ d \notin old \/ DESIGN = "marksOld"))}

\* The list of downloads arrives, whatever is on screen.
AppHears ==
  /\ rows # engine
  /\ rows' = engine
  /\ failed' = Marked(failed, "broken") \ (IF DESIGN = "openedForGood" THEN opened ELSE {})
  /\ ticked' = Marked(ticked, "done")
  /\ UNCHANGED <<home, old, engine, front, opened, owed, fresh>>

\* The list of the page in front opens, from the button, the menu or a notice.
YouOpenList ==
  /\ front # 0
  /\ LET here == IF DESIGN = "opensAll" THEN Downloads ELSE {d \in Downloads : home[d] = front}
         mine == {d \in Downloads : home[d] = front}
     IN /\ failed' = failed \ here
        /\ opened' = opened \cup (failed \cap here)
        /\ owed' = owed \ (failed \cap mine)
  /\ UNCHANGED <<home, old, engine, rows, front, ticked, fresh>>

\* A link, Back, another tab or a blank tab.
YouChangePage(p) ==
  /\ p # front
  /\ front' = p
  /\ failed' = IF DESIGN = "pageForgets" THEN {} ELSE failed
  /\ UNCHANGED <<home, old, engine, rows, ticked, opened, owed, fresh>>

CheckTimesOut(d) ==
  /\ d \in ticked
  /\ ticked' = ticked \ {d}
  /\ fresh' = fresh \ {d}
  /\ UNCHANGED <<home, old, engine, rows, front, failed, opened, owed>>

Next ==
  \/ \E d \in Downloads :
       \/ YouStart(d) \/ YouPause(d) \/ YouResume(d) \/ YouRunAgain(d) \/ YouRemove(d)
       \/ Breaks(d) \/ Finishes(d) \/ CheckTimesOut(d)
  \/ AppHears
  \/ YouOpenList
  \/ \E p \in {0} \cup Pages : YouChangePage(p)

Spec == Init /\ [][Next]_vars /\ \A d \in Downloads : WF_vars(CheckTimesOut(d))

\* ---- the sign ----

Mine == {d \in Downloads : home[d] = front}
Says(state) == \E d \in Mine : rows[d] = state
Warns == IF DESIGN = "stateOnly" THEN Says("broken") ELSE Mine \cap failed # {}

Sign ==
  IF Warns THEN "failed"
  ELSE IF Says("running") THEN "downloading"
  ELSE IF Says("stopped") THEN "waiting"
  ELSE IF Mine \cap ticked # {} THEN "finished"
  ELSE "found"

\* ---- the rules ----

\* The app has heard everything there is to hear.
Heard == rows = engine

\* A failure you have not opened the list on shows whenever its page is in front.
FailureStays == Heard /\ Mine \cap owed # {} => Sign = "failed"
\* A warning always stands for a failure of this run that you have not opened the list on.
WarningIsNews == Heard /\ Sign = "failed" => Mine \cap owed # {}
\* A check always stands for a download that finished in this run a moment ago.
CheckIsNews == Heard /\ Sign = "finished" => Mine \cap fresh # {}
\* The check never stays.
CheckEnds == \A d \in Downloads : (d \in ticked) ~> (d \notin ticked)
=============================================================================
