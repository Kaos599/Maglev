---- MODULE ResumeHandoff ----
CONSTANT Design
VARIABLES resume, queued, running, pause, selected, held
vars == <<resume, queued, running, pause, selected, held>>

Init ==
    /\ resume = "waiting" /\ queued = TRUE /\ running = FALSE
    /\ pause = "none" /\ selected = FALSE /\ held = FALSE

Request ==
    /\ pause = "none"
    /\ pause' = "requested"
    /\ UNCHANGED <<resume, queued, running, selected, held>>

Admit ==
    /\ resume = "waiting" /\ ~held
    /\ resume' = "admitted"
    /\ queued' = (Design # "early-clear")
    /\ UNCHANGED <<running, pause, selected, held>>

Handoff ==
    /\ resume = "admitted"
    /\ resume' = "finished" /\ queued' = FALSE /\ running' = TRUE
    /\ UNCHANGED <<pause, selected, held>>

List ==
    /\ pause = "requested"
    /\ pause' = "listed" /\ selected' = (queued \/ running)
    /\ UNCHANGED <<resume, queued, running, held>>

Mark ==
    /\ pause = "listed"
    /\ pause' = "marked" /\ held' = selected
    /\ queued' = (queued /\ ~selected)
    /\ UNCHANGED <<resume, running, selected>>

CompletePause ==
    /\ pause = "marked"
    /\ (~selected \/ resume # "admitted" \/ Design = "no-fence")
    /\ pause' = "done" /\ running' = (running /\ ~selected)
    /\ UNCHANGED <<resume, queued, selected, held>>

Next == Request \/ Admit \/ Handoff \/ List \/ Mark \/ CompletePause \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Handoff)
    /\ WF_vars(List) /\ WF_vars(Mark) /\ WF_vars(CompletePause)

NoStartAfterPause == pause = "done" => ~running
PauseSettles == pause = "requested" ~> pause = "done"
====
