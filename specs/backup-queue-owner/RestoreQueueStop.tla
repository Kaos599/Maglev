---- MODULE RestoreQueueStop ----
EXTENDS Naturals

CONSTANT CheckStop

VARIABLES stopped, preflight, admitted, stopBoundary

vars == <<stopped, preflight, admitted, stopBoundary>>

Init == /\ stopped = FALSE
        /\ preflight = FALSE
        /\ admitted = 0
        /\ stopBoundary = 0

Check == /\ admitted < 2
         /\ ~preflight
         /\ ~stopped
         /\ preflight' = TRUE
         /\ UNCHANGED <<stopped, admitted, stopBoundary>>

Admit == /\ preflight
         /\ preflight' = FALSE
         /\ admitted' = admitted + 1
         /\ UNCHANGED <<stopped, stopBoundary>>

Stop == /\ ~stopped
        /\ ~CheckStop \/ ~preflight
        /\ stopped' = TRUE
        /\ stopBoundary' = admitted
        /\ UNCHANGED <<preflight, admitted>>

Next == Check \/ Admit \/ Stop
Spec == Init /\ [][Next]_vars

NoAdmissionAfterStop == stopped => admitted = stopBoundary
====
