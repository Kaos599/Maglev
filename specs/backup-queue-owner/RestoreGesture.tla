---- MODULE RestoreGesture ----
EXTENDS Naturals
CONSTANT SharedEpoch
VARIABLES epoch, gesture, targets, staleStart
vars == <<epoch, gesture, targets, staleStart>>
Kinds == {"torrent", "link", "queue"}
Init == /\ epoch = 0
        /\ gesture = 0
        /\ targets = Kinds
        /\ staleStart = FALSE
Pause == /\ epoch = 0
         /\ epoch' = 1
         /\ UNCHANGED <<gesture, targets, staleStart>>
Admit == /\ (~SharedEpoch \/ gesture = epoch)
         /\ \E kind \in targets : targets' = targets \ {kind}
         /\ staleStart' = (staleStart \/ gesture # epoch)
         /\ UNCHANGED <<epoch, gesture>>
Retry == /\ gesture # epoch
         /\ gesture' = epoch
         /\ UNCHANGED <<epoch, targets, staleStart>>
Next == Pause \/ Admit \/ Retry
Spec == Init /\ [][Next]_vars
NoStaleStart == ~staleStart
====
