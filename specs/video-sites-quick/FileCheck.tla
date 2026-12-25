---- MODULE FileCheck ----
\* The check that asks a server "is this a file?", for one link, and the one quiet read of the page that may follow it.
EXTENDS Naturals
CONSTANT Design

\* What the check can come back with. "text" is JSON or a script where a file was asked for.
Unclear == {"text", "error", "noAnswer"}
Left    == {"busy", "signIn"}
Answers == {"file", "page"} \cup Unclear \cup Left

VARIABLES
    known,    \* the link may be a page of a site the reader knows
    slow,     \* the check has had its time alone and still has no answer
    check,    \* "waiting" or its answer
    read,     \* the page read: "none", "running", "found", "nothing" or "stopped"
    reads,    \* how many reads this link got
    shown     \* "checking", "video", or the answer of the check that is on screen
vars == <<known, slow, check, read, reads, shown>>

TypeOK ==
    /\ known \in BOOLEAN /\ slow \in BOOLEAN
    /\ check \in {"waiting"} \cup Answers
    /\ read \in {"none", "running", "found", "nothing", "stopped"}
    /\ reads \in 0..2
    /\ shown \in {"checking", "video"} \cup Answers

Init ==
    /\ known \in BOOLEAN /\ slow = FALSE /\ check = "waiting"
    /\ read = "none" /\ reads = 0 /\ shown = "checking"

\* An answer after which the page is read.
Reads(a) ==
    \/ a = "page"
    \/ a \in Unclear /\ (known \/ Design = "unknown-reads") /\ Design # "check-decides"
    \/ a \in Left /\ known /\ Design = "reads-busy"

StartRead == read' = "running" /\ reads' = reads + 1

\* The check has had its time alone: the page is read beside it. Only for a site the reader knows.
SlowCheck ==
    /\ shown = "checking" /\ check = "waiting" /\ known /\ ~slow
    /\ slow' = TRUE /\ StartRead
    /\ UNCHANGED <<known, check, shown>>

CheckAnswers(a) ==
    /\ shown = "checking" /\ check = "waiting" /\ check' = a
    /\ IF Reads(a)
       THEN /\ IF read = "none" \/ (Design = "reads-again" /\ read = "nothing")
               THEN StartRead ELSE UNCHANGED <<read, reads>>
            /\ shown' = IF read' = "nothing" THEN a ELSE "checking"
       ELSE IF Design = "file-waits" /\ read = "running"
       THEN UNCHANGED <<read, reads, shown>>
       ELSE /\ shown' = a
            /\ read' = (IF read = "running" THEN "stopped" ELSE read)
            /\ UNCHANGED reads
    /\ UNCHANGED <<known, slow>>

ReadFinds ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = "found" /\ shown' = "video"
    /\ UNCHANGED <<known, slow, check, reads>>

\* Nothing on the page, or its time is up. What the check said stands; with no answer yet, it is waited for.
ReadFindsNothing ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = "nothing"
    /\ shown' = IF check = "waiting" THEN "checking"
                ELSE IF Design = "drops-answer" THEN "page" ELSE check
    /\ UNCHANGED <<known, slow, check, reads>>

Next == SlowCheck \/ ReadFinds \/ ReadFindsNothing \/ \E a \in Answers : CheckAnswers(a)
Spec == Init /\ [][Next]_vars

\* Once the server says it is a file, nothing is waited for.
FileNeverWaits == check = "file" => shown \in {"file", "video"}
\* A link of no known site keeps the answer of its check at once, except a page, which was always read.
UnknownEndsAtOnce == ~known /\ check \notin {"waiting", "page"} => shown = check /\ reads = 0
\* On a site the reader knows, an unclear answer is only shown after the page was read.
PageGetsItsRead == known /\ shown \in Unclear => read = "nothing"
\* One read for one link.
OneRead == reads <= 1
\* A read that finds nothing never changes what the check said.
AnswerKept == shown \in {"checking", "video"} \/ shown = check
\* A busy server and a sign-in are said at once and never answered with a read.
LeftAlone == check \in Left => read # "running"
\* The screen never stays on "checking" with nothing left to wait for.
AlwaysEnds == shown = "checking" => check = "waiting" \/ read = "running"
====
