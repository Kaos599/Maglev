---- MODULE FinalRecovery ----
CONSTANT Design
VARIABLES phase, recorded, part, pinned, competed, substituted, adopted, target, targetTaken,
    known,  \* the pinned file can still be recognised, by its number or by the saved record
    left,   \* what stays at a name the row has moved away from
    shelf   \* files moved out of the recovery slot to a visible name of their own
vars == <<phase, recorded, part, pinned, competed, substituted, adopted, target, targetTaken, known, left, shelf>>
beside == <<known, left, shelf>>

Init ==
    /\ phase = "ready" /\ recorded \in BOOLEAN
    /\ part = "ours" /\ pinned = "empty"
    /\ competed = FALSE /\ substituted = FALSE /\ adopted = FALSE
    /\ target = "empty" /\ targetTaken = FALSE
    /\ known = TRUE /\ left = "empty" /\ shelf = {}

\* A card that is put back can give the file another number. With the record deleted too, nothing says whose file
\* it is then.
Remount == known' \in (IF known THEN BOOLEAN ELSE {FALSE}) /\ UNCHANGED <<left, shelf>>

\* The no-hard-link path moves the only copy into the row's recovery slot.
Capture ==
    /\ phase = "ready"
    /\ recorded
    /\ phase' = "captured" /\ part' = "empty" /\ pinned' = "ours" /\ adopted' = FALSE
    /\ known' = TRUE
    /\ UNCHANGED <<recorded, competed, substituted, target, targetTaken, left, shelf>>

\* The card drops out before the final rename, so putting the part back fails too. The row shows an error and Maglev
\* keeps running: no restore will look at the recovery slot before the next tap on Try again.
CardOut ==
    /\ phase = "captured"
    /\ phase' = "failed" /\ Remount
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

\* Try again, or Resume after a start, with the card back. A file that is recognised moves home first, and
\* is finished straight from the slot when another file has the part's name. One that isn't gets a visible name, and the download starts again under a free
\* name. Nothing starts over while the slot holds anything: a new part would drop the saved identity, and with it the name
\* of the slot. "stuck" leaves what it can't recognise where it is.
TryAgain ==
    /\ phase \in {"failed", "restored"}
    /\ LET seen == Design # "start-over" /\ recorded /\ pinned # "empty"
           home == seen /\ pinned = "ours" /\ known
           direct == home /\ part # "empty"
           aside == seen /\ ~home /\ Design # "stuck"
       IN
       /\ adopted' = (adopted \/ (home /\ ~direct))
       /\ pinned' = IF home \/ aside THEN "empty" ELSE pinned
       /\ shelf' = IF aside THEN shelf \cup {pinned} ELSE shelf
       /\ phase' = CASE direct -> "published" [] home \/ part = "ours" -> "ready"
                      [] seen /\ ~home /\ ~aside /\ part # "ours" -> "failed"
                      [] OTHER -> "restarted"
       /\ left' = IF part # "empty" /\ phase' = "restarted" THEN part ELSE left
       /\ target' = IF direct THEN "ours" ELSE target
       /\ part' = CASE home /\ ~direct -> "ours"
                     [] phase' = "restarted" -> "new"
                     [] OTHER -> part
    /\ UNCHANGED <<recorded, competed, substituted, targetTaken, known>>

\* The row goes, with its file or without, and nothing leads to the slot any more. Only a file that is recognised is
\* deleted. "hidden" forgets the slot.
Remove ==
    /\ phase \in {"failed", "restored"} /\ recorded
    /\ phase' = "removed" /\ adopted' = FALSE
    /\ pinned' = IF Design = "hidden" THEN pinned ELSE "empty"
    /\ shelf' \in IF Design = "hidden" \/ pinned = "empty" THEN {shelf}
                  ELSE IF pinned = "ours" /\ known THEN {shelf, shelf \cup {pinned}}
                  ELSE {shelf \cup {pinned}}
    /\ UNCHANGED <<recorded, part, competed, substituted, target, targetTaken, known, left>>

\* Unrecorded rows here are legacy streams. Recheck the open part before
\* the direct, exclusive rename. There is no intermediate pathname to recover.
DirectCheck ==
    /\ phase = "ready" /\ ~recorded /\ part = "ours"
    /\ phase' = "direct-checked"
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken, beside>>

