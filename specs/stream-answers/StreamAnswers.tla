---- MODULE StreamAnswers ----
(* One segment of a video stream, asked for while the ones before it are saved. A server can send nothing, a page or a
   refusal in its place, and its link can run out. The saved video must never get a hole or something that is no video,
   and a link that has run out must end in a question for a new one and not in requests without end. *)
EXTENDS Naturals
CONSTANT DESIGN   \* "shipped", or a rejected design named in its .cfg
VARIABLES
  phase,    \* "asking", "reading" (the playlist once more), "paused", "saved" or "needsLink"
  written,  \* what the file got for the segment: "none", "video", "hole", "page" or "other" (of another list)
  tries,    \* how often the segment was asked for again
  reads,    \* how often this run read the playlist again
  last,     \* it is the last segment, and holds nothing
  list      \* what the links in hand belong to: "same" or "moved" (another order, count or quality)
vars == <<phase, written, tries, reads, last, list>>

MaxTries == 3

TypeOK ==
  /\ phase \in {"asking", "reading", "paused", "saved", "needsLink"}
  /\ written \in {"none", "video", "hole", "page", "other"}
  /\ tries \in 0..MaxTries /\ reads \in 0..2 /\ last \in BOOLEAN /\ list \in {"same", "moved"}

Init ==
  /\ phase = "asking" /\ written = "none" /\ tries = 0 /\ reads = 0
  /\ last \in BOOLEAN /\ list = "same"

Save(what) == phase' = "saved" /\ written' = what /\ UNCHANGED <<tries, reads, last, list>>
AskAgain == tries < MaxTries /\ tries' = tries + 1 /\ UNCHANGED <<phase, written, reads, last, list>>

VideoComes ==
  /\ phase = "asking" /\ ~last /\ Save(IF list = "same" THEN "video" ELSE "other")

NothingComes ==
  /\ phase = "asking"
  /\ \/ DESIGN = "takesNothing" /\ Save("hole")
     \/ DESIGN # "takesNothing" /\ AskAgain
     \/ DESIGN # "takesNothing" /\ tries = MaxTries /\ last /\ Save("none")
     \/ DESIGN # "takesNothing" /\ tries = MaxTries /\ ~last /\ phase' = "paused" /\ UNCHANGED <<written, tries, reads, last, list>>

PageComes ==
  /\ phase = "asking"
  /\ \/ DESIGN = "trustsTheLabel" /\ Save("page")
     \/ DESIGN # "trustsTheLabel" /\ AskAgain
     \/ DESIGN # "trustsTheLabel" /\ tries = MaxTries /\ phase' = "needsLink" /\ UNCHANGED <<written, tries, reads, last, list>>

\* 403, 404 or 410.
Refused ==
  /\ phase = "asking"
  /\ \/ AskAgain
     \/ /\ tries = MaxTries
        /\ phase' = IF reads = 0 \/ DESIGN = "readsEveryTime" THEN "reading" ELSE "needsLink"
        /\ reads' = IF phase' = "reading" /\ reads < 2 THEN reads + 1 ELSE reads
        /\ UNCHANGED <<written, tries, last, list>>

\* The order, the count and the end of the saved bytes agree, or the links in hand stay and the question is asked.
PlaylistRead ==
  /\ phase = "reading"
  /\ \E now \in {"same", "moved"} :
       IF now = "same" \/ DESIGN = "trustsTheList"
         THEN phase' = "asking" /\ list' = now /\ tries' = 0
         ELSE phase' = "needsLink" /\ UNCHANGED <<list, tries>>
  /\ UNCHANGED <<written, reads, last>>

YouPause == phase \in {"asking", "reading"} /\ phase' = "paused" /\ UNCHANGED <<written, tries, reads, last, list>>
\* A new run reads the playlist anyway and compares it with the saved segments.
YouResume ==
  /\ phase = "paused" /\ phase' = "asking" /\ tries' = 0 /\ reads' = 0 /\ list' = "same" /\ UNCHANGED <<written, last>>

Next ==
  \/ VideoComes \/ NothingComes \/ PageComes \/ Refused \/ PlaylistRead \/ YouPause \/ YouResume
Spec == Init /\ [][Next]_vars

\* The file never gets a hole, a page or a piece of another list.
OnlyVideo == written \in {"none", "video"}
\* A finished segment without bytes is the empty end of the stream.
NoSilentHole == (phase = "saved" /\ written = "none") => last
\* One run reads the playlist again once at most.
ReadsOnce == reads <= 1
====
