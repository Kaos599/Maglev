----------------------------- MODULE StreamClock -----------------------------
(* One downloaded stream goes into one mp4. Its picture and its sound count on
   one clock, and that clock jumps where an advert or another recording was
   spliced in. The stretch between two jumps is a run. The join reads the two
   tracks sample by sample and only ever sees the clock of the next sample of
   each. It has to put every run behind the one before it, and keep the sound
   where it was against the picture.

   Time is in whole samples: every picture and every piece of sound lasts 1. *)
EXTENDS Naturals, Integers, FiniteSets, Sequences

CONSTANTS
  MaxRuns,    \* how many runs a stream can have
  DESIGN      \* "together" (the design that ships), "asTheyCome", "eachAlone" or "oneIsEnough"

VARIABLES
  runs,       \* the stream: for each run its clock and which samples it has; never changes
  apart,      \* whether picture and sound came in files of their own; never changes
  kept,       \* whether a long pause was kept that may have been a jump of one track
  picture,    \* where the join is in the pictures
  sound,      \* where it is in the sound
  shift,      \* what is added to the clock of each track now
  moved,      \* for each run: every shift that one of its samples was written with
  state       \* "reading", "done" or "refused"

vars == <<runs, apart, kept, picture, sound, shift, moved, state>>

None == -1
Near == 1     \* the two tracks of a run end this close to each other
Gap == 3      \* a pause longer than this, in both tracks, is a jump
Related == 5  \* two clocks further apart than this are two different clocks
Enough == 2   \* pictures it takes to know how far apart they usually are

Min(set) == CHOOSE x \in set : \A y \in set : x <= y
Max(set) == CHOOSE x \in set : \A y \in set : x >= y
Apart(x, y) == IF x > y THEN x - y ELSE y - x

\* ---- The streams to try ----------------------------------------------------

\* What a run can have: the times of its pictures and of its sound, counted from its start.
Shapes == {
  [pic |-> 0..3,        snd |-> 0..3],
  [pic |-> 0..3,        snd |-> 0..2],             \* the sound is cut a little shorter
  [pic |-> 0..2,        snd |-> 0..3],             \* the pictures are
  [pic |-> 0..1,        snd |-> 0..1],             \* a very short advert
  [pic |-> 0..3,        snd |-> 2..3],             \* the sound starts late
  [pic |-> 0..8,        snd |-> {0, 1, 7, 8}],     \* silence in the middle
  [pic |-> {0, 6, 12},  snd |-> (0..6) \cup {12}], \* slides, and silence between two of them
  [pic |-> 0..3,        snd |-> {}],               \* an advert without sound
  [pic |-> {},          snd |-> 0..3]}             \* sound without a picture

\* Where a run's clock starts. 44 goes on from a run of four that started at 40.
Runs == {[clock |-> c, pic |-> shape.pic, snd |-> shape.snd] : c \in {0, 40, 44}, shape \in Shapes}

First(run) == run.clock + Min(run.pic \cup run.snd)
Last(run) == run.clock + Max(run.pic \cup run.snd)
Lacks(run) == run.pic = {} \/ run.snd = {}

\* A track that jumps into a pause of its own looks the same as one that went on after the pause.
Hidden(before, after, track) ==
  /\ before[track] # {}
  /\ after[track] # {}
  /\ First(after) <= Last(before)
  /\ after.clock + Min(after[track]) > before.clock + Max(before[track])
  /\ after.clock + Min(after[track]) <= Last(before) + 1 + Near

