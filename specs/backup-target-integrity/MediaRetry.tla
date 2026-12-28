----------------------------- MODULE MediaRetry -----------------------------
EXTENDS FiniteSets
CONSTANT Broken
Choices == {"video", "audio"}
VARIABLES phase, existing, tried, skipped, failed
vars == <<phase, existing, tried, skipped, failed>>

Init == /\ phase = "ready"
        /\ existing \in SUBSET Choices
        /\ tried = {}
        /\ skipped = {}
        /\ failed = {}

Retry == /\ phase = "ready"
         /\ phase' = "done"
         /\ skipped' = IF Broken = "pageOnly" /\ existing # {} THEN Choices
                       ELSE IF Broken = "noQueueRead" THEN {} ELSE existing
         /\ tried' = Choices \ skipped'
         /\ failed' \in SUBSET tried'
         /\ UNCHANGED existing

Spec == Init /\ [][Retry \/ (phase = "done" /\ UNCHANGED vars)]_vars
SkipOnlyExisting == skipped \subseteq existing
NeverEnqueueExisting == (tried \cap existing) = {}
ExactCredit == phase = "done" => Cardinality((tried \ failed) \cup skipped \cup failed) = Cardinality(Choices)
=============================================================================
