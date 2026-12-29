---- MODULE FileCheck ----
\* The check that asks a server "is this a file?", for one link, and the one quiet read of the page that may follow it.
EXTENDS Naturals
CONSTANT Design

\* What the check can come back with. "text" is JSON, a script, XML or plain text: a file, but on a site whose pages hold
\* videos it is far more often what the site sends in place of the page.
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
    read,     \* the page read: "none", "running", "found" (a video or sound), "nothing", "list" (a playlist), "error" (the reader
              \* says why the page gives none), "failed" (the page was never really read: its time was up, the reader didn't
              \* start, or the site asked for a pause or an account) or "stopped"
    reads,    \* how many reads this link got
    tapped,   \* "no", or what was tapped on the card while the page was read: "download" (a job follows the read) or "options"
              \* (Download options does). The card is gone then, and its check is not heard any more. "batch" is an entry of
              \* a list of links: like a job, it saves what the link ends on with nobody there to look at it first.
    shown     \* "checking", "video", "list", "readError" (the reader's own words, "no video" too), or the answer of the check that counts
vars == <<known, slow, check, read, reads, tapped, shown>>

TypeOK ==
    /\ known \in BOOLEAN /\ slow \in BOOLEAN /\ tapped \in {"no", "batch", "download", "options"}
    /\ check \in {"waiting"} \cup Answers
    /\ read \in {"none", "running", "found", "nothing", "list", "error", "failed", "stopped"}
    /\ reads \in 0..2
    /\ shown \in {"checking", "video", "list", "readError"} \cup Answers

Init ==
    /\ known \in BOOLEAN /\ slow = FALSE /\ check = "waiting"
    /\ read = "none" /\ reads = 0 /\ tapped \in {"no", "batch"} /\ shown = "checking"

\* An answer after which the page is read.
Reads(a) ==
    \/ a = "page"
    \/ a \in Unclear /\ (known \/ Design = "unknown-reads") /\ Design # "check-decides"
    \/ a = "busy" /\ known /\ Design = "reads-busy"
    \/ a = "paywall" /\ known /\ Design = "reads-paywall"

\* What the read itself has to say when it found no video.
Own(r) == IF r = "list" THEN "list" ELSE "readError"

\* Nobody looks at the file before it is saved.
Saves == tapped \in {"download", "batch"}
\* Data that would be saved as if it were the media, although nothing says the page has none.
Doubtful(r, a) == Saves /\ a = "text" /\ r = "failed"

\* What is shown once the read is over without a video: r is how it ended, a what the check said by then. When the check was
\* out at the tap, the server is asked once more after the read: by the job, or by Add a link, where Download options ends.
Over(r, a) ==
    IF a = "waiting"
    THEN IF \/ tapped = "options" /\ Design = "options-never-asks"
            \/ tapped = "download" /\ Design = "job-never-asks"
            \/ tapped = "no" /\ r \in {"error", "failed"} /\ Design = "error-first"
         THEN Own(r) ELSE "checking"
    ELSE IF a \in Files
    THEN IF \/ Doubtful(r, a) /\ Design # "saves-data"
            \/ Saves /\ r = "failed" /\ Design = "drops-any-file"
            \/ r \in {"error", "failed"} /\ Design = "error-wins"
            \/ r = "list" /\ Design = "list-wins"
            \/ tapped = "download" /\ Design = "job-forgets"
            \/ tapped = "options" /\ Design = "options-forgets"
         THEN Own(r) ELSE IF Design = "drops-answer" THEN "page" ELSE a
    ELSE IF a \in Left /\ tapped = "options" THEN a
    ELSE IF r # "nothing" \/ tapped \notin {"no", "batch"} THEN Own(r)
    ELSE IF Design = "drops-answer" THEN "page" ELSE a

StartRead == read' = "running" /\ reads' = reads + 1

\* The check has had its time alone: the page is read beside it. Only for a site the reader knows.
SlowCheck ==
    /\ shown = "checking" /\ check = "waiting" /\ tapped = "no" /\ known /\ ~slow
    /\ slow' = TRUE /\ StartRead
    /\ UNCHANGED <<known, check, tapped, shown>>

CheckAnswers(a) ==
    /\ shown = "checking" /\ check = "waiting" /\ tapped \in {"no", "batch"} /\ check' = a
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

\* The server is asked again, once, when the card's check was still out at the tap and the read found no video: by the job
\* itself, or by Add a link for Download options.
AsksAgain(a) ==
    /\ shown = "checking" /\ tapped \in {"download", "options"} /\ check = "waiting"
    /\ read \in {"nothing", "list", "error", "failed"}
    /\ check' = a /\ shown' = Over(read, a)
    /\ UNCHANGED <<known, slow, read, reads, tapped>>

\* Try again on a job that kept its named file: a new read, with the file still there to end on.
TryAgain ==
    /\ shown = "readError" /\ tapped = "download" /\ Doubtful(read, check)
    /\ read' = "running" /\ shown' = "checking"
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

ReadFinds ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = "found" /\ shown' = "video"
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

\* No video: nothing on the page ("nothing"), a playlist ("list"), the reader says why there is none ("error"), or the page was
\* never really read ("failed"). What the check said is weighed against it; with no answer yet, it is waited for.
ReadEnds(r) ==
    /\ shown = "checking" /\ read = "running"
    /\ read' = r /\ shown' = Over(r, check)
    /\ UNCHANGED <<known, slow, check, reads, tapped>>

Next ==
    \/ SlowCheck \/ ReadFinds \/ TryAgain
    \/ \E what \in {"download", "options"} : Tap(what)
    \/ \E r \in {"nothing", "list", "error", "failed"} : ReadEnds(r)
    \/ \E a \in Answers : CheckAnswers(a) \/ LateAnswer(a) \/ AsksAgain(a)
Spec == Init /\ [][Next]_vars

\* Once the server says it is a file, nothing is waited for.
FileNeverWaits == check = "file" => shown \in {"file", "video"}
\* Only a video or sound really found replaces a file. No refusal, no error of the reader and no playlist does, whatever was
\* tapped. Data that nobody looked at waits for a read that really happened.
FileKept == check \in Files => shown \notin {"readError", "list"} \/ Doubtful(read, check)
\* JSON, a script, XML or plain text is never saved as the media because the page couldn't be read.
NoDataForMedia == shown = "text" => ~Doubtful(read, check)
\* A video that was found stays offered.
FoundStays == read = "found" => shown = "video"
\* How the read ended is never shown while the server may still name a file.
ErrorWaits == shown \in {"readError", "list"} => check # "waiting"
\* A link of no known site keeps the answer of its check at once, except a page, which was always read.
UnknownEndsAtOnce == ~known /\ check \notin {"waiting", "page"} => shown = check /\ reads = 0
\* On a site the reader knows, an unclear answer is only shown after the page was read.
PageGetsItsRead == known /\ shown \in Unclear => read \in {"nothing", "list", "error", "failed"}
\* One read for one link, but for a Try again.
OneRead == reads <= 1
\* A read that finds nothing never changes what the check said.
AnswerKept == shown \in {"checking", "video", "list", "readError"} \/ shown = check
\* A busy server, a sign-in, a paywall and a missing page are never answered with a read,
LeftAlone == check \in Left => read # "running"
\* and they are what is shown, unless a video was found first or a job asked after its read, which then says how that ended.
LeftSaid == check \in Left => shown = check \/ read = "found" \/ tapped = "download"
\* The screen never stays on "checking" with nothing left to wait for.
AlwaysEnds == shown = "checking" => check = "waiting" \/ read = "running"
====
