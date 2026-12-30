---- MODULE StreamPreview ----
VARIABLES screen, player, tapped, source, saved
vars == <<screen, player, tapped, source, saved>>

Init == /\ source \in {"live", "finite", "blocked"}
        /\ saved = FALSE
        /\ screen = "sheet"
        /\ player = FALSE
        /\ tapped = FALSE

Tap == /\ screen = "sheet"
       /\ source # "blocked"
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

Save == /\ screen = "sheet"
        /\ source = "finite"
        /\ saved' = TRUE
        /\ UNCHANGED <<source, screen, tapped, player>>

Choose == /\ screen = "sheet"
          /\ source' \in {"live", "finite", "blocked"}
          /\ saved' = FALSE
          /\ UNCHANGED <<screen, player, tapped>>

Next == Choose \/ Save \/ ((Dismiss \/ Tap \/ Launch \/ Fail \/ Leave) /\ UNCHANGED <<source, saved>>)
NoLiveSave == saved => source = "finite"
NoBlockedLaunch == source = "blocked" => ~player
Spec == Init /\ [][Next]_vars
TypeOK == /\ screen \in {"sheet", "opening", "expired", "preview", "error"}
          /\ source \in {"live", "finite", "blocked"} /\ saved \in BOOLEAN
          /\ player \in BOOLEAN /\ tapped \in BOOLEAN
ExplicitOnly == player => tapped
Released == player <=> (screen = "preview")
====
