----------------------- MODULE InspectionVisibility -----------------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES phase, route, early, timing, signal, tab, peers, issued, visible,
          wire, awake, enabled, queued, running, bodies, spent
initial == <<phase, route, early, timing>>
policy == <<tab, peers>>
native == <<issued, visible>>
script == <<awake, enabled>>
jobs == <<queued, running>>
cost == <<bodies, spent>>
vars == <<initial, signal, policy, native, wire, script, jobs, cost>>

\* One sample each of buffered timing and early blob evidence.
\* 1 precedes the route change, 2 follows it, 0 means absent.
Init == /\ phase = "waiting"
        /\ route \in {"initial", "childSPA", "unknownSPA", "observedSPA"}
        /\ early \in 0..2 /\ timing \in 0..2 /\ signal = FALSE
        /\ tab \in {"ordinary", "optedOut", "private", "signIn"}
        /\ peers \in 0..2 /\ issued = FALSE /\ visible \in BOOLEAN
        /\ wire = <<>> /\ awake = visible /\ enabled = FALSE
        /\ queued = 0 /\ running = FALSE /\ bodies = 0 /\ spent = 0

Allowed == tab = "ordinary"
Eligible(t) == t # 0 /\ (route = "initial" \/ (route = "observedSPA" /\ t = 2))
Bind == /\ phase = "waiting" /\ phase' = "checked"
        /\ signal' = (Eligible(early) \/ (Design = "blob" /\ early # 0))
        /\ timing' = IF (Eligible(timing) \/ (Design = "child" /\ route = "childSPA")
                         \/ (Design = "unknown" /\ route = "unknownSPA")
                         \/ (Design = "allTop" /\ route = "observedSPA"))
                        /\ Design # "drop" THEN timing ELSE 0
        /\ UNCHANGED <<route, early, policy, native, wire, script, jobs, cost>>

\* Forget sample metadata after checking admission. Retain the blob signal.
Ready == /\ phase = "checked" /\ phase' = "live"
         /\ route' = "bound" /\ early' = 0 /\ timing' = 0
         /\ UNCHANGED <<signal, policy, native, wire, script, jobs, cost>>

Room == Len(wire) < 3
Signal == /\ phase = "live"
          /\ ~signal /\ signal' = TRUE
          /\ UNCHANGED <<initial, policy, native, wire, script, jobs, cost>>

\* The proxy serializes visibility notifications and inspection approvals.
Toggle == /\ phase = "live"
          /\ Room /\ visible' = ~visible
          /\ wire' = Append(wire, IF visible THEN "hide" ELSE IF issued THEN "resume" ELSE "show")
          /\ UNCHANGED <<initial, signal, policy, issued, script, jobs, cost>>

Grant == /\ phase = "live"
         /\ signal /\ ~issued /\ peers < 2 /\ Room
         /\ Allowed \/ Design = "restricted"
         /\ visible \/ Design = "hidden"
         /\ issued' = TRUE /\ wire' = Append(wire, "grant")
         /\ UNCHANGED <<initial, signal, policy, visible, script, jobs, cost>>

Deliver ==
    /\ phase = "live"
    /\ wire # <<>> /\ wire' = Tail(wire)
    /\ LET hide == Head(wire) = "hide"
           show == Head(wire) \in {"show", "resume"}
       IN /\ awake' = ~hide
          /\ enabled' = IF show THEN Head(wire) = "resume" /\ (peers = 0 \/ Design # "forget")
                        ELSE ~hide
          /\ queued' = IF hide /\ Design # "queue" THEN 0 ELSE queued
          /\ running' = IF hide /\ Design # "flight" THEN FALSE ELSE running
          /\ bodies' = IF show /\ Design = "refundBody" THEN 0 ELSE bodies
          /\ spent' = IF show /\ Design = "refundShared" THEN 0 ELSE spent
          /\ signal' = IF show /\ Design = "lose" THEN FALSE ELSE signal
    /\ UNCHANGED <<initial, policy, native>>

Header == /\ phase = "live"
          /\ spent < 4 /\ spent' = spent + 1
          /\ UNCHANGED <<initial, signal, policy, native, wire, script, jobs, bodies>>
Enqueue == /\ phase = "live"
           /\ enabled /\ awake /\ bodies < 2 /\ spent < 4
           /\ queued' = queued + 1 /\ bodies' = bodies + 1 /\ spent' = spent + 1
           /\ UNCHANGED <<initial, signal, policy, native, wire, script, running>>
Start == /\ phase = "live"
         /\ ~running
         /\ (awake /\ enabled /\ queued > 0)
            \/ (Design = "late" /\ ~awake /\ bodies > 0)
         /\ running' = TRUE /\ queued' = IF queued > 0 THEN queued - 1 ELSE 0
         /\ UNCHANGED <<initial, signal, policy, native, wire, script, cost>>
Finish == /\ phase = "live"
          /\ running /\ running' = FALSE
          /\ UNCHANGED <<initial, signal, policy, native, wire, script, queued, cost>>

Next == Bind \/ Ready \/ Signal \/ Toggle \/ Grant \/ Deliver \/ Header \/ Enqueue \/ Start \/ Finish
Spec == Init /\ [][Next]_vars

TimingSafe == phase = "checked" /\ timing # 0 => Eligible(timing)
BlobSafe == phase = "checked" => signal = Eligible(early)
Replay == [][Bind /\ Eligible(timing) => timing' = timing]_vars
Ordinary == /\ issued => Allowed
            /\ enabled => issued /\ awake
Persistent == [][issued => issued']_vars
Useful == /\ (enabled /\ bodies < 2 /\ spent < 4) => ENABLED Enqueue
          /\ (enabled /\ queued > 0 /\ ~running) => ENABLED Start
Active == phase = "live" /\ ~visible => ~ENABLED Grant
Suspended == ~awake => ~enabled /\ queued = 0 /\ ~running
NoStarts == ~awake => ~ENABLED Start /\ ~ENABLED Enqueue
Charged == [][Enqueue => bodies' = bodies + 1 /\ spent' = spent + 1]_vars
NoRefund == [][bodies' >= bodies /\ spent' >= spent]_vars
Limits == bodies <= 2 /\ spent <= 4 /\ (issued => peers < 2)
Restored == phase = "live" /\ wire = <<>> => awake = visible /\ enabled = (visible /\ issued)
Deferred == [][signal => signal']_vars
Available == phase = "live" /\ visible /\ Allowed /\ signal /\ ~issued /\ peers < 2 /\ Room
             => ENABLED Grant
=========================================================================
