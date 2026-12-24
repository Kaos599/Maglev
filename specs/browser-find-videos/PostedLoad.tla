----------------------------- MODULE PostedLoad -----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, outgoing, original, accepted
vars == <<phase, outgoing, original, accepted>>
\* A was on screen when the app approved B. Dispatch repeats the approval.
\* The next A callback either belongs to A or to a B-to-A redirect.
Init == /\ phase = 0 /\ outgoing = "A" /\ original \in {"A", "B"}
        /\ accepted = FALSE
Dispatch == /\ phase = 0 /\ phase' = 1
            /\ outgoing' = IF Design = "replace" THEN "B" ELSE outgoing
            /\ UNCHANGED <<original, accepted>>
Start == /\ phase = 1 /\ phase' = 2
         /\ accepted' = (outgoing # "A")
         /\ UNCHANGED <<original, outgoing>>
\* A confirmed main-frame failure needs the same two addresses as a commit.
Commit == /\ phase = 2 /\ phase' = 3
          /\ accepted' = (accepted \/ (Design # "drop" /\ original = "B"))
          /\ UNCHANGED <<original, outgoing>>
HistoryAndFinish == /\ phase = 3 /\ phase' = 4
                    /\ accepted' = (accepted /\ Design # "forget")
                    /\ UNCHANGED <<original, outgoing>>
Next == Dispatch \/ Start \/ Commit \/ HistoryAndFinish \/ (phase = 4 /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoLateStart == (phase = 2 => ~accepted)
CurrentOnly == (phase >= 3 => (accepted = (original = "B")))
Settled == <>(phase = 4)
=============================================================================
