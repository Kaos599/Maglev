---- MODULE Restoration ----
CONSTANT Design
VARIABLES phase, renamed, appended, description, width, injected
vars == <<phase, renamed, appended, description, width, injected>>

\* One injected or patched viewport. A page may add a separate viewport in the same task.
Init == /\ phase = "desktop" /\ width = "wide"
        /\ injected \in BOOLEAN
        /\ renamed = FALSE /\ appended = FALSE /\ description = FALSE
Edit == /\ phase = "desktop" /\ phase' = "edited"
        /\ renamed' \in BOOLEAN /\ (renamed' => injected) /\ appended' \in BOOLEAN
        /\ UNCHANGED injected
        /\ description' = renamed'
        /\ width' = IF appended' THEN "author" ELSE width
Repair == /\ phase = "edited" /\ phase' = "repaired"
          /\ width' = "wide"
          /\ description' = (description /\ Design # "reuse")
          /\ UNCHANGED <<renamed, appended, injected>>
Restore == /\ phase \in {"edited", "repaired"} /\ phase' = "mobile"
           /\ description' = (description /\ Design # "reuse")
           /\ width' = IF appended /\ ~(Design = "reset" /\ phase = "edited" /\ ~renamed)
                       THEN "author" ELSE IF injected THEN "natural" ELSE "older"
           /\ UNCHANGED <<renamed, appended, injected>>
Next == Edit \/ Repair \/ Restore \/ (phase = "mobile" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Edit) /\ WF_vars(Restore)
MetadataKept == renamed => description
WidthRestored == phase = "mobile" => width = (IF appended THEN "author" ELSE IF injected THEN "natural" ELSE "older")
Settles == <>(phase = "mobile")
====
