-------------------------- MODULE ShortAddress --------------------------
(* A link that leads to a fresh address with every request, and each address serves only one or two requests and then refuses.
   All of them give the same strong tag and size, and a tag vouches for one address only.

   Several connections (Several): the first answer is free to choose a file. An answer from another address is compared with the
   saved bytes by requests of its own, and an address that serves so few requests refuses those. The second refusal in a row
   ends that: from then on (InOrder) one request at a time asks for the first missing block, and its range begins and ends with
   bytes that are on disk, so the answer proves itself and costs no further request.

   A file of three blocks stands for all. The first missing one can be the front, with nothing before it. What comes there is not
   compared with anything until the gap closes, and the record says so (from = "none"), because Android can close Maglev in
   between. *)
EXTENDS Naturals

CONSTANTS
  DESIGN  \* "lean" (ShortAddress.cfg), or a rejected one, named in the other .cfg files

VARIABLES
  st,      \* run, done, changed (another file, every proven byte kept), waits (for a new link)
  disk,    \* saved, per block: none, or the file its bytes belong to
  from,    \* saved: the file whose address vouches for everything on disk, or none
  order,   \* one request at a time, in the order of the file
  misses,  \* comparisons in a row that got no answer
  asks,    \* ghost: requests in a row that brought no new block
  lost     \* ghost: saved bytes have to be fetched again

vars == <<st, disk, from, order, misses, asks, lost>>

Blocks == 1..3
Files == {"a", "b"}
Saved == {i \in Blocks : disk[i] # "none"}
Limit == 5

TypeOK ==
  /\ st \in {"run", "done", "changed", "waits"} /\ disk \in [Blocks -> Files \cup {"none"}] /\ from \in Files \cup {"none"}
  /\ order \in BOOLEAN /\ misses \in 0..2 /\ asks \in 0..(Limit + 1) /\ lost \in BOOLEAN

Init ==
  /\ st = "run" /\ disk = [i \in Blocks |-> "none"] /\ from = "none" /\ order = FALSE
  /\ misses = 0 /\ asks = 0 /\ lost = FALSE

Fruitless == asks' = (IF asks <= Limit THEN asks + 1 ELSE asks)

Write(i, file, vouches) ==
  /\ disk' = [disk EXCEPT ![i] = file] /\ from' = vouches /\ asks' = 0
  /\ st' = (IF Saved \cup {i} = Blocks THEN "done" ELSE "run")

\* The address refused the comparison. "asksAgain": the link was asked for a fresh one each time. "frontOnly": the split was
\* given up, and one connection went on from the first gap.
Front == {i \in Blocks : \A j \in 1..i : disk[j] # "none"}
Missed ==
  /\ Fruitless /\ misses' = (IF misses < 2 THEN misses + 1 ELSE misses)
  /\ order' = (DESIGN # "asksAgain" /\ misses >= 1)
  /\ IF DESIGN = "frontOnly" /\ misses >= 1
     THEN /\ disk' = [i \in Blocks |-> IF i \in Front THEN disk[i] ELSE "none"]
          /\ lost' = (lost \/ Saved # Front)
     ELSE UNCHANGED <<disk, lost>>
  /\ UNCHANGED <<st, from>>

\* known: the address that vouches for the saved bytes answers again. spare: the address has requests left for a comparison.
\* "trustsTag": the same tag and size were enough.
Several ==
  /\ st = "run" /\ ~order
  /\ \E i \in Blocks \ Saved, file \in Files, known \in BOOLEAN, spare \in BOOLEAN :
       IF Saved = {} \/ (known /\ from = file) THEN
         Write(i, file, file) /\ UNCHANGED <<order, misses, lost>>
       ELSE IF DESIGN = "trustsTag" THEN
         Write(i, file, from) /\ UNCHANGED <<order, misses, lost>>
       ELSE IF ~spare THEN Missed
       ELSE IF \A j \in Saved : disk[j] = file THEN
         Write(i, file, file) /\ misses' = 0 /\ UNCHANGED <<order, lost>>
       ELSE
         st' = "changed" /\ UNCHANGED <<disk, from, order, misses, asks, lost>>

\* "leftOnly": only the bytes before a gap were asked for again. "keepsAddress": the record went on naming the address of the
\* other blocks while the front had come from elsewhere.
InOrder ==
  /\ st = "run" /\ order
  /\ \E file \in Files :
       LET i == CHOOSE k \in Blocks : disk[k] = "none" /\ \A j \in Blocks : j < k => disk[j] # "none"
           left == i > 1
           right == i < 3 /\ disk[i + 1] # "none" /\ DESIGN # "leftOnly"
           agrees == (left => disk[i - 1] = file) /\ (right => disk[i + 1] = file)
           vouches ==
             IF Saved = {} \/ (right /\ from = "none") THEN file
             ELSE IF left \/ right \/ DESIGN = "keepsAddress" THEN from
             ELSE "none"
       IN IF agrees THEN Write(i, file, vouches)
          ELSE /\ st' = "changed" /\ UNCHANGED <<from, asks>>
               /\ disk' = [j \in Blocks |-> IF from = "none" /\ j < i THEN "none" ELSE disk[j]]
  /\ UNCHANGED <<order, misses, lost>>

\* The fresh address refuses at once, or the link does.
Refused ==
  /\ st = "run" /\ order /\ Fruitless /\ st' = (IF asks + 1 >= Limit THEN "waits" ELSE "run")
  /\ UNCHANGED <<disk, from, order, misses, lost>>

\* You pause and resume or try again, or Android closes Maglev and it starts again: what the run learned is gone.
Restart ==
  /\ st \in {"run", "waits"} /\ st' = "run" /\ order' = FALSE /\ misses' = 0 /\ asks' = 0
  /\ UNCHANGED <<disk, from, lost>>

Next == Several \/ InOrder \/ Refused \/ Restart
Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* Bytes of two files are never delivered as one.
NeverMixed == st = "done" => \A i, j \in Blocks : disk[i] = disk[j]
\* While they are in one part file, no address vouches for it.
Marked == from # "none" => \A i \in Saved : disk[i] = from
\* A few requests in a row without a new byte end in an answer.
FewAsks == asks <= Limit
\* No saved byte is fetched again.
BytesKept == ~lost
=========================================================================