\* Streams that can be read at all: the README says which ones this leaves out.
Readable(stream) ==
  /\ stream[1].pic # {}
  /\ \A i, j \in 1..Len(stream) :
       (i # j /\ Lacks(stream[i])) => Apart(stream[i].clock, stream[j].clock) > Related
  /\ \A i \in 1..(Len(stream) - 1) :
       /\ ~Hidden(stream[i], stream[i + 1], "pic")
       /\ ~Hidden(stream[i], stream[i + 1], "snd")

\* ---- Reading ---------------------------------------------------------------

\* The samples of a track from run i on: the first run that has any, and those it has.
From(stream, track, i) ==
  LET later == {j \in i..Len(stream) : stream[j][track] # {}}
  IN IF later = {} THEN [run |-> 0, left |-> {}]
     ELSE [run |-> Min(later), left |-> stream[Min(later)][track]]

\* A track: what is left of it, and in this run of the output its latest time, how many samples, the longest step.
Track(place, last) == [run |-> place.run, left |-> place.left, last |-> last, count |-> 0, longest |-> 0]

NextTime(stream, place) ==
  IF place.left = {} THEN None ELSE stream[place.run].clock + Min(place.left)

Init ==
  /\ \E n \in 1..MaxRuns : runs \in [1..n -> Runs]
  /\ Readable(runs)
  /\ LET p == From(runs, "pic", 1)
         s == From(runs, "snd", 1)
         start == Min({NextTime(runs, p), NextTime(runs, s)} \ {None})
     IN /\ picture = Track(p, start)
        /\ sound = Track(s, start)
        /\ shift = [pic |-> 0 - start, snd |-> 0 - start]
  /\ moved = [i \in 1..Len(runs) |-> {}]
  /\ apart \in BOOLEAN
  /\ kept = FALSE
  /\ state = "reading"

P == NextTime(runs, picture)
S == NextTime(runs, sound)
Heads == {P, S} \ {None}

EndOf(t) == IF t.count > 0 THEN t.last + 1 ELSE t.last
End == Max({EndOf(picture), EndOf(sound)})

Back(t, time) == time # None /\ t.count > 0 /\ time <= t.last
\* Pictures that are always far apart need no jump to explain a long step.
Sparse == P # None /\ P - picture.last <= 3 * picture.longest

\* The earlier of the two next samples, the picture first.
Usual == IF Heads = {} THEN "done"
         ELSE IF P = None THEN "snd"
         ELSE IF S = None \/ P <= S THEN "pic" ELSE "snd"

\* Both tracks jumped back or ahead: they have to come out near each other.
JumpBoth == IF kept \/ (P # None /\ S # None /\ Apart(P, S) > Related) THEN "refused" ELSE "jump"

\* A long pause that only one track has left may be a jump or a real pause. A stream in one file can stay as it came, so it is
\* refused. Files of their own are no use without the join, so there the pause stays as long as it is.
Unclear == IF apart /\ (None \notin {P, S} \/ (IF Usual = "pic" THEN picture.count ELSE sound.count) > 0)
           THEN Usual ELSE "refused"

\* The design that ships. A jump counts only when both tracks make it; the one that comes to it first waits.
Together ==
  IF Heads = {} THEN "done"
  ELSE IF Back(picture, P) /\ Back(sound, S) THEN JumpBoth
  ELSE IF Back(picture, P) THEN
    (IF S = None THEN (IF sound.last > picture.last + Near THEN "refused" ELSE JumpBoth)
     ELSE IF S > End + Near THEN JumpBoth ELSE "snd")
  ELSE IF Back(sound, S) THEN
    (IF P = None THEN "refused"
     ELSE IF P > End + Near THEN JumpBoth ELSE "pic")
  ELSE IF Min(Heads) <= End + Near \/ Sparse THEN Usual
  ELSE IF Min(Heads) > End + Gap THEN
    (IF P = None \/ picture.count < Enough \/ (S = None /\ sound.last > picture.last + Near) THEN Unclear
     ELSE IF kept THEN "refused" ELSE "jump")
  ELSE IF /\ P # None /\ S # None /\ picture.count >= Enough
          /\ Apart(P, S) <= Near /\ Apart(picture.last, sound.last) <= Near
       THEN JumpBoth ELSE Usual

\* True when a long pause is written although it may be a jump.
Keeps ==
  /\ DESIGN = "together" /\ Heads # {} /\ ~Back(picture, P) /\ ~Back(sound, S)
  /\ Min(Heads) > End + Gap /\ ~Sparse

\* True when the next sample of a track, seen alone, is no step a track makes.
PictureBreaks == Back(picture, P) \/ (picture.count > 0 /\ P > EndOf(picture) + Gap /\ ~Sparse)
SoundBreaks(gap) == Back(sound, S) \/ (sound.count > 0 /\ S > EndOf(sound) + gap)

\* Rejected: a jump in either track moves both, there and then.
OneIsEnough ==
  IF (Usual = "pic" /\ PictureBreaks) \/ (Usual = "snd" /\ SoundBreaks(Gap)) THEN "jump" ELSE Usual

Choice == CASE DESIGN = "together" -> Together
            [] DESIGN = "oneIsEnough" -> OneIsEnough
            [] OTHER -> Usual

\* Rejected: each track closes its own jumps and doesn't look at the other.
Alone(track) ==
  /\ DESIGN = "eachAlone"
  /\ IF track = "pic" THEN PictureBreaks ELSE SoundBreaks(2 * Gap)

After(track, t, time) ==
  LET rest == t.left \ {Min(t.left)}
      place == IF rest # {} THEN [run |-> t.run, left |-> rest] ELSE From(runs, track, t.run + 1)
      fresh == t.count = 0 \/ Alone(track)
  IN [run |-> place.run, left |-> place.left, count |-> t.count + 1,
      last |-> IF fresh \/ time > t.last THEN time ELSE t.last,
      longest |-> IF ~fresh /\ time - t.last > t.longest THEN time - t.last ELSE t.longest]

Write(track, t, time) ==
  LET add == IF Alone(track) THEN t.last + shift[track] + 1 - time ELSE shift[track]
  IN /\ shift' = [shift EXCEPT ![track] = add]
     /\ moved' = [moved EXCEPT ![t.run] = @ \cup {add}]

WritePicture ==
  /\ state = "reading" /\ Choice = "pic"
  /\ Write("pic", picture, P)
  /\ picture' = After("pic", picture, P)
  /\ kept' = (kept \/ Keeps)
  /\ UNCHANGED <<runs, apart, sound, state>>

WriteSound ==
  /\ state = "reading" /\ Choice = "snd"
  /\ Write("snd", sound, S)
  /\ sound' = After("snd", sound, S)
  /\ kept' = (kept \/ Keeps)
  /\ UNCHANGED <<runs, apart, picture, state>>

\* A new run begins at the earlier of the two next samples, where the run before it ended. Both tracks get one shift.
Jump ==
  /\ state = "reading" /\ Choice = "jump"
  /\ LET start == Min(Heads)
         add == End + shift.pic - start
     IN /\ shift' = [pic |-> add, snd |-> add]
        /\ picture' = Track(picture, start)
        /\ sound' = Track(sound, start)
  /\ UNCHANGED <<runs, apart, kept, moved, state>>

Refuse ==
  /\ state = "reading" /\ Choice = "refused"
  /\ state' = "refused"
  /\ UNCHANGED <<runs, apart, kept, picture, sound, shift, moved>>

Finish ==
  /\ state = "reading" /\ Choice = "done"
  /\ state' = "done"
  /\ UNCHANGED <<runs, apart, kept, picture, sound, shift, moved>>

\* Nothing happens after the end. Without this step TLC would call the end a deadlock.
Ended == state # "reading" /\ UNCHANGED vars

Next == WritePicture \/ WriteSound \/ Jump \/ Refuse \/ Finish \/ Ended

Spec == Init /\ [][Next]_vars

\* ---- Rules -----------------------------------------------------------------

TypeOK ==
  /\ Len(runs) \in 1..MaxRuns
  /\ picture.left \subseteq 0..12 /\ sound.left \subseteq 0..12
  /\ shift.pic \in Int /\ shift.snd \in Int
  /\ DOMAIN moved = 1..Len(runs)
  /\ apart \in BOOLEAN /\ kept \in BOOLEAN
  /\ state \in {"reading", "done", "refused"}

Pairs == 1..(Len(runs) - 1)
Move(i) == CHOOSE m \in moved[i] : TRUE

\* In a finished file all samples of a run were moved by the same: the sound is where it was against the picture.
InStep == state = "done" => \A i \in 1..Len(runs) : Cardinality(moved[i]) = 1

\* In a finished file no run plays over the one before it, so no time is used twice.
RunsFollow == state = "done" =>
  \A i \in Pairs : First(runs[i + 1]) + Move(i + 1) > Last(runs[i]) + Move(i)

\* In a finished file nothing stands still where the clock jumped: the next run starts right behind. Only where a run lacks a
\* track and nothing but the join can save the stream may a pause be left.
NoHole == state = "done" =>
  \A i \in Pairs :
    (/\ ~(apart /\ (Lacks(runs[i]) \/ Lacks(runs[i + 1])))
     /\ (First(runs[i + 1]) <= Last(runs[i]) \/ First(runs[i + 1]) > Last(runs[i]) + 1 + Gap))
      => First(runs[i + 1]) + Move(i + 1) = Last(runs[i]) + Move(i) + 1

\* A stream is refused only when one of its runs has no sound or no picture.
WholeStreamsJoin == state = "refused" => \E i \in 1..Len(runs) : Lacks(runs[i])
=============================================================================
