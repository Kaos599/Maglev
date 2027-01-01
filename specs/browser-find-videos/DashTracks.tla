----------------------------- MODULE DashTracks -----------------------------
EXTENDS Naturals
CONSTANT Design

\* A player asks for a DASH list (1) and then for one whole file with a single
\* track (2), by parts. The list names it. Another film (3) lies in the same
\* folder. The list's text may be read once, or never, and the page can also name
\* the track file as a video of its own. A frame that declared the list can go.
List == 1
Track == 2
Film == 3
Files == 1..3

\* savable: Maglev can save what the list describes. It can't when the list is
\* live, protected or in several parts, and then the file is all there is.
VARIABLES savable, asked, listed, named, read, held
vars == <<savable, asked, listed, named, read, held>>

Init == /\ savable \in BOOLEAN /\ asked = {} /\ listed = {} /\ named = FALSE
        /\ read = FALSE /\ held = {}

Ask(f) == /\ f \notin asked /\ (f = Track => List \in asked)
          /\ asked' = asked \cup {f}
          /\ UNCHANGED <<savable, listed, named, read, held>>

Recognise(f) == /\ f \in asked /\ f \notin listed
                /\ listed' = listed \cup {f}
                /\ UNCHANGED <<savable, asked, named, read, held>>

\* The list is worth a look only when a file was asked for that it could name.
Read == /\ ~read /\ List \in asked /\ (Track \in asked \/ Design = "eager")
        /\ read' = TRUE
        /\ UNCHANGED <<savable, asked, listed, named, held>>

Name == /\ ~named /\ named' = TRUE /\ listed' = listed \cup {Track}
        /\ UNCHANGED <<savable, asked, read, held>>

Withdraw == /\ List \in listed /\ listed' = listed \ {List}
            /\ UNCHANGED <<savable, asked, named, read, held>>

\* What is held back is worked out again for every batch.
Proven == read /\ (savable \/ Design = "blind")
Claimed(f) ==
    \/ /\ f = Track /\ Proven
       /\ List \in listed \/ Design = "sticky"
       /\ ~named \/ Design = "overrule"
    \/ Design = "folder" /\ f # List /\ List \in listed /\ ~(f = Track /\ named)
Rows == {f \in listed : ~Claimed(f)}

Send == /\ held # Rows /\ held' = Rows
        /\ UNCHANGED <<savable, asked, listed, named, read>>

Next == \/ (\E f \in Files : Ask(f) \/ Recognise(f))
        \/ Read \/ Name \/ Withdraw \/ Send \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

Settled == held = Rows
ListStands == (Settled /\ List \in listed) => List \in held
FilmStands == (Settled /\ Film \in listed) => Film \in held
TrackFolded == (Settled /\ List \in listed /\ read /\ savable /\ ~named) => Track \notin held
\* A track file stays when nothing else in the list can save it.
TrackOffered == (Settled /\ Track \in listed /\ (named \/ ~savable \/ List \notin listed)) => Track \in held
ReadForATrack == read => Track \in asked
=============================================================================
