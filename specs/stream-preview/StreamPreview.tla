---- MODULE StreamPreview ----
VARIABLES screen, player, tapped
vars == <<screen, player, tapped>>

Init == /\ screen = "sheet"
        /\ player = FALSE
        /\ tapped = FALSE

Tap == /\ screen = "sheet"
       /\ screen' = "opening"
       /\ tapped' = TRUE
       /\ UNCHANGED player

Dismiss == /\ screen = "opening"
           /\ screen' = "expired"
           /\ tapped' = FALSE
           /\ UNCHANGED player

Launch == /\ screen = "opening"
          /\ screen' = "preview"
          /\ player' = TRUE
          /\ UNCHANGED tapped

Fail == /\ screen \in {"opening", "preview"}
        /\ screen' = "error"
        /\ player' = FALSE
        /\ UNCHANGED tapped

Leave == /\ screen # "sheet"
         /\ screen' = "sheet"
         /\ player' = FALSE
         /\ tapped' = FALSE

Next == Dismiss \/ Tap \/ Launch \/ Fail \/ Leave
Spec == Init /\ [][Next]_vars
TypeOK == /\ screen \in {"sheet", "opening", "expired", "preview", "error"}
          /\ player \in BOOLEAN /\ tapped \in BOOLEAN
ExplicitOnly == player => tapped
Released == player <=> (screen = "preview")
====
