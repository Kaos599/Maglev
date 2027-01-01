-------------------------- MODULE ShortAddress --------------------------
(* A link that leads to a fresh address with every request, and each address serves only one or two requests and then refuses.
   All of them give the same strong tag and size, and a tag vouches for one address only.

   Several connections (Several): the first answer is free to choose a file. An answer from another address is compared with the
   saved bytes by requests of its own, and an address that serves so few requests refuses those. The second refusal in a row
   ends that: every part stops, and from then on (InOrder) one request at a time asks for the first missing block. Its range
   begins and ends with bytes that are on disk, so the answer proves itself and costs no further request.

   Two files can be equal where a range begins: here they are in the first block. So the bytes that fill a gap are proven only when
   the gap closes, and until then the record says where they begin (loose). That is saved before the first of them (Mark), because
   you can pause and give another link, and Android can close Maglev, before the gap has closed.

   A file of four blocks stands for all: a gap of two between saved ones is the smallest that can be half filled. *)
EXTENDS Naturals

CONSTANTS
  DESIGN  \* "lean" (ShortAddress.cfg), or a rejected one, named in the other .cfg files

VARIABLES
  st,      \* run, done, changed (another file, every proven byte kept), waits (for a new link)
  disk,    \* saved, per block: none, or the file its bytes belong to
  from,    \* saved: the file whose address vouches for everything on disk, or none
  loose,   \* saved: the first block of the gap that is being filled, or 0. From there to the first missing one nothing is proven
  order,   \* one request at a time, in the order of the file
  misses,  \* comparisons in a row that got no answer
  asks,    \* ghost: requests in a row that brought no new block
  lost     \* ghost: saved bytes have to be fetched again

vars == <<st, disk, from, loose, order, misses, asks, lost>>

Blocks == 1..4
Files == {"a", "b"}
Saved == {i \in Blocks : disk[i] # "none"}
Limit == 5

\* What a comparison of block i sees.
Same(f, g, i) == f = g \/ i = 1

TypeOK ==
  /\ st \in {"run", "done", "changed", "waits"} /\ disk \in [Blocks -> Files \cup {"none"}] /\ from \in Files \cup {"none"}
  /\ loose \in 0..4 /\ order \in BOOLEAN /\ misses \in 0..2 /\ asks \in 0..(Limit + 1) /\ lost \in BOOLEAN

Init ==
  /\ st = "run" /\ disk = [i \in Blocks |-> "none"] /\ from = "none" /\ loose = 0 /\ order = FALSE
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
  /\ UNCHANGED <<st, from, loose>>

\* known: the address that vouches for the saved bytes answers again. spare: the address has requests left for a comparison.
\* "trustsTag": the same tag and size were enough.
Several ==
  /\ st = "run" /\ ~order
  /\ \E i \in Blocks \ Saved, file \in Files, known \in BOOLEAN, spare \in BOOLEAN :
       IF Saved = {} \/ (known /\ from = file) THEN
         Write(i, file, file) /\ loose' = 0 /\ UNCHANGED <<order, misses, lost>>
       ELSE IF DESIGN = "trustsTag" THEN
         Write(i, file, from) /\ UNCHANGED <<loose, order, misses, lost>>
       ELSE IF ~spare THEN Missed
       ELSE IF \A j \in Saved : Same(disk[j], file, j) THEN
         Write(i, file, file) /\ loose' = 0 /\ misses' = 0 /\ UNCHANGED <<order, lost>>
       ELSE
         st' = "changed" /\ UNCHANGED <<disk, from, loose, order, misses, asks, lost>>

Gap == CHOOSE k \in Blocks : disk[k] = "none" /\ \A j \in Blocks : j < k => disk[j] # "none"
Behind == \E k \in Saved : k > Gap

\* "keepsAddress": the record went on naming the address of the other blocks. "marksFront": it did so but for a gap at the front.
Marks == DESIGN # "keepsAddress" /\ (DESIGN = "marksFront" => Gap = 1)
Mark ==
  /\ st = "run" /\ order /\ loose = 0 /\ Behind /\ Marks
  /\ loose' = Gap /\ from' = "none" /\ UNCHANGED <<st, disk, order, misses, asks, lost>>

\* With nothing behind the gap the file follows the address of the answer. "leftOnly": only the bytes before a gap were asked for
\* again.
InOrder ==
  /\ st = "run" /\ order /\ (Behind /\ Marks => loose # 0)
  /\ \E file \in Files :
       LET i == Gap
           left == i > 1
           right == i < 4 /\ disk[i + 1] # "none" /\ DESIGN # "leftOnly"
           agrees == (left => Same(disk[i - 1], file, i - 1)) /\ (right => Same(disk[i + 1], file, i + 1))
       IN IF agrees
          THEN /\ Write(i, file, IF right \/ (loose = 0 /\ ~Behind) THEN file ELSE from)
               /\ loose' = (IF right THEN 0 ELSE loose)
          ELSE /\ st' = "changed" /\ UNCHANGED <<from, loose, asks>>
               /\ disk' = [j \in Blocks |-> IF loose # 0 /\ j >= loose /\ j < i THEN "none" ELSE disk[j]]
  /\ UNCHANGED <<order, misses, lost>>

\* The fresh address refuses at once, or the link does.
Refused ==
  /\ st = "run" /\ order /\ Fruitless /\ st' = (IF asks + 1 >= Limit THEN "waits" ELSE "run")
  /\ UNCHANGED <<disk, from, loose, order, misses, lost>>

\* What a run learned is gone with it. Only a gap with bytes that nobody vouches for is filled to its end in the same way.
Again == st' = "run" /\ order' = (loose' # 0 /\ disk[loose'] # "none") /\ misses' = 0 /\ asks' = 0 /\ UNCHANGED <<disk, lost>>

\* You pause and resume or try again, or Android closes Maglev and it starts again.
Restart == st # "done" /\ UNCHANGED <<from, loose>> /\ Again

\* Another link with the same tag and size. It is compared with the saved bytes, and while some of them are not proven it can agree
\* with those and not with the others. "newLinkVouches": its address then vouched for all of them.
NewLink ==
  /\ st # "done" /\ Saved # {}
  /\ \E file \in Files :
       IF loose = 0 THEN (\A j \in Saved : Same(disk[j], file, j)) /\ from' = file /\ loose' = 0
       ELSE /\ \E j \in Saved : Same(disk[j], file, j)
            /\ IF DESIGN = "newLinkVouches" THEN from' = file /\ loose' = 0 ELSE UNCHANGED <<from, loose>>
  /\ Again

Next == Several \/ Mark \/ InOrder \/ Refused \/ Restart \/ NewLink
Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* Bytes of two files are never delivered as one.
NeverMixed == st = "done" => \E file \in Files : \A i \in Blocks : Same(disk[i], file, i)
\* While they are in one part file, no address vouches for it.
Marked == from # "none" => \A i \in Saved : Same(disk[i], from, i)
\* What is on disk in front of the mark and behind the gap is from one file.
ProvenKept == \E file \in Files : \A i \in Saved : (loose = 0 \/ i < loose \/ i > Gap) => Same(disk[i], file, i)
\* A few requests in a row without a new byte end in an answer.
FewAsks == asks <= Limit
\* No proven byte is fetched again.
BytesKept == ~lost
=========================================================================
