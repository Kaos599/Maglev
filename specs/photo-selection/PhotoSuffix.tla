------------------------- MODULE PhotoSuffix -------------------------
CONSTANT Design

\* Queue-supplied stem with a dot and the original post position.
\* "noPage" and "notRead" each lack one prerequisite despite the flag.
VARIABLES source, ext, mime, resumed, taken, phase, proposed, inspected, wanted, name
inputs == <<source, ext, mime, resumed, taken>>
vars == <<inputs, phase, proposed, inspected, wanted, name>>
Stem == "Garden.v2 3"
Original == <<Stem, ext>>
Partial == <<Stem, ext, " (1)">>
Jpeg == {"jpg", "jpeg"}
Supported == Jpeg \cup {"png"}

Init == /\ source \in {"queue", "unmarked", "legacy", "noPage", "notRead"}
        /\ ext \in Supported \cup {"webp"}
        /\ mime \in {"image/jpeg", "image/png", "unknown"}
        /\ resumed \in BOOLEAN /\ taken \in BOOLEAN
        /\ phase = "probe" /\ proposed = <<>>
        /\ inspected = <<>> /\ wanted = <<>>
        /\ name = IF resumed THEN Partial ELSE <<>>

\* The probe supplies a normalized Content-Type. Missing or unsupported
\* values are unknown. No byte read or later response chooses the suffix.
Marked == \/ source = "queue"
          \/ (Design = "trust" /\ source \in {"noPage", "notRead"})
          \/ (Design = "legacy" /\ source = "legacy")
          \/ (Design = "unmarked" /\ source = "unmarked")
Proposal ==
    LET target == CASE mime = "image/jpeg" -> IF ext \in Jpeg THEN ext ELSE "jpg"
                       [] mime = "image/png" -> "png"
                       [] Design = "guess" -> "jpg"
                       [] OTHER -> ext
    IN  IF Marked /\ (ext \in Supported \/ Design = "override") /\ Design # "keep"
        THEN <<IF Design = "stem" THEN "Garden" ELSE Stem, target>>
        ELSE Original

Probe == /\ phase = "probe"
         /\ IF resumed /\ Design # "forget"
            THEN /\ phase' = "reserved" /\ proposed' = <<>>
            ELSE /\ phase' = "inspect" /\ proposed' = Proposal
         /\ UNCHANGED <<inputs, inspected, wanted, name>>

Inspect == /\ phase = "inspect" /\ phase' = "reserve"
           /\ inspected' = IF Design = "skip" THEN Original ELSE proposed
           /\ UNCHANGED <<inputs, proposed, wanted, name>>

\* Only the collision counter can change at reservation. The folder may
\* already contain the proposed name, its part or another reservation.
Destination(p) == <<p[1], p[2], IF taken THEN " (1)" ELSE "">>
Reserve == /\ phase = "reserve" /\ phase' = "reserved"
           /\ wanted' = IF Design = "stale" THEN Original ELSE proposed
           /\ name' = Destination(wanted')
           /\ UNCHANGED <<inputs, proposed, inspected>>

\* A later response with a different type must leave the reservation intact.
Later == /\ phase = "reserved" /\ phase' = "done"
         /\ name' = IF Design = "rewrite" /\ ~resumed
                    THEN [name EXCEPT ![2] = IF @ = "png" THEN "jpg" ELSE "png"]
                    ELSE name
         /\ UNCHANGED <<inputs, proposed, inspected, wanted>>

Next == Probe \/ Inspect \/ Reserve \/ Later \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

\* Expected changes are expressed as mismatches independently of Proposal.
Expected == CASE source = "queue" /\ ext = "png" /\ mime = "image/jpeg" -> "jpg"
                 [] source = "queue" /\ ext \in Jpeg /\ mime = "image/png" -> "png"
                 [] OTHER -> ext
Correct == (~resumed /\ phase # "probe") => proposed[2] = Expected
KeepStem == (~resumed /\ phase # "probe") => proposed[1] = Stem
Resume == resumed => (name = Partial /\ proposed = <<>> /\ inspected = <<>> /\ wanted = <<>>)
SameProposal == /\ (phase = "reserve" => inspected = proposed)
                /\ (~resumed /\ phase \in {"reserved", "done"} =>
                       (inspected = proposed /\ wanted = proposed))
Stable == (~resumed /\ phase \in {"reserved", "done"}) => name = Destination(wanted)
Settles == <>(phase = "done")
======================================================================
