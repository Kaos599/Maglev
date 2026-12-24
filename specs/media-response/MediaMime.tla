--------------------------- MODULE MediaMime ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES path, label, body, phase, saved
vars == <<path, label, body, phase, saved>>
\* One successful binary HTTP response after status and range validation.
\* A key stands for the segment it unlocks.
\* One previously written segment, or an empty whole-track part.
Prior == IF path = "whole" THEN 0 ELSE 1
Labelled == label \in {"html", "xhtml"}
Page == Labelled /\ body = "document"
\* Only a whole track is written while it arrives, so its label has to decide.
Refuse == CASE Design = "guard" -> IF path = "whole" THEN Labelled ELSE Page
            [] Design = "label" -> Labelled
            [] OTHER -> FALSE
Init == /\ path \in {"key", "segment", "range", "whole"}
        /\ label \in {"html", "xhtml", "binary", "unknown"}
        /\ body \in {"document", "media"}
        /\ phase = "headers" /\ saved = Prior
\* fetch_vec_in reads a key or segment into memory first. run_track checks a whole track's headers.
\* Text manifests are outside this model and continue through the parsers.
Check == /\ phase = "headers"
         /\ phase' = IF Refuse THEN "refused" ELSE "ready"
         /\ UNCHANGED <<path, label, body, saved>>
\* Ordered segment write or the whole-track disk stream.
Write == /\ phase = "ready" /\ saved' = saved + 1
         /\ phase' = "done" /\ UNCHANGED <<path, label, body>>
Terminal == phase \in {"refused", "done"}
Next == Check \/ Write \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoPageWritten == Page => saved = Prior
KeepsMedia == phase = "refused" => (body = "document" \/ path = "whole")
AcceptMedia == ~Labelled => <>(phase = "done")
Settles == <>Terminal
=========================================================================
