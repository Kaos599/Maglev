---- MODULE ListButtons ----
EXTENDS Naturals
CONSTANT Design
VARIABLES sources, filters, dropped
vars == <<sources, filters, dropped>>
Init == sources = 0 /\ filters = 0 /\ dropped = FALSE
TapSource == /\ sources = 0
             /\ LET refused == Design = "global" /\ filters > 0
                IN /\ sources' = IF refused THEN 0 ELSE 1
                   /\ dropped' = refused
             /\ UNCHANGED filters
TapFilter == /\ filters = 0 \/ (Design = "duplicate" /\ filters = 1)
             /\ LET refused == Design = "global" /\ sources > 0
                IN /\ filters' = IF refused THEN 0 ELSE filters + 1
                   /\ dropped' = refused
             /\ UNCHANGED sources
Daily == /\ sources = 0 /\ filters = 0
         /\ sources' = 1 /\ filters' = 1 /\ UNCHANGED dropped
SourceDone == /\ sources = 1 /\ sources' = 0 /\ UNCHANGED <<filters,dropped>>
FilterDone == /\ filters > 0 /\ filters' = filters - 1 /\ UNCHANGED <<sources,dropped>>
Next == TapSource \/ TapFilter \/ Daily \/ SourceDone \/ FilterDone
Spec == Init /\ [][Next]_vars /\ WF_vars(SourceDone) /\ WF_vars(FilterDone)
Responsive == dropped = FALSE
Single == filters <= 1 /\ sources <= 1
Released == ([]<>(sources = 0)) /\ ([]<>(filters = 0))
====
