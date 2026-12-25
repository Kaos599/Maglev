---------------------------- MODULE Admission ----------------------------
\* engine/add.rs reserves the hash through paused start and configuration.
\* engine/gate.rs checks it after engine/tick.rs snapshots session handles.
CONSTANT Design
VARIABLES phase, handle, scan, other
vars == <<phase, handle, scan, other>>

Init == /\ phase = "reserved"
        /\ handle = "absent"
        /\ scan = "idle"
        /\ other = "running"

Publish == /\ phase = "reserved"
           /\ phase' = "saving"
           /\ handle' = "initializing"
           /\ UNCHANGED <<scan, other>>

StartPaused == /\ phase = "saving"
               /\ phase' = IF handle = "live" THEN "rejected" ELSE "configuring"
               /\ handle' = IF handle = "live" THEN "live" ELSE "paused"
               /\ UNCHANGED <<scan, other>>

StoreFailed == /\ phase = "saving"
               /\ phase' = "failed"
               /\ handle' = "absent"
               /\ UNCHANGED <<scan, other>>

Release == /\ phase = "configuring"
           /\ phase' = "ready"
           /\ UNCHANGED <<handle, scan, other>>

Snapshot == /\ scan = "idle"
            /\ handle # "absent"
            /\ scan' = "seen"
            /\ UNCHANGED <<phase, handle, other>>

Gate == /\ scan = "seen"
        /\ scan' = IF Design = "unguarded" \/ phase = "ready" THEN "eligible" ELSE "idle"
        /\ UNCHANGED <<phase, handle, other>>

Resume == /\ scan = "eligible"
          /\ scan' = "idle"
          /\ handle' = IF handle = "absent" THEN "absent" ELSE "live"
          /\ UNCHANGED <<phase, other>>

PauseOther == /\ other = "running"
              /\ Design # "globalLock" \/ phase \notin {"saving", "configuring"}
              /\ other' = "paused"
              /\ UNCHANGED <<phase, handle, scan>>

Next == Publish \/ StartPaused \/ StoreFailed \/ Release \/ Snapshot \/ Gate \/ Resume \/ PauseOther
        \/ (phase = "failed" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Snapshot) /\ WF_vars(Gate) /\ WF_vars(Resume) /\ WF_vars(PauseOther)
NoDoubleStart == phase # "rejected"
ReadyBeforeLive == handle = "live" => phase = "ready"
RulesStayAvailable == other = "running" => ENABLED PauseOther
EventualResume == phase = "ready" ~> handle = "live"
=============================================================================
