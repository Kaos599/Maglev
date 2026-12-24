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
    /\ phase' = "captured" /\ part' = "empty" /\ pinned' = "ours" /\ adopted' = FALSE
    /\ UNCHANGED <<recorded, competed, substituted, target, targetTaken>>

\* The card drops out before the final rename, so putting the part back fails too. The row shows an error and Maglev
\* keeps running: no restore will look at the recovery slot before the next tap on Try again.
CardOut ==
    /\ phase = "captured"
    /\ phase' = "failed"
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

\* Try again, or any later start, with the card back. The part moves home first. While the slot holds anything that
\* can't move, the row stays failed: a new part would drop the saved identity, and with it the name of the slot.
TryAgain ==
    /\ phase \in {"failed", "restored"}
    /\ LET home == Design # "start-over" /\ recorded /\ part = "empty" /\ pinned = "ours"
           part2 == IF home THEN "ours" ELSE part
       IN
       /\ adopted' = (adopted \/ home)
       /\ pinned' = IF home THEN "empty" ELSE pinned
       /\ phase' = CASE part2 = "ours" -> "ready"
                      [] pinned' = "empty" \/ Design = "start-over" -> "restarted"
                      [] OTHER -> "failed"
       /\ part' = IF phase' = "restarted" /\ part = "empty" THEN "new" ELSE part2
    /\ UNCHANGED <<recorded, competed, substituted, target, targetTaken>>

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
    /\ phase \in {"ready", "captured", "failed", "direct-checked"}
    /\ phase' = "killed"
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

Compete ==
    /\ phase \in {"killed", "failed"} /\ part = "empty"
    /\ part' = "other" /\ competed' = TRUE
    /\ UNCHANGED <<phase, recorded, pinned, substituted, adopted, target, targetTaken>>

Substitute ==
    /\ phase \in {"killed", "failed"} /\ ~substituted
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

Next == Capture \/ CardOut \/ TryAgain \/ DirectCheck \/ FinalCompetition \/ SwapAfterRecheck \/ DirectRename
    \/ Kill \/ Compete \/ Substitute \/ Restore \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

NoClobber == competed => part = "other"
OnlyRecordedInode == adopted => (recorded /\ part = "ours")
Recoverable ==
    /\ (phase = "restored" /\ recorded /\ ~substituted) => (part = "ours" \/ (competed /\ pinned = "ours"))
    /\ (phase = "failed" /\ ~substituted) => pinned = "ours"
NeverTwice == phase = "restarted" => pinned = "empty"
TryAgainFinishes == [][(TryAgain /\ recorded /\ ~competed /\ ~substituted) => phase' = "ready"]_vars
UnrecordedHasNoStash == (~recorded /\ ~substituted) => pinned = "empty"
FinalNoClobber == targetTaken => target = "other"
StreamCanFinish == (phase = "direct-checked" /\ target = "empty" /\ part = "ours") => ENABLED DirectRename
====
