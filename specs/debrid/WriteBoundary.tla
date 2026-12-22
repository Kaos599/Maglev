--------------------- MODULE WriteBoundary ---------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES op, step, session, cancelled, sent, child, failed, owned, deletes
vars == <<op,step,session,cancelled,sent,child,failed,owned,deletes>>
Init == /\ op \in {"create","refresh","stall"} /\ step = "waiting"
        /\ session = "current" /\ cancelled = FALSE /\ sent = FALSE
        /\ child = "needsLink" /\ failed = FALSE /\ owned = TRUE
        /\ deletes = IF op = "stall" THEN 1 ELSE 0
Change == /\ step = "waiting" /\ session = "current"
          /\ session' \in {"replacement","sameText","disconnected"}
          /\ UNCHANGED <<op,step,cancelled,sent,child,failed,owned,deletes>>
Cancel == /\ step = "waiting" /\ op \in {"stall","create"} /\ ~cancelled
          /\ cancelled' = TRUE
          /\ UNCHANGED <<op,step,session,sent,child,failed,owned,deletes>>
Commit ==
  /\ step = "waiting" /\ step' = "poll"
  /\ sent' = (op = "create" /\ (Design = "early" \/ (session = "current" /\ ~cancelled)))
  /\ child' = IF op = "refresh" /\ (session = "current" \/ Design = "poison")
              THEN "fileChanged" ELSE child
  /\ owned' = IF op = "stall" /\ (~cancelled \/ Design # "forget") THEN FALSE ELSE owned
  /\ UNCHANGED <<op,session,cancelled,failed,deletes>>
Poll == /\ step = "poll" /\ step' = "done"
        /\ failed' = (child = "fileChanged")
        /\ deletes' = IF cancelled /\ owned /\ op = "stall" THEN deletes + 1 ELSE deletes
        /\ UNCHANGED <<op,session,cancelled,sent,child,owned>>
Next == Change \/ Cancel \/ Commit \/ Poll \/ (step = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Commit) /\ WF_vars(Poll)
Authorized == sent => session = "current" /\ ~cancelled
FreshPoll == failed => session = "current"
Once == deletes <= 1
Progress == step = "done" /\ session = "current" /\ ~cancelled =>
              CASE op = "create" -> sent [] op = "refresh" -> failed [] OTHER -> ~owned
Settles == <>(step = "done")
=================================================================
