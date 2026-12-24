---------------------------- MODULE PlayerScan ----------------------------
EXTENDS Naturals
CONSTANT DESIGN
VARIABLES source, hidden, ad, dirty, shown, churn
vars == <<source, hidden, ad, dirty, shown, churn>>

Init == /\ source \in BOOLEAN /\ hidden \in BOOLEAN /\ ad \in BOOLEAN
        /\ dirty = TRUE /\ shown = FALSE /\ churn = FALSE
Scan == /\ dirty /\ dirty' = FALSE
        /\ shown' = (source /\ (~ad \/ DESIGN = "ads") /\ (~hidden \/ DESIGN # "size"))
        /\ UNCHANGED <<source, hidden, ad, churn>>
Attach == /\ ~source /\ source' = TRUE /\ dirty' = TRUE
          /\ UNCHANGED <<hidden, ad, shown, churn>>
Decorate == /\ ~dirty
            /\ dirty' = (DESIGN = "style") /\ churn' = dirty'
            /\ UNCHANGED <<source, hidden, ad, shown>>
Spec == Init /\ [][Scan \/ Attach \/ Decorate]_vars /\ WF_vars(Scan)
BeforePlay == source /\ ~ad /\ ~dirty => shown
NoAds == ad => ~shown
Quiet == ~churn
Found == (source /\ ~ad) ~> shown
=============================================================================
