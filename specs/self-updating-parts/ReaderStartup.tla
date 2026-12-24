--------------------------- MODULE ReaderStartup ---------------------------
EXTENDS FiniteSets
CONSTANT Design
VARIABLES worker, waiting, stopped, launched
vars == <<worker,waiting,stopped,launched>>
Clients == {"first","second"}
Init == /\ worker = "running" /\ waiting = Clients
        /\ stopped = {} /\ launched = {}
Stop(c) == /\ c \in waiting \ stopped
           /\ stopped' = stopped \cup {c}
           /\ UNCHANGED <<worker,waiting,launched>>
Poll(c) == /\ c \in waiting \cap stopped
           /\ worker = "done" \/ Design # "blocked"
           /\ waiting' = waiting \ {c}
           /\ worker' = IF Design = "kill" THEN "killed" ELSE worker
           /\ UNCHANGED <<stopped,launched>>
Finish == /\ worker = "running" /\ worker' = "done"
          /\ UNCHANGED <<waiting,stopped,launched>>
Start(c) == /\ c \in waiting \ stopped /\ worker = "done"
            /\ waiting' = waiting \ {c} /\ launched' = launched \cup {c}
            /\ UNCHANGED <<worker,stopped>>
Next == (waiting = {} /\ worker = "done" /\ UNCHANGED vars) \/ Finish \/ \E c \in Clients : Stop(c) \/ Poll(c) \/ Start(c)
Spec == Init /\ [][Next]_vars /\ \A c \in Clients : WF_vars(Poll(c)) /\ WF_vars(Start(c))
Independent == worker # "killed" /\ stopped \cap launched = {}
CanDetach == \A c \in waiting \cap stopped : ENABLED Poll(c)
Released == \A c \in Clients : (c \in stopped) ~> (c \notin waiting)
=============================================================================
