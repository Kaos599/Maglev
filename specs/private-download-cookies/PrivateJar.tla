------------------------------- MODULE PrivateJar -------------------------------
(* You are signed in to a site inside a private tab and tap a file there. The download needs that sign-in, and no other:
   not your normal one, and not the one of a private session opened later. Private browsing ends when its last tab
   closes, and its cookies are emptied out then. Its profile, a folder on disk, can only be deleted at Maglev's next
   start: Android's WebView refuses to delete a profile it has used since Maglev started.

   A session is known by the count of private tabs ever opened at the moment it began: with WebView profiles that is
   the profile's name, without them the marker's number on disk. *)

EXTENDS Naturals

CONSTANTS
  Downloads,  \* a few example files you tap, e.g. {"a", "b"}
  Views,      \* how many private tabs can be open at once
  MaxOpens,   \* how many private tabs are ever opened
  DESIGN      \* "ownJar" is the design that ships; the others are rejected ones, see the README

VARIABLES
  views,      \* private tabs open now; in memory
  epoch,      \* private tabs ever opened; survives Maglev closing, so no number comes back
  session,    \* the number of the newest private session: open while views > 0
  dl,         \* each tapped file: where it is, whose session its page belonged to, whose cookies it holds
  saved,      \* files whose cookies were written to disk
  jars,       \* sessions whose cookies are still in their profile's folder on disk
  emptyStamp, \* last sweep found no private profiles and none have opened since
  old         \* those of them that an earlier run of Maglev left behind

vars == <<views, epoch, session, dl, saved, jars, old, emptyStamp>>

disk == <<jars, old, emptyStamp>>
Sessions == 1..MaxOpens
IsOpen(s) == views > 0 /\ session = s

None == 0                \* no cookies
Normal == MaxOpens + 1   \* the cookies of your normal session

New == [st |-> "new", id |-> 0, session |-> 0, got |-> None, open |-> FALSE]

TypeOK ==
  /\ views \in 0..Views
  /\ epoch \in 0..MaxOpens
  /\ session \in 0..MaxOpens
  /\ dl \in [Downloads -> [st : {"new", "tapped", "reading", "read", "sent", "lost"}, id : 0..MaxOpens,
                          session : 0..MaxOpens, got : 0..(MaxOpens + 1), open : BOOLEAN]]
  /\ saved \subseteq Downloads
  /\ jars \subseteq Sessions
  /\ old \subseteq jars
  /\ emptyStamp \in BOOLEAN

Init ==
  /\ views = 0
  /\ epoch = 0
  /\ session = 0
  /\ dl = [d \in Downloads |-> New]
  /\ saved = {}
  /\ jars = {}
  /\ old = {}
  /\ emptyStamp = FALSE

\* What the page tells the app about its session. The rejected design takes the number of the newest tab.
IdNow == IF DESIGN = "epochPerView" THEN epoch ELSE session

\* The check a read makes: that session is the one open now.
IsLive(d) == views > 0 /\ dl[d].id = IdNow

YouOpenPrivateTab ==
  /\ views < Views
  /\ epoch < MaxOpens
  /\ views' = views + 1
  /\ emptyStamp' = FALSE
  /\ epoch' = epoch + 1
  /\ session' = IF views = 0 THEN epoch + 1 ELSE session
  /\ jars' = IF views = 0 THEN jars \cup {epoch + 1} ELSE jars
  /\ UNCHANGED <<dl, saved, old>>

\* With the last tab the session is over: from here on no read gets its jar. The cookies are emptied a step later.
YouClosePrivateTab ==
  /\ views > 0
  /\ views' = views - 1
  /\ UNCHANGED <<epoch, session, dl, saved, disk>>

\* A moment after the last tab closed, once its page is gone. Another session may be open again by then: it has a jar of
\* its own. The rejected design only asks for the profile to be deleted, which is refused while Maglev runs.
JarEmptied(s) ==
  /\ DESIGN # "deleteOnly"
  /\ s \in jars \ old
  /\ ~IsOpen(s)
  /\ jars' = jars \ {s}
  /\ UNCHANGED <<views, epoch, session, dl, saved, old, emptyStamp>>

\* The store returned no private profiles. Losing this stamp just makes the next start ask again.
RecordEmpty ==
  /\ jars = {}
  /\ emptyStamp' = TRUE
  /\ UNCHANGED <<views, epoch, session, dl, saved, jars, old>>

