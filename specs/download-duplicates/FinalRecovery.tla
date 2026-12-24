---- MODULE FinalRecovery ----
CONSTANT Design
VARIABLES phase, recorded, part, pinned, competed, substituted, adopted, target, targetTaken
vars == <<phase, recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

Init ==
    /\ phase = "ready" /\ recorded \in BOOLEAN
    /\ part = "ours" /\ pinned = "empty"
    /\ competed = FALSE /\ substituted = FALSE /\ adopted = FALSE
    /\ target = "empty" /\ targetTaken = FALSE

\* The no-hard-link path moves the only copy into the row's recovery slot.
Capture ==
    /\ phase = "ready"
    /\ recorded
    /\ phase' = "captured" /\ part' = "empty" /\ pinned' = "ours"
    /\ UNCHANGED <<recorded, competed, substituted, adopted, target, targetTaken>>

\* Unrecorded rows here are legacy streams. Recheck the open part before
\* the direct, exclusive rename. There is no intermediate pathname to recover.
DirectCheck ==
    /\ phase = "ready" /\ ~recorded /\ part = "ours"
    /\ phase' = "direct-checked"
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

FinalCompetition ==
    /\ phase = "direct-checked" /\ target = "empty"
    /\ target' = "other" /\ targetTaken' = TRUE
    /\ UNCHANGED <<phase, recorded, part, pinned, competed, substituted, adopted>>

\* The exclusive rename protects the destination. It cannot compare the source
\* inode in the same syscall, so a later source change is a separate step.
SwapAfterRecheck ==
    /\ phase = "direct-checked" /\ part = "ours"
    /\ part' = "foreign"
    /\ UNCHANGED <<phase, recorded, pinned, competed, substituted, adopted, target, targetTaken>>

DirectRename ==
    /\ phase = "direct-checked" /\ target = "empty" /\ Design # "no-stream"
    /\ phase' = "published" /\ target' = part /\ part' = "empty"
    /\ UNCHANGED <<recorded, pinned, competed, substituted, adopted, targetTaken>>

Kill ==
    /\ phase \in {"ready", "captured", "direct-checked"}
    /\ phase' = "killed"
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

Compete ==
    /\ phase = "killed" /\ part = "empty"
    /\ part' = "other" /\ competed' = TRUE
    /\ UNCHANGED <<phase, recorded, pinned, substituted, adopted, target, targetTaken>>

Substitute ==
    /\ phase = "killed" /\ ~substituted
    /\ pinned' = "foreign" /\ substituted' = TRUE
    /\ UNCHANGED <<phase, recorded, part, competed, adopted, target, targetTaken>>

Restore ==
    /\ phase = "killed"
    /\ phase' = "restored"
    /\ adopted' = (Design # "ephemeral"
        /\ (part = "empty" \/ Design = "replace")
        /\ ((recorded /\ pinned = "ours") \/ (Design = "trust-name" /\ pinned = "foreign")))
    /\ part' = IF adopted' THEN pinned ELSE part
    /\ pinned' = IF adopted' THEN "empty" ELSE pinned
    /\ UNCHANGED <<recorded, competed, substituted, target, targetTaken>>

Next == Capture \/ DirectCheck \/ FinalCompetition \/ SwapAfterRecheck \/ DirectRename
    \/ Kill \/ Compete \/ Substitute \/ Restore \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

NoClobber == competed => part = "other"
OnlyRecordedInode == adopted => (recorded /\ part = "ours")
Recoverable == (phase = "restored" /\ recorded /\ ~substituted) =>
    (part = "ours" \/ (competed /\ pinned = "ours"))
UnrecordedHasNoStash == (~recorded /\ ~substituted) => pinned = "empty"
FinalNoClobber == targetTaken => target = "other"
StreamCanFinish == (phase = "direct-checked" /\ target = "empty" /\ part = "ours") => ENABLED DirectRename
====
