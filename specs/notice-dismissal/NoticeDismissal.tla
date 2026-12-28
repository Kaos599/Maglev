---- MODULE NoticeDismissal ----
EXTENDS Naturals, Sequences

CONSTANT Design
VARIABLES shown, queue, serial, dragged, accepted, cleared, mounted, tapped, ranAction
vars == <<shown, queue, serial, dragged, accepted, cleared, mounted, tapped, ranAction>>

(* All notices have identical text. The serial stands for the identity of this presentation. *)
Init ==
  /\ shown = 0 /\ queue = <<>> /\ serial = 0
  /\ dragged = 0 /\ accepted = FALSE /\ cleared = <<0, 0>>
  /\ mounted = 0 /\ tapped = <<0, 0, FALSE>> /\ ranAction = FALSE

Offer(replace) ==
  /\ serial < 4
  /\ serial' = serial + 1
  /\ shown' = IF shown = 0 \/ replace THEN serial' ELSE shown
  /\ queue' = IF shown = 0 THEN queue
               ELSE IF ~replace THEN Append(queue, serial')
               ELSE IF accepted /\ shown = dragged /\ Design # "requeuesAccepted"
                    THEN queue ELSE <<shown>> \o queue
  /\ UNCHANGED <<dragged, accepted, cleared, mounted, tapped, ranAction>>

Start ==
  /\ shown # 0 /\ mounted = shown /\ dragged = 0
  /\ dragged' = shown /\ accepted' = FALSE
  /\ UNCHANGED <<shown, queue, serial, cleared, mounted, tapped, ranAction>>

Release(valid) ==
  /\ dragged # 0 /\ ~accepted
  /\ accepted' = (valid /\ shown = dragged)
  /\ dragged' = IF accepted' THEN dragged ELSE 0
  /\ UNCHANGED <<shown, queue, serial, cleared, mounted, tapped, ranAction>>

Advance ==
  /\ shown' = IF Len(queue) > 0 THEN Head(queue) ELSE 0
  /\ queue' = IF Len(queue) > 0 THEN Tail(queue) ELSE queue

Expire ==
  /\ shown # 0 /\ Advance
  /\ UNCHANGED <<serial, dragged, accepted, cleared, mounted, tapped, ranAction>>

Complete ==
  /\ accepted
  /\ IF shown = dragged \/ (Design = "wrongIdentity" /\ shown # 0)
       THEN /\ Advance /\ cleared' = <<dragged, shown>>
            /\ ranAction' = (Design = "firesAction")
       ELSE UNCHANGED <<shown, queue, cleared, mounted, tapped, ranAction>>
  /\ dragged' = 0 /\ accepted' = FALSE
  /\ UNCHANGED <<serial, mounted, tapped>>

(* The old button can still be mounted after the live notice changed. A host
   recreation drops its button without changing the accepted occurrence. *)
Commit ==
  /\ mounted' \in {0, shown}
  /\ UNCHANGED <<shown, queue, serial, dragged, accepted, cleared, tapped, ranAction>>

(* A queued button callback still belongs to the presentation that created it. *)
Tap(origin) ==
  /\ shown # 0
  /\ origin = mounted
  /\ origin = shown \/ Design = "staleAction"
  /\ ~(accepted /\ shown = dragged) \/ Design = "exitAction"
  /\ tapped' = <<origin, shown, accepted /\ shown = dragged>>
  /\ UNCHANGED <<shown, queue, serial, dragged, accepted, cleared, mounted, ranAction>>

Next ==
  \/ \E origin \in 1..serial : Tap(origin)
  \/ \E b \in BOOLEAN : Offer(b) \/ Release(b)
  \/ Commit \/ Start \/ Expire \/ Complete

Spec == Init /\ [][Next]_vars
OnlyLiveAction == tapped[1] = tapped[2] /\ ~tapped[3]
OnlyOriginClears == cleared[1] = cleared[2]
DismissIsPassive == ~ranAction
AcceptedStaysOutOfQueue ==
  accepted => \A i \in 1..Len(queue) : queue[i] # dragged
====
