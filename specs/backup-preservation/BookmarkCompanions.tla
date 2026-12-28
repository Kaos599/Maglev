---------------------- MODULE BookmarkCompanions ----------------------
CONSTANT Broken
VARIABLES pages, folders, chosen, phase, applied
vars == <<pages, folders, chosen, phase, applied>>

\* A valid list has one new item and passes local capacity and read checks.
\* A rejected list was supplied but removed by the parser before dispatch.
Kinds == {"missing", "valid", "rejected"}
Init ==
    /\ pages \in Kinds /\ folders \in Kinds /\ chosen \in BOOLEAN
    /\ phase = "parsed" /\ applied = {}

Supplied == (IF pages = "valid" THEN {"pages"} ELSE {})
            \union (IF folders = "valid" THEN {"folders"} ELSE {})
Rejected == "rejected" \in {pages, folders}
Restore ==
    /\ phase = "parsed" /\ phase' = "done"
    /\ applied' = IF ~chosen \/ (Rejected /\ Broken # "ignoreRejected")
                     \/ (Broken = "requirePair" /\ "missing" \in {pages, folders})
                  THEN {} ELSE Supplied
    /\ UNCHANGED <<pages, folders, chosen>>
Next == Restore \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

UnchosenUntouched == ~chosen => applied = {}
RejectBoth == Rejected => applied = {}
MergeSupplied == phase = "done" /\ chosen /\ ~Rejected => applied = Supplied
=============================================================================
