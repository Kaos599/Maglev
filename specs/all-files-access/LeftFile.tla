---- MODULE LeftFile ----
CONSTANT Design
\* A file of Maglev's that the person unticked. disk: "ours", "none" (deleted in a file manager) or "theirs" (their own file
\* came to the name). left: Maglev noted that the name is the person's. lost: their file was deleted or written over.
VARIABLES disk, left, asked, lost
vars == <<disk, left, asked, lost>>
Init == disk = "ours" /\ left = FALSE /\ asked = FALSE /\ lost = FALSE
Delete == disk = "ours" /\ disk' = "none" /\ UNCHANGED <<left, asked, lost>>
Put == disk = "none" /\ disk' = "theirs" /\ UNCHANGED <<left, asked, lost>>
\* A file that is gone, or that isn't the one of the last look, is not Maglev's.
Seen == left \/ (Design # "trusts" /\ disk # "ours")
Look == left' = Seen /\ UNCHANGED <<disk, asked, lost>>
\* Each of these looks first. Rejected "trusts" (as it was): nobody looks. "scans": only the look every now and then does.
Now == IF Design = "scans" THEN left ELSE Seen
Remove == /\ ~asked /\ lost' = (lost \/ (disk = "theirs" /\ ~Now)) /\ disk' = (IF Now THEN disk ELSE "none") /\ left' = Now
          /\ UNCHANGED asked
Tick == /\ ~asked /\ disk # "none" /\ left' = Now /\ asked' = (Now /\ disk = "theirs") /\ lost' = (lost \/ (disk = "theirs" /\ ~Now))
        /\ UNCHANGED disk
Next == Delete \/ Put \/ Look \/ Remove \/ Tick \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

TheirsStays == ~lost
====
