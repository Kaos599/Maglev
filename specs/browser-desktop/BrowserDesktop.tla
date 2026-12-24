---- MODULE BrowserDesktop ----
CONSTANT UaOnly
VARIABLES tag, desktop, hook, pending, wide, observer, zoom, retry
vars == <<tag, desktop, hook, pending, wide, observer, zoom, retry>>
Init == /\ tag = "none" /\ desktop = FALSE /\ hook = FALSE /\ pending = "idle"
        /\ wide = FALSE /\ zoom = "author" /\ observer = FALSE /\ retry = "none"

Layout(mode) ==
               /\ observer' = (mode /\ ~UaOnly)
               /\ wide' = observer'
               /\ zoom' = IF observer' THEN "overview" ELSE "author"
               /\ retry' = "none"

\* Keep one adopted node across repairs and cancellation until removal or a new document.
Apply(mode) == /\ Layout(mode)
               /\ tag' = IF tag = "none" THEN "none" ELSE IF wide' THEN "patched" ELSE "author"
Toggle == /\ desktop' = ~desktop
          /\ hook' \in {hook, desktop' /\ ~UaOnly}
          /\ Apply(desktop')
          /\ pending' = IF pending = "idle" THEN IF hook' THEN "early" ELSE "late"
                        ELSE pending
Navigate == /\ pending' = IF hook THEN "early" ELSE "late"
            /\ UNCHANGED <<tag, desktop, hook, wide, observer, zoom, retry>>
\* A previously registered script can run after the preference changes.
Start == /\ pending \in {"early","late"}
         /\ Layout(pending = "early") /\ tag' = "none"
         /\ pending' = "intermediate"
         /\ UNCHANGED <<desktop, hook>>
Commit == /\ pending = "intermediate"
          /\ Apply(desktop)
          /\ pending' = "idle"
          /\ UNCHANGED <<desktop, hook>>
Cancel == /\ pending # "idle"
          /\ pending' = "idle"
          /\ Apply(desktop)
          /\ UNCHANGED <<desktop, hook>>
Override == /\ observer /\ wide
            /\ wide' = FALSE /\ zoom' = "author" /\ retry' = "override" /\ tag' \in {"author", tag}
            /\ UNCHANGED <<desktop, hook, pending, observer>>
Repair == /\ retry # "none" /\ Apply(TRUE)
          /\ UNCHANGED <<desktop, hook, pending>>
\* Back or Forward may commit in the current document without a load cycle.
Traverse == /\ pending = "idle" /\ pending' = "history"
            /\ UNCHANGED <<tag, desktop, hook, wide, observer, zoom, retry>>
History(matches) == /\ pending = "history"
                    /\ pending' = IF matches THEN "idle" ELSE pending
                    /\ UNCHANGED <<tag, desktop, hook, wide, observer, zoom, retry>>
\* Removal during a burst leaves the last effective width until repair or reset.
RemoveTag(source) == /\ observer /\ wide /\ retry = "none"
                  /\ retry' = source /\ tag' = "none"
                  /\ UNCHANGED <<desktop, hook, pending, wide, observer, zoom>>
Pinch == /\ wide /\ zoom = "overview"
         /\ zoom' = "pinched"
         /\ UNCHANGED <<tag, desktop, hook, pending, wide, observer, retry>>
ZoomMatches == IF wide THEN zoom \in {"overview","pinched"} /\ (zoom = "overview" => ENABLED Pinch)
               ELSE zoom = "author"
OverviewOn == [][Toggle /\ ~desktop => zoom' = "overview"]_vars
HistorySettles == [][\A m \in BOOLEAN : History(m) => ((pending' = "idle") = m)]_vars
ReloadIdle == [][Toggle /\ pending = "idle" => pending' \in {"early","late"}]_vars
Next == Traverse \/ History(TRUE) \/ History(FALSE) \/ RemoveTag("authorRemoved") \/ RemoveTag("injectedRemoved")
        \/ Pinch \/ Toggle \/ Navigate \/ Start \/ Commit \/ Cancel \/ Override \/ Repair
AdoptionSurvives == [][Toggle /\ desktop /\ tag # "none" => tag' = "author"]_vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Commit \/ Cancel) /\ WF_vars(Repair)
LayoutMatches == pending = "idle" => (observer = desktop /\ wide = (desktop /\ retry # "override"))
Reversible == /\ retry # "none" => observer
              /\ (~desktop /\ pending = "idle") => ~observer
NoSecondLoad == [][Toggle /\ pending # "idle" => pending' = pending]_vars
ImmediateOff == [][Toggle /\ desktop => (~observer' /\ ~wide' /\ retry' = "none")]_vars
Settles == /\ pending # "idle" ~> pending = "idle"
           /\ retry # "none" ~> retry = "none"
====