FinalCompetition ==
    /\ phase = "direct-checked" /\ target = "empty"
    /\ target' = "other" /\ targetTaken' = TRUE
    /\ UNCHANGED <<phase, recorded, part, pinned, competed, substituted, adopted, beside>>

\* The exclusive rename protects the destination. It cannot compare the source
\* inode in the same syscall, so a later source change is a separate step.
SwapAfterRecheck ==
    /\ phase = "direct-checked" /\ part = "ours"
    /\ part' = "foreign"
    /\ UNCHANGED <<phase, recorded, pinned, competed, substituted, adopted, target, targetTaken, beside>>

DirectRename ==
    /\ phase = "direct-checked" /\ target = "empty" /\ Design # "no-stream"
    /\ phase' = "published" /\ target' = part /\ part' = "empty"
    /\ UNCHANGED <<recorded, pinned, competed, substituted, adopted, targetTaken, beside>>

Kill ==
    /\ phase \in {"ready", "captured", "failed", "direct-checked"}
    /\ phase' = "killed" /\ Remount
    /\ UNCHANGED <<recorded, part, pinned, competed, substituted, adopted, target, targetTaken>>

Compete ==
    /\ phase \in {"killed", "failed"} /\ part = "empty"
    /\ part' = "other" /\ competed' = TRUE
    /\ UNCHANGED <<phase, recorded, pinned, substituted, adopted, target, targetTaken, beside>>

Substitute ==
    /\ phase \in {"killed", "failed"} /\ ~substituted
    /\ pinned' = "foreign" /\ substituted' = TRUE
    /\ UNCHANGED <<phase, recorded, part, competed, adopted, target, targetTaken, beside>>

Restore ==
    /\ phase = "killed"
    /\ phase' = "restored"
    /\ adopted' = (Design # "ephemeral"
        /\ (part = "empty" \/ Design = "replace")
        /\ ((recorded /\ pinned = "ours" /\ known) \/ (Design = "trust-name" /\ pinned = "foreign")))
    /\ part' = IF adopted' THEN pinned ELSE part
    /\ pinned' = IF adopted' THEN "empty" ELSE pinned
    /\ UNCHANGED <<recorded, competed, substituted, target, targetTaken, beside>>

Next == Capture \/ CardOut \/ TryAgain \/ Remove \/ DirectCheck \/ FinalCompetition \/ SwapAfterRecheck \/ DirectRename
    \/ Kill \/ Compete \/ Substitute \/ Restore \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

NoClobber == competed => (part = "other" \/ left = "other")
OnlyRecordedInode == adopted => (recorded /\ part = "ours")
Recoverable ==
    /\ (phase = "restored" /\ recorded /\ ~substituted) => (part = "ours" \/ pinned = "ours")
    /\ (phase = "restored" /\ recorded /\ ~substituted /\ known /\ ~competed) => part = "ours"
    /\ (phase = "failed" /\ ~substituted) => pinned = "ours"
\* A row starts over only when its own file is lost or can't be recognised, and never with the slot still in use.
NeverTwice == (phase = "restarted" /\ recorded) => (pinned = "empty" /\ (substituted \/ ~known))
TryAgainFinishes == [][(TryAgain /\ recorded /\ known /\ ~substituted) => phase' \in {"ready", "published"}]_vars
\* The bound is one tap with storage back. While storage refuses, the code leaves everything as it is.
TryAgainEnds == [][TryAgain => phase' \in {"ready", "published", "restarted"}]_vars
\* What leaves the slot is at a name you can see, or was recognised and deleted with its row.
NothingLost == [][(pinned # "empty" /\ pinned' = "empty") =>
    (part' = pinned \/ target' = pinned \/ pinned \in shelf' \/ (phase' = "removed" /\ pinned = "ours" /\ known))]_vars
NothingHidden == (phase \in {"restarted", "removed"} /\ recorded) => pinned = "empty"
UnrecordedHasNoStash == (~recorded /\ ~substituted) => pinned = "empty"
FinalNoClobber == targetTaken => target = "other"
StreamCanFinish == (phase = "direct-checked" /\ target = "empty" /\ part = "ours") => ENABLED DirectRename
====
