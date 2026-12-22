--------------------------- MODULE MediaMime ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES path, mime, phase, saved
vars == <<path, mime, phase, saved>>
\* One successful binary HTTP response after status and range validation.
\* One previously written segment, or an empty whole-track part.
Prior == IF path = "whole" THEN 0 ELSE 1
Page == mime \in {"html", "xhtml"}
Init == /\ path \in {"segment", "range", "whole"}
        /\ mime \in {"html", "xhtml", "binary", "unknown"}
        /\ phase = "headers" /\ saved = Prior
\* fetch_vec_in and run_track check binary response headers before reading the body.
\* Text manifests are outside this model and continue through the parsers.
Check == /\ phase = "headers"
         /\ phase' = IF Page /\ Design = "guard" THEN "refused" ELSE "ready"
         /\ UNCHANGED <<path, mime, saved>>
\* Ordered segment write or the whole-track disk stream.
Write == /\ phase = "ready" /\ saved' = saved + 1
         /\ phase' = "done" /\ UNCHANGED <<path, mime>>
Terminal == phase \in {"refused", "done"}
Next == Check \/ Write \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoPageWritten == Page => saved = Prior
AcceptMedia == ~Page => <>(phase = "done")
Settles == <>Terminal
=========================================================================
