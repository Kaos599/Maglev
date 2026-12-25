---- MODULE HoldAdmission ----
CONSTANT Design
VARIABLES hold, reminder, epoch, busy, stalePost
vars == <<hold, reminder, epoch, busy, stalePost>>

(* The reminder reserved an idle epoch and can remain in storage or OS work.
   A hold must reach JNI even if that work never returns. *)
Init ==
    /\ hold \in {"none", "requested"}
    /\ reminder = "reserved"
    /\ epoch = 0 /\ busy = FALSE /\ stalePost = FALSE

StartHold ==
    /\ hold = "requested"
    /\ (Design # "wait" \/ reminder # "reserved")
    /\ hold' = "in-jni" /\ epoch' = 1 /\ busy' = TRUE
    /\ UNCHANGED <<reminder, stalePost>>

FinishHold ==
    /\ hold = "in-jni" /\ hold' = "sent" /\ epoch' = 2
    /\ UNCHANGED <<reminder, busy, stalePost>>

FreshIdle ==
    /\ hold = "sent" /\ busy /\ busy' = FALSE
    /\ UNCHANGED <<hold, reminder, epoch, stalePost>>

HandOff ==
    /\ reminder = "reserved"
    /\ LET send == ~busy /\ (epoch = 0 \/ Design = "ignore-epoch")
       IN /\ reminder' = IF send THEN "posted" ELSE "discarded"
          /\ stalePost' = (send /\ epoch # 0)
    /\ UNCHANGED <<hold, epoch, busy>>

Next == StartHold \/ FinishHold \/ FreshIdle \/ HandOff
Spec == Init /\ [][Next]_vars /\ WF_vars(StartHold) /\ WF_vars(FinishHold)
HoldReachesNative == (hold = "requested") ~> (hold = "sent")
NoStalePost == ~stalePost
====
