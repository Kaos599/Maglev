----------------------------- MODULE Media -----------------------------
CONSTANT Design
VARIABLES step, reply, session
vars == <<step, reply, session>>
Init == /\ step \in {"list", "start", "renew", "addError"}
        /\ reply = "pending" /\ session = "current"
Rotate ==
  /\ step \in {"start", "renew", "addError"} /\ session = "current"
  /\ session' \in {"replaced","reconnected","disconnected"}
  /\ UNCHANGED <<step, reply>>
Read ==
  /\ step \in {"list", "start", "renew", "addError"}
  /\ reply' \in {"match", "wrongId", "missingField", "wrongSize", "busy", "refused"}
  /\ step = "addError" => reply' \in {"missingField", "busy", "refused"}
  \* The first listing has no earlier byte count. A changed size requires a selection.
  /\ step = "list" => reply' # "wrongSize"
  /\ UNCHANGED session
  /\ step' = IF session # "current" /\ (Design # "late" \/ step = "addError" \/ reply' = "match")
             THEN "ignored"
             ELSE IF reply' = "match" \/ (Design = step /\ reply' = IF step = "list" THEN "wrongId" ELSE "wrongSize")
             THEN "accepted" ELSE "handledError"
Done == step \in {"accepted", "handledError", "ignored"}
Next == Rotate \/ Read \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Read)
SameMedia == step = "accepted" => reply = "match"
CurrentOnly == Done => ((step = "ignored") = (session # "current"))
AcceptValid == session = "current" /\ reply = "match" => step = "accepted"
Settled == <>Done
========================================================================
