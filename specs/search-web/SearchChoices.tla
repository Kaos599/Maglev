---------------------------- MODULE SearchChoices ---------------------------
(* Android Back unwinds inner views. A destructive clear requires confirmation.
   Preview and warning share one window. *)
VARIABLES screen, confirmed, cleared
vars == <<screen, confirmed, cleared>>
Init == /\ screen = "idle" /\ confirmed = FALSE /\ cleared = FALSE
Move(from, to) == /\ screen = from /\ screen' = to /\ UNCHANGED <<confirmed, cleared>>
Next == \/ Move("idle", "web")
        \/ Move("web", "add")
        \/ Move("web", "review")
        \/ Move("web", "idle")
        \/ Move("add", "web")
        \/ Move("review", "web")
        \/ Move("idle", "confirmClear")
        \/ Move("confirmClear", "idle")
        \/ /\ screen = "confirmClear" /\ screen' = "idle"
           /\ confirmed' = TRUE /\ cleared' = TRUE
        \/ Move("idle", "preview")
        \/ Move("preview", "warning")
        \/ Move("preview", "idle")
        \/ Move("idle", "warning")
        \/ Move("warning", "idle")
Spec == Init /\ [][Next]_vars
NoSilentClear == cleared => confirmed
BackUnwinds == [][(screen \in {"add","review"} => screen' = "web")]_vars
NoOverlap == [][(screen = "preview" => screen' \in {"warning","idle"})]_vars
=============================================================================
