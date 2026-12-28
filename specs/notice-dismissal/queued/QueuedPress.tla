---- MODULE QueuedPress ----
EXTENDS Naturals

CONSTANT Design
VARIABLES mounted, dismissed, blocked, closing, queued, attached, result
vars == <<mounted, dismissed, blocked, closing, queued, attached, result>>

(* Two occurrences may have identical text. A captured callback retains its
   original mount even if a new host later presents the same occurrence. *)
Init ==
  /\ mounted = 1 /\ dismissed = {} /\ blocked = {}
  /\ closing = {} /\ queued = 0 /\ attached = FALSE /\ result = "none"

Capture ==
  /\ mounted # 0 /\ mounted \notin dismissed /\ queued = 0
  /\ queued' = mounted /\ attached' = TRUE
  /\ UNCHANGED <<mounted, dismissed, blocked, closing, result>>

(* A swipe can wait for its exit timer. Accessibility Dismiss and reduced
   motion request removal immediately. None requires a render before Deliver. *)
Dismiss(input) ==
  /\ mounted # 0 /\ mounted \notin dismissed
  /\ dismissed' = dismissed \cup {mounted}
  /\ blocked' = IF Design = input THEN blocked ELSE blocked \cup {mounted}
  /\ closing' = IF input = "swipe" THEN closing \cup {mounted} ELSE closing
  /\ UNCHANGED <<mounted, queued, attached, result>>

(* Rejection of a gesture by itself must leave the action available. *)
Cancel ==
  /\ mounted # 0 /\ mounted \notin dismissed
  /\ blocked' = IF Design = "cancel" THEN blocked \cup {mounted} ELSE blocked
  /\ UNCHANGED <<mounted, dismissed, closing, queued, attached, result>>

Deliver ==
  /\ queued # 0
  /\ LET runs == attached /\ queued \notin blocked
         allowed == attached /\ queued = mounted /\ queued \notin dismissed
     IN result' = IF runs /\ ~allowed THEN "stale"
                  ELSE IF allowed /\ ~runs THEN "lost" ELSE "ok"
  /\ queued' = 0 /\ attached' = FALSE
  /\ UNCHANGED <<mounted, dismissed, blocked, closing>>

(* A stale timer settles only its own dismissal. *)
Finish(i) ==
  /\ i \in closing /\ closing' = closing \ {i}
  /\ UNCHANGED <<mounted, dismissed, blocked, queued, attached, result>>

(* While an exit is pending a sheet can reopen. The old mount is detached. *)
Commit(i) ==
  /\ i # mounted /\ (i = 0 \/ i \notin dismissed \/ i \in closing)
  /\ mounted' = i /\ attached' = FALSE
  /\ UNCHANGED <<dismissed, blocked, closing, queued, result>>

Remove ==
  /\ mounted \in dismissed \ closing
  /\ Commit(0)

Next ==
  \/ Capture \/ Deliver \/ Cancel \/ Dismiss("swipe") \/ Dismiss("accessibility")
  \/ \E i \in 0..2 : Commit(i) \/ Finish(i)

Spec == Init /\ [][Next]_vars /\ WF_vars(Deliver) /\ WF_vars(Remove)
        /\ (\A i \in 1..2 : WF_vars(Finish(i)))

NoDismissedAction == result # "stale"
LiveActionWorks == result # "lost"
Settles == /\ (queued # 0 ~> queued = 0)
           /\ (\A i \in 1..2 : i \in dismissed ~> (i \notin closing /\ mounted # i))
====
