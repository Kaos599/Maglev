----------------------------- MODULE Admission -----------------------------
(* The space check before a NEW download, for two downloads that each fit alone but not together. A resume, a retry or
   a rule's lift is another check, made by the engine under one lock: specs/transfer-rules/ResumeAll.tla.

   A new download's sheet check has no lock. It reads free space and what other downloads still need (pendingNeed), and the
   add is a later step that checks neither again:
     - an app sheet (utils/useDownloadAdmission.ts, app/add-torrent.tsx) reads free space when it opens and follows
       pendingNeed live;
     - the share card and the background adds (QuickShareAdd.lowSpace, EngineHost.feedFits) read both once.
   HTTP links check again in the engine under the admission lock when the size arrives (oneLock).
   Other starts rely on the storage guard to pause downloads under the reserve. *)
EXTENDS Naturals

CONSTANTS
  Sheets,  \* the downloads added from an app sheet; the others come from the share card or a background add
  DESIGN   \* "today"; "ignoresLinks" (the check leaves out what other downloads need); "oneLock" (HTTP links: the
           \* engine checks again under its lock, both numbers read in that one step)

Items == {"a", "b"}
Total == 6       \* free space at the start, in units
Reserve == 2     \* the storage guard's pause line
Sizes == {1, 3}  \* 3 and 3 fit one at a time but not together; 1 and 3 fit together

VARIABLES
  st,        \* each download: "new", "open" (its sheet or card is on screen), "writing", "held" (Storage full) or "done"
  size,      \* the size picked while open, else 0
  left,      \* what a started download still has to write
  free,      \* free space on the phone now
  seenFree,  \* the free space the open sheet or card read
  seenNeed,  \* what others needed when the card read it (a sheet follows it live, so 0 there)
  over       \* a download started without room for it: "no", "old" (on numbers that had changed) or "now" (on current ones)

vars == <<st, size, left, free, seenFree, seenNeed, over>>

TypeOK ==
  /\ st \in [Items -> {"new", "open", "writing", "held", "done"}]
  /\ size \in [Items -> {0} \cup Sizes]
  /\ left \in [Items -> 0..3]
  /\ free \in 0..Total
  /\ seenFree \in [Items -> 0..Total]
  /\ seenNeed \in [Items -> 0..3]
  /\ over \in {"no", "old", "now"}

Other(i) == IF i = "a" THEN "b" ELSE "a"

\* What the other download still has to write. One held as Storage full counts too: it goes on by itself.
OthersNeed(i) == IF st[Other(i)] \in {"writing", "held"} THEN left[Other(i)] ELSE 0

\* pendingNeed, as the design counts it.
Counted(i) == IF DESIGN = "ignoresLinks" THEN 0 ELSE OthersNeed(i)

\* The two numbers a start goes by.
FreeUsed(i) == IF DESIGN = "oneLock" THEN free ELSE seenFree[i]
NeedUsed(i) == IF DESIGN = "oneLock" \/ i \in Sheets THEN Counted(i) ELSE seenNeed[i]

Fits(i) == size[i] + Reserve + NeedUsed(i) <= FreeUsed(i)
NumbersAreCurrent(i) == FreeUsed(i) = free /\ NeedUsed(i) = Counted(i)

\* There is room for i next to the other download, whatever the check says.
HasRoom(i) == size[i] + Reserve + OthersNeed(i) <= free

Forget(i) ==
  /\ size' = [size EXCEPT ![i] = 0]
  /\ seenFree' = [seenFree EXCEPT ![i] = 0]
  /\ seenNeed' = [seenNeed EXCEPT ![i] = 0]

Init ==
  /\ st = [i \in Items |-> "new"]
  /\ size = [i \in Items |-> 0]
  /\ left = [i \in Items |-> 0]
  /\ free = Total
  /\ seenFree = [i \in Items |-> 0]
  /\ seenNeed = [i \in Items |-> 0]
  /\ over = "no"

\* You open a sheet or share a link, and it reads the numbers.
YouOpen(i) ==
  /\ st[i] = "new"
  /\ st' = [st EXCEPT ![i] = "open"]
  /\ \E n \in Sizes : size' = [size EXCEPT ![i] = n]
  /\ seenFree' = [seenFree EXCEPT ![i] = free]
  /\ seenNeed' = [seenNeed EXCEPT ![i] = IF i \in Sheets THEN 0 ELSE Counted(i)]
  /\ UNCHANGED <<left, free, over>>

\* You pick another quality, or tick other files. Free space is not read again.
YouPick(i) ==
  /\ i \in Sheets
  /\ st[i] = "open"
  /\ \E n \in Sizes \ {size[i]} : size' = [size EXCEPT ![i] = n]
  /\ UNCHANGED <<st, left, free, seenFree, seenNeed, over>>

\* A sheet reads free space again: every 5 s while the download doesn't fit, and when you come back to it.
SheetLooksAgain(i) ==
  /\ i \in Sheets
  /\ st[i] = "open"
  /\ seenFree[i] # free
  /\ seenFree' = [seenFree EXCEPT ![i] = free]
  /\ UNCHANGED <<st, size, left, free, seenNeed, over>>

YouClose(i) ==
  /\ st[i] = "open"
  /\ st' = [st EXCEPT ![i] = "new"]
  /\ Forget(i)
  /\ UNCHANGED <<left, free, over>>

\* You tap Start or Download, which is on only while the check says it fits.
YouStart(i) ==
  /\ st[i] = "open"
  /\ Fits(i)
  /\ st' = [st EXCEPT ![i] = "writing"]
  /\ left' = [left EXCEPT ![i] = size[i]]
  /\ over' = IF HasRoom(i) THEN over
             ELSE IF over = "now" \/ NumbersAreCurrent(i) THEN "now" ELSE "old"
  /\ Forget(i)
  /\ UNCHANGED free

DownloadWrites(i) ==
  /\ st[i] = "writing"
  /\ free > 0
  /\ free' = free - 1
  /\ left' = [left EXCEPT ![i] = left[i] - 1]
  /\ st' = [st EXCEPT ![i] = IF left[i] = 1 THEN "done" ELSE "writing"]
  /\ UNCHANGED <<size, seenFree, seenNeed, over>>

\* The storage guard finds free space under the reserve and pauses what writes.
GuardPauses ==
  /\ free < Reserve
  /\ \E i \in Items : st[i] = "writing"
  /\ st' = [i \in Items |-> IF st[i] = "writing" THEN "held" ELSE st[i]]
  /\ UNCHANGED <<size, left, free, seenFree, seenNeed, over>>

\* A real end: nothing is left to do here.
Rests ==
  /\ \A i \in Items : st[i] \in {"done", "held"}
  /\ UNCHANGED vars

Next ==
  \/ \E i \in Items : YouOpen(i) \/ YouPick(i) \/ SheetLooksAgain(i) \/ YouClose(i) \/ YouStart(i) \/ DownloadWrites(i)
  \/ GuardPauses
  \/ Rests

Spec == Init /\ [][Next]_vars

\* ---- Rules that hold today ----

\* A check whose numbers are still current never lets a download start without room for it.
FreshCheckIsRight == over # "now"

\* Free space goes under the reserve only after a download started on numbers that had changed.
ReserveLostOnlyToOldNumbers == over = "no" => free >= Reserve

\* ---- Rules that need the check and the add in one step ----

\* No new download starts without room for it next to the others.
StartsWithRoom == over = "no"

\* New downloads never take free space under the reserve.
ReserveKept == free >= Reserve
=============================================================================
