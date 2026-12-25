-------------------------- MODULE FoundRescan --------------------------
CONSTANT Design
\* The Files list over Scan again. "a" and "b" are listed at first, the page has "c" too.
\* native: what the view holds. gone: removed by the person. ticked: selected rows.
VARIABLES native, gone, ticked, scanning, lost, silent
vars == <<native, gone, ticked, scanning, lost, silent>>
Files == {"a", "b", "c"}
Listed == native \ gone
Init == /\ native = {"a", "b"} /\ gone = {} /\ ticked = {}
        /\ scanning = FALSE /\ lost = {} /\ silent = FALSE
Tick == /\ \E f \in Listed \ ticked : ticked' = ticked \cup {f}
        /\ UNCHANGED <<native, gone, scanning, lost, silent>>
Remove == /\ \E f \in Listed : gone' = gone \cup {f} /\ ticked' = ticked \ {f}
          /\ UNCHANGED <<native, scanning, lost, silent>>
Undo == /\ \E f \in gone : gone' = gone \ {f}
        /\ UNCHANGED <<native, ticked, scanning, lost, silent>>
\* lost: a row or a tick that was there before the scan and is not there after it.
\* silent: a removed file came back although others were listed.
Scan == /\ ~scanning
        /\ scanning' = TRUE
        /\ native' = IF Design = "forget" THEN {} ELSE native
        /\ gone' = IF Listed = {} \/ Design = "unhide" THEN {} ELSE gone
        /\ ticked' = IF Design = "untick" THEN {} ELSE ticked
        /\ lost' = lost \cup (Listed \ (native' \ gone')) \cup (ticked \ ticked')
        /\ silent' = (silent \/ (Listed # {} /\ gone' # gone))
Report == /\ scanning /\ scanning' = FALSE /\ native' = Files
          /\ UNCHANGED <<gone, ticked, lost, silent>>
Next == Tick \/ Remove \/ Undo \/ Scan \/ Report
Spec == Init /\ [][Next]_vars /\ WF_vars(Report)
NothingDropped == lost = {}
RemovedStay == ~silent
TicksListed == ticked \subseteq Listed
\* An empty list never stays empty after Scan again.
BringsBack == (scanning /\ Listed = {}) ~> (Listed # {} \/ gone = Files)
=============================================================================
