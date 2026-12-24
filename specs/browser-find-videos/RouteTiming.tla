--------------------------- MODULE RouteTiming ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES frame, start, finish, step, boundary, local, owner, pending, approved,
          cutoff, admitted, visit, proposal, echo
sample == <<frame, start, finish>>
auth == <<owner, pending, approved>>
handshake == <<visit, proposal, echo>>
vars == <<sample, step, boundary, local, auth, cutoff, admitted, handshake>>

\* One arbitrary retained resource. Times are ordered within a single frame.
\* Bind at 1, possible child history at 2, top change at 3, rebind at 6.
Init == /\ frame \in {"top", "child"}
        /\ start \in 0..7 /\ finish \in start..7
        /\ step = "initial" /\ boundary = 0 /\ local = 0
        /\ owner = 0 /\ pending = 0 /\ approved = 0
        /\ visit = 10 /\ proposal = 0 /\ echo = <<0, 0>>
        /\ cutoff = 0 /\ admitted = FALSE

First == /\ step = "initial" /\ step' = "bound"
         /\ owner' = 1 /\ pending' = 1
         /\ admitted' = (finish <= 1 /\ Design # "skipInitial")
         /\ UNCHANGED <<sample, boundary, local, approved, cutoff, handshake>>

\* A delayed reply for generation 1 can still arrive after invalidation.
Reply == /\ step \in {"bound", "gap", "rebound"}
         /\ ((pending = 1 /\ owner = 1) \/ (Design = "oldReply" /\ step = "rebound"))
         /\ approved' = 1 /\ pending' = 0
         /\ UNCHANGED <<sample, step, boundary, local, owner, cutoff, admitted, handshake>>

ChildHistory == /\ step = "bound" /\ frame = "child" /\ local = 0
                /\ local' = 2
                /\ UNCHANGED <<sample, step, boundary, auth, cutoff, admitted, handshake>>

\* Unchanged address or fragment alone, including while waiting for a bind.
Same == /\ step \in {"bound", "gap", "rebound"}
        /\ owner' = IF Design = "hash" THEN 0 ELSE owner
        /\ UNCHANGED <<sample, step, boundary, local, pending, approved, cutoff, admitted, handshake>>

\* A -> B changes the path, B -> C changes only the query. No fragments.
Address(g) == CASE g = 1 -> "/a"
                [] g \in {2, 4} -> "/b?q=x%20y"
                [] g = 3 -> "/b?q=z"
Current == IF boundary = 0 THEN 1 ELSE boundary - 1
Payload(g) == IF frame = "top" \/ Design = "leak" THEN Address(g) ELSE ""
Matches(g) == frame = "child" \/ Payload(g) = Address(Current)

\* boundary records the true event time. cutoff holds the script's saved time.
Change == /\ step = "bound" \/ (step = "gap" /\ boundary < 5)
          /\ step' = "gap" /\ boundary' = IF step = "bound" THEN 3 ELSE boundary + 1
          /\ cutoff' = IF frame = "top" THEN boundary' ELSE 0
          /\ owner' = IF Design = "delay" THEN owner ELSE 0
          /\ pending' = IF Design = "retain" THEN pending ELSE 0
          /\ approved' = IF Design = "retain" THEN approved ELSE 0
          /\ visit' = IF Design = "freeze" THEN visit ELSE visit + 1
          /\ proposal' = IF Design = "keep" THEN proposal ELSE 0
          /\ admitted' = FALSE
          /\ UNCHANGED <<sample, local, echo>>

Since == IF frame = "top" THEN (IF cutoff = 0 THEN 6 ELSE cutoff)
         ELSE IF Design = "child" /\ local # 0 THEN local ELSE 6
Eligible(t) == (IF Design = "finish" /\ frame = "top" THEN finish ELSE start) >= t

\* A matching proposal sends confirm:<documentId>:<visit>. B has two IDs.
\* The pending pair is <<proposal, visit>>. Neither field grants ownership.
Propose(g) ==
    /\ step = "gap" /\ frame = "top" /\ g \in 2..Current
    /\ proposal' = IF Matches(g) \/ Design = "blind" THEN g ELSE proposal
    /\ cutoff' = IF ~Matches(g) /\ Design = "consume" THEN 0 ELSE cutoff
    /\ UNCHANGED <<sample, step, boundary, local, auth, admitted, visit, echo>>

\* Native has processed history by this request. Keep one arbitrary echo
\* in transit, including across changes, to test delayed delivery.
Native(sender) ==
    /\ step = "gap" /\ frame = "top" /\ proposal # 0
    /\ sender = "registeredMain" \/ Design = "anySender"
    /\ proposal = Current \/ Design = "addressOnly"
    /\ echo' = <<proposal, visit>>
    /\ UNCHANGED <<sample, step, boundary, local, auth, admitted, cutoff, visit, proposal>>

Bind(g) ==
    /\ step = "gap" /\ step' = "rebound"
    /\ owner' = g /\ cutoff' = Since /\ proposal' = 0
    /\ admitted' = (finish <= 6 /\ Eligible(Since)
                    /\ (frame = "child" \/ Design # "skipReplay"))
    /\ UNCHANGED <<sample, boundary, local, pending, approved, visit, echo>>

Confirm ==
    /\ frame = "top" /\ echo[1] # 0
    /\ echo[1] = proposal \/ Design = "noPending"
    /\ echo[2] = visit \/ Design = "noVisit"
    /\ Bind(echo[1])

ChildBind == frame = "child" /\ Bind(Current)

Observe == /\ step = "rebound" /\ step' = "done"
           /\ admitted' = (admitted \/ (finish > 6 /\ Eligible(cutoff)))
           /\ UNCHANGED <<sample, boundary, local, auth, cutoff, handshake>>

Next == First \/ Reply \/ ChildHistory \/ Same \/ Change
        \/ (\E g \in 2..4 : Propose(g))
        \/ (\E sender \in {"registeredMain", "unregisteredMain", "child"} : Native(sender))
        \/ Confirm \/ ChildBind \/ Observe
        \/ (step = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

Buffered == step = "bound" /\ finish <= 1 => admitted
Stable == [][Same => UNCHANGED vars]_vars
Revoked == step = "gap" => owner = 0 /\ ~admitted
NoApproval == boundary # 0 => pending = 0 /\ approved = 0
NewRoute == step \in {"rebound", "done"}
TopOnly == \A g \in 1..4 : Payload(g) = (IF frame = "top" THEN Address(g) ELSE "")
Matching == proposal # 0 => Matches(proposal)
Preserved == step = "gap" /\ frame = "top" => cutoff = boundary /\ ENABLED Propose(Current)
CorrectOwner == NewRoute => owner = Current
Cleared == [][Change => proposal' = 0 /\ visit' = visit + 1]_vars
PendingOnly == [][Confirm => echo[1] = proposal]_vars
RegisteredOnly == /\ ~ENABLED Native("unregisteredMain")
                  /\ ~ENABLED Native("child")
CanConfirm == step = "gap" /\ frame = "top" /\ proposal = Current =>
              /\ ENABLED Native("registeredMain")
              /\ echo = <<Current, visit>> => ENABLED Confirm
Fresh == NewRoute /\ frame = "top" /\ admitted => start >= boundary
Recovered == NewRoute /\ frame = "top" /\ start >= boundary /\ finish <= 6 => admitted
ChildCutoff == NewRoute /\ frame = "child" /\ admitted => start >= 6
Live == step = "done" /\ start >= 6 => admitted
=========================================================================
