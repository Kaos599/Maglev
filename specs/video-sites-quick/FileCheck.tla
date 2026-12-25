---- MODULE FileCheck ----
\* The check that asks a server "is this a file?", for one link, and the one quiet read of the page that may follow it.
EXTENDS Naturals
CONSTANT Design

\* What the check can come back with. "text" is JSON or a script where a file was asked for: a file, but maybe a page too.
\* "page" is a web page, or a refusal that gives no reason (403).
Files   == {"file", "text"}
Unclear == {"text", "error", "noAnswer"}
\* What the server says no with itself, or that there is nothing here.
Left    == {"busy", "signIn", "paywall", "gone"}
Answers == {"file", "page"} \cup Unclear \cup Left

VARIABLES
    known,    \* the link may be a page of a site the reader knows
    slow,     \* the check has had its time alone and still has no answer
    check,    \* "waiting" or its answer
    read,     \* the page read: "none", "running", "found" (a video or sound), "nothing", "error" (the reader says why) or "stopped"
    reads,    \* how many reads this link got
    tapped,   \* Download was tapped while the page was read: a job in the background follows the read, and the check is not heard any more
    shown     \* "checking", "video", "readError" (the reader's own words), or the answer of the check that counts
vars == <<known, slow, check, read, reads, tapped, shown>>

TypeOK ==
    /\ known \in BOOLEAN /\ slow \in BOOLEAN /\ tapped \in BOOLEAN
    /\ check \in {"waiting"} \cup Answers
    /\ read \in {"none", "running", "found", "nothing", "error", "stopped"}
    /\ reads \in 0..2
    /\ shown \in {"checking", "video", "readError"} \cup Answers

Init ==
    /\ known \in BOOLEAN /\ slow = FALSE /\ check = "waiting"
    /\ read = "none" /\ reads = 0 /\ tapped = FALSE /\ shown = "checking"

\* An answer after which the page is read.
Reads(a) ==
    \/ a = "page"
    \/ a \in Unclear /\ (known \/ Design = "unknown-reads") /\ Design # "check-decides"
    \/ a = "busy" /\ known /\ Design = "reads-busy"
    \/ a = "paywall" /\ known /\ Design = "reads-paywall"

\* What is shown once the read is over without a video: r is how it ended, a what the check said by then.
Over(r, a) ==
    IF a = "waiting" THEN IF tapped \/ (Design = "error-first" /\ r = "error") THEN "readError" ELSE "checking"
    ELSE IF r = "error" /\ (a \notin Files \/ Design = "error-wins") THEN "readError"
    ELSE IF tapped /\ Design = "job-forgets" THEN "readError"
    ELSE IF Design = "drops-answer" THEN "page" ELSE a

StartRead == read' = "running" /\ reads' = reads + 1

\* The check has had its time alone: the page is read beside it. Only for a site the reader knows.
SlowCheck ==
    /\ shown = "checking" /\ check = "waiting" /\ known /\ ~slow
    /\ slow' = TRUE /\ StartRead
    /\ UNCHANGED <<known, check, tapped, shown>>

CheckAnswers(a) ==
    /\ shown = "checking" /\ check = "waiting" /\ ~tapped /\ check' = a
    /\ IF Reads(a)
       THEN /\ IF read = "none" \/ (Design = "reads-again" /\ read = "nothing")
               THEN StartRead ELSE UNCHANGED <<read, reads>>
            /\ shown' = IF read' = "running" THEN "checking" ELSE Over(read', a)
       ELSE IF Design = "file-waits" /\ read = "running"
       THEN UNCHANGED <<read, reads, shown>>
       ELSE /\ shown' = a
            /\ read' = (IF read = "running" THEN "stopped" ELSE read)
            /\ UNCHANGED reads
    /\ UNCHANGED <<known, slow, tapped>>

\* Download on the share card while the page is read. The card closes and hands on what it knows.
TapDownload ==
    /\ shown = "checking" /\ read = "running" /\ ~tapped
    /\ tapped' = TRUE
    /\ UNCHANGED <<known, slow, check, read, reads, shown>>

ReadFinds ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = "found" /\ shown' = "video"
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

\* No video: nothing on the page or its time is up ("nothing"), or the reader was refused or failed ("error"). What the
\* check said is weighed against it; with no answer yet, it is waited for.
ReadEnds(r) ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = r /\ shown' = Over(r, check)
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

Next ==
    \/ SlowCheck \/ TapDownload \/ ReadFinds
    \/ \E r \in {"nothing", "error"} : ReadEnds(r)
    \/ \E a \in Answers : CheckAnswers(a)
Spec == Init /\ [][Next]_vars

\* Once the server says it is a file, nothing is waited for.
FileNeverWaits == check = "file" => shown \in {"file", "video"}
\* Only a video or sound really found replaces a file. No refusal and no error of the reader does, a tap on Download or not.
FileKept == check \in Files => shown # "readError"
\* The reader's error is never shown while the check may still name a file.
ErrorWaits == shown = "readError" /\ ~tapped => check # "waiting"
\* A link of no known site keeps the answer of its check at once, except a page, which was always read.
UnknownEndsAtOnce == ~known /\ check \notin {"waiting", "page"} => shown = check /\ reads = 0
\* On a site the reader knows, an unclear answer is only shown after the page was read.
PageGetsItsRead == known /\ shown \in Unclear => read \in {"nothing", "error"}
\* One read for one link.
OneRead == reads <= 1
\* A read that finds nothing never changes what the check said.
AnswerKept == shown \in {"checking", "video", "readError"} \/ shown = check
\* A busy server, a sign-in, a paywall and a missing page are never answered with a read,
LeftAlone == check \in Left => read # "running"
\* and they are what is shown.
LeftSaid == check \in Left => shown = check
\* The screen never stays on "checking" with nothing left to wait for.
AlwaysEnds == shown = "checking" => (check = "waiting" /\ ~tapped) \/ read = "running"
====
