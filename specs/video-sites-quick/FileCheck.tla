---- MODULE FileCheck ----
\* The check that asks a server "is this a file?", for one link, and the one quiet read of the page that may follow it.
EXTENDS Naturals
CONSTANT Design

\* What the check can come back with. "text" is JSON or a script where a file was asked for: a file, but maybe a page too.
\* "page" is a web page, a refusal that gives no reason (403), or a check for a person (with 403 or 503).
Files   == {"file", "text"}
Unclear == {"text", "error", "noAnswer"}
\* What the server says no with itself, or that there is nothing here.
Left    == {"busy", "signIn", "paywall", "gone"}
Answers == {"file", "page"} \cup Unclear \cup Left

VARIABLES
    known,    \* the link may be a page of a site the reader knows
    slow,     \* the check has had its time alone and still has no answer
    check,    \* "waiting" or its answer
    read,     \* the page read: "none", "running", "found" (a video or sound), "nothing", "list" (a playlist), "error" (the reader says why) or "stopped"
    reads,    \* how many reads this link got
    tapped,   \* "no", or what was tapped on the card while the page was read: "download" (a job follows the read) or "options"
              \* (Download options does). The card is gone then, and its check is not heard any more.
    shown     \* "checking", "video", "list", "readError" (the reader's own words, "no video" too), or the answer of the check that counts
vars == <<known, slow, check, read, reads, tapped, shown>>

TypeOK ==
    /\ known \in BOOLEAN /\ slow \in BOOLEAN /\ tapped \in {"no", "download", "options"}
    /\ check \in {"waiting"} \cup Answers
    /\ read \in {"none", "running", "found", "nothing", "list", "error", "stopped"}
    /\ reads \in 0..2
    /\ shown \in {"checking", "video", "list", "readError"} \cup Answers

Init ==
    /\ known \in BOOLEAN /\ slow = FALSE /\ check = "waiting"
    /\ read = "none" /\ reads = 0 /\ tapped = "no" /\ shown = "checking"

\* An answer after which the page is read.
Reads(a) ==
    \/ a = "page"
    \/ a \in Unclear /\ (known \/ Design = "unknown-reads") /\ Design # "check-decides"
    \/ a = "busy" /\ known /\ Design = "reads-busy"
    \/ a = "paywall" /\ known /\ Design = "reads-paywall"

\* What the read itself has to say when it found no video.
Own(r) == IF r = "list" THEN "list" ELSE "readError"

\* What is shown once the read is over without a video: r is how it ended, a what the check said by then. The job still asks
\* the server when the check was out at the tap. Download options doesn't, so its screen says what the read said.
Over(r, a) ==
    IF a = "waiting"
    THEN IF \/ tapped = "options"
            \/ tapped = "download" /\ Design = "job-never-asks"
            \/ tapped = "no" /\ r = "error" /\ Design = "error-first"
         THEN Own(r) ELSE "checking"
    ELSE IF a \in Files
    THEN IF \/ r = "error" /\ Design = "error-wins"
            \/ r = "list" /\ Design = "list-wins"
            \/ tapped = "download" /\ Design = "job-forgets"
            \/ tapped = "options" /\ Design = "options-forgets"
         THEN Own(r) ELSE IF Design = "drops-answer" THEN "page" ELSE a
    ELSE IF r # "nothing" \/ tapped # "no" THEN Own(r)
    ELSE IF Design = "drops-answer" THEN "page" ELSE a

StartRead == read' = "running" /\ reads' = reads + 1

\* The check has had its time alone: the page is read beside it. Only for a site the reader knows.
SlowCheck ==
    /\ shown = "checking" /\ check = "waiting" /\ known /\ ~slow
    /\ slow' = TRUE /\ StartRead
    /\ UNCHANGED <<known, check, tapped, shown>>

CheckAnswers(a) ==
    /\ shown = "checking" /\ check = "waiting" /\ tapped = "no" /\ check' = a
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

\* The check answers after a video was found: the video stays, also when the answer is a no. The reader met the same address.
LateAnswer(a) ==
    /\ shown = "video" /\ check = "waiting" /\ tapped = "no" /\ check' = a
    /\ shown' = IF Design = "late-no" /\ a \in Left THEN a ELSE "video"
    /\ UNCHANGED <<known, slow, read, reads, tapped>>

\* Download or More options on the share card while the page is read. The card closes and hands on what it knows.
Tap(what) ==
    /\ shown = "checking" /\ read = "running" /\ tapped = "no"
    /\ tapped' = what
    /\ UNCHANGED <<known, slow, check, read, reads, shown>>

\* The job asks the server itself, once, when the card's check was still out at the tap and the read found no video.
JobAsks(a) ==
    /\ shown = "checking" /\ tapped = "download" /\ check = "waiting" /\ read \in {"nothing", "list", "error"}
    /\ check' = a /\ shown' = Over(read, a)
    /\ UNCHANGED <<known, slow, read, reads, tapped>>

ReadFinds ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = "found" /\ shown' = "video"
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

\* No video: nothing on the page or its time is up ("nothing"), a playlist ("list"), or the reader was refused or failed
\* ("error"). What the check said is weighed against it; with no answer yet, it is waited for.
ReadEnds(r) ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = r /\ shown' = Over(r, check)
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

Next ==
    \/ SlowCheck \/ ReadFinds
    \/ \E what \in {"download", "options"} : Tap(what)
    \/ \E r \in {"nothing", "list", "error"} : ReadEnds(r)
    \/ \E a \in Answers : CheckAnswers(a) \/ LateAnswer(a) \/ JobAsks(a)
Spec == Init /\ [][Next]_vars

\* Once the server says it is a file, nothing is waited for.
FileNeverWaits == check = "file" => shown \in {"file", "video"}
\* Only a video or sound really found replaces a file. No refusal, no error of the reader and no playlist does, whatever was
\* tapped.
FileKept == check \in Files => shown \notin {"readError", "list"}
\* A video that was found stays offered.
FoundStays == read = "found" => shown = "video"
\* How the read ended is never shown while the server may still name a file. After More options nothing asks it any more.
ErrorWaits == shown \in {"readError", "list"} /\ tapped # "options" => check # "waiting"
\* A link of no known site keeps the answer of its check at once, except a page, which was always read.
UnknownEndsAtOnce == ~known /\ check \notin {"waiting", "page"} => shown = check /\ reads = 0
\* On a site the reader knows, an unclear answer is only shown after the page was read.
PageGetsItsRead == known /\ shown \in Unclear => read \in {"nothing", "list", "error"}
\* One read for one link.
OneRead == reads <= 1
\* A read that finds nothing never changes what the check said.
AnswerKept == shown \in {"checking", "video", "list", "readError"} \/ shown = check
\* A busy server, a sign-in, a paywall and a missing page are never answered with a read,
LeftAlone == check \in Left => read # "running"
\* and they are what is shown, unless a video was found first or a job asked after its read, which then says how that ended.
LeftSaid == check \in Left => shown = check \/ read = "found" \/ tapped = "download"
\* The screen never stays on "checking" with nothing left to wait for.
AlwaysEnds == shown = "checking" => (check = "waiting" /\ tapped # "options") \/ read = "running"
====