\* Maglev starts again and deletes the profiles earlier runs left.
NextStartSweeps(s) ==
  /\ ~emptyStamp
  /\ s \in old
  /\ jars' = jars \ {s}
  /\ old' = old \ {s}
  /\ UNCHANGED <<views, epoch, session, dl, saved, emptyStamp>>

YouTapFile(d) ==
  /\ views > 0
  /\ dl[d].st = "new"
  /\ dl' = [dl EXCEPT ![d] = [st |-> "tapped", id |-> IdNow, session |-> session, got |-> None, open |-> FALSE]]
  /\ UNCHANGED <<views, epoch, session, saved, disk>>

\* Under the lock: is the session open, and which jar is its jar. The cookies are read after the lock is let go.
ReadStarts(d) ==
  /\ dl[d].st = "tapped"
  /\ dl' = [dl EXCEPT ![d].st = "reading",
                     ![d].got = CASE DESIGN = "sendNone" -> None
                                  [] DESIGN = "liveSession" /\ views > 0 -> session
                                  [] DESIGN # "liveSession" /\ IsLive(d) -> session
                                  [] DESIGN = "fallBack" /\ ~IsLive(d) -> Normal
                                  [] OTHER -> None]
  /\ UNCHANGED <<views, epoch, session, saved, disk>>

\* Under the lock again: the answer counts only when the session is still open.
ReadEnds(d) ==
  /\ dl[d].st = "reading"
  /\ LET still == CASE DESIGN \in {"checkOnce", "fallBack"} -> TRUE
                    [] DESIGN = "liveSession" -> views > 0
                    [] OTHER -> IsLive(d)
     IN dl' = [dl EXCEPT ![d].st = "read",
                        ![d].got = IF still THEN @ ELSE None,
                        ![d].open = (views > 0 /\ dl[d].session = session)]
  /\ UNCHANGED <<views, epoch, session, saved, disk>>

Sent(d) ==
  /\ dl[d].st = "read"
  /\ dl' = [dl EXCEPT ![d].st = "sent"]
  /\ saved' = IF DESIGN = "keptOnDisk" /\ dl[d].got # None THEN saved \cup {d} ELSE saved
  /\ UNCHANGED <<views, epoch, session, disk>>

\* What was in memory is gone: the private tabs, and the cookies of every download. The profiles stay on disk.
AndroidClosesMaglev ==
  /\ views' = 0
  /\ dl' = [d \in Downloads |-> IF dl[d].st = "new" THEN New ELSE [New EXCEPT !.st = "lost"]]
  /\ old' = jars
  /\ UNCHANGED <<epoch, session, saved, jars, emptyStamp>>

Next ==
  \/ RecordEmpty
  \/ YouOpenPrivateTab
  \/ YouClosePrivateTab
  \/ \E d \in Downloads : YouTapFile(d) \/ ReadStarts(d) \/ ReadEnds(d) \/ Sent(d)
  \/ \E s \in Sessions : JarEmptied(s) \/ NextStartSweeps(s)
  \/ AndroidClosesMaglev

Spec == Init /\ [][Next]_vars

\* Emptying and the sweep are Maglev's own work: once they can run, they do.
FairSpec == Spec /\ \A s \in Sessions : WF_vars(JarEmptied(s)) /\ WF_vars(NextStartSweeps(s))

\* Rules.

SkipOnlyEmpty == emptyStamp => jars = {}

\* A download holds the cookies of the session its page belonged to, or none.
OwnJarOnly == \A d \in Downloads : dl[d].got \in {None, dl[d].session}

\* A read that ends after that session closed gives nothing.
NoneAfterClose == \A d \in Downloads : dl[d].st \in {"read", "sent"} /\ ~dl[d].open => dl[d].got = None

\* A read that ends while that session is open gives its cookies: the file you see is the file you get.
WorksWhileOpen == \A d \in Downloads : dl[d].st \in {"read", "sent"} /\ dl[d].open => dl[d].got = dl[d].session

\* No cookie of a private session is written to disk with a download.
NothingSaved == saved = {}

\* The jar of the session that is open is never emptied under it.
OpenJarStays == views > 0 => session \in jars

\* Once a private session is over, its cookies leave the disk, also when Maglev is never closed.
ClosedIsEmptied == \A s \in Sessions : (s \in jars /\ ~IsOpen(s)) ~> (s \notin jars)
=============================================================================
