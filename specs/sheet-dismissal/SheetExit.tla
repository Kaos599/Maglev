---- MODULE SheetExit ----
EXTENDS Naturals
CONSTANT Guard
VARIABLES state, gesture, animation
vars == <<state, gesture, animation>>
Init == /\ state = "visible" /\ gesture = "active" /\ animation = "drag"
Close == /\ state = "visible" /\ state' = "closing"
         /\ animation' = "exit" /\ UNCHANGED gesture
Pan == /\ gesture = "active" /\ state # "gone"
       /\ gesture' \in {"active", "ended"}
       /\ animation' = IF Guard /\ state = "closing" THEN animation
                       ELSE IF gesture' = "active" THEN "drag" ELSE "spring"
       /\ UNCHANGED state
Finish == /\ state = "closing" /\ animation = "exit" /\ state' = "gone"
          /\ UNCHANGED <<gesture, animation>>
Next == Close \/ Pan \/ Finish \/ (state = "gone" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish)
ExitOwnsOffset == state = "closing" => animation = "exit"
Unmounts == (state = "closing") ~> (state = "gone")
====
