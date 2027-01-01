------------------------- MODULE PeriodicBackup -------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Broken

\* A fresh document per wake window. Zero is an optional prior good copy.
Windows == {1, 2}
Docs == Windows \cup {0}
VARIABLES enabled, hour, claims, workers, run, valid, phase, orphan, probe,
          complete, files, verified, authorized, safeguard, current, journal, stale, wrongDelete,
          holds, short
schedule == <<enabled, hour, claims>>
job == <<workers, run, valid, phase>>
disk == <<complete, files, verified, authorized, safeguard, current, journal, stale, wrongDelete>>
\* One download link that is still in the list: the copies that hold it whole, and the copies that had
\* to leave it out. A copy in neither was made before you added the download or after you removed it.
links == <<holds, short>>
vars == <<schedule, job, disk, links, orphan, probe>>

Init ==
  /\ probe = "unknown" /\ orphan = {}
  /\ enabled = FALSE /\ hour = 1 /\ claims = 0
  /\ workers = 0 /\ run = 0 /\ valid = FALSE /\ phase = "idle"
  /\ current \in {{}, {0}} /\ safeguard = current
  /\ complete = current /\ files = current /\ verified = current /\ authorized = current
  /\ journal = {} /\ stale = FALSE /\ wrongDelete = FALSE
  /\ holds \in {{}, current} /\ short = {}

\* Enabling requires completed setup. Re-enabling cannot revive a revoked run.
Toggle ==
  /\ enabled' = ~enabled /\ valid' = FALSE
  /\ UNCHANGED <<links, probe, orphan, hour, claims, workers, run, phase, disk>>

Tick ==
  /\ hour = 1 /\ hour' = 2 /\ claims' = 0
  /\ UNCHANGED <<links, probe, orphan, enabled, job, disk>>

Claim ==
  /\ enabled /\ (claims = 0 \/ Broken = "repeat")
  /\ (workers = 0 \/ Broken = "overlap")
  /\ (journal = {} \/ Broken = "skip")
  /\ claims' = claims + 1 /\ workers' = workers + 1
  /\ run' = hour /\ valid' = TRUE /\ phase' = "collect"
  /\ UNCHANGED <<links, probe, orphan, enabled, hour, disk>>

Collect ==
  /\ phase = "collect" /\ valid
  /\ phase' \in {"ready", "incomplete"}
  /\ complete' = IF phase' = "ready" THEN complete \cup {run} ELSE complete
  /\ \/ UNCHANGED links
     \/ phase' = "ready" /\ holds' = holds \cup {run} /\ short' = short
     \/ phase' = "ready" /\ short' = short \cup {run} /\ holds' = holds
  /\ UNCHANGED <<probe, orphan, schedule, workers, run, valid, files, verified,
                 authorized, safeguard, current, journal, stale, wrongDelete>>

\* Publishing deletes the current copy unless it is the safeguard. A copy that leaves the link out may
\* not cause that while the current copy still holds the link. The run ends and the current copy stays.
WouldLoseLink == run \in short /\ (current \ safeguard) \cap holds # {}

\* A provider alias is rejected before opening a stream for writing.
Create ==
  /\ valid
  /\ ~WouldLoseLink \/ Broken = "shrink"
  /\ phase = "ready" \/ (phase = "incomplete" /\ Broken = "partial")
  /\ phase' = "created"
  /\ UNCHANGED <<links, probe, orphan, schedule, workers, run, valid, disk>>

SavePending ==
  /\ phase = "created" /\ valid
  /\ journal' = IF Broken = "alias" /\ current # {} THEN current
                ELSE IF Broken = "adopt" /\ orphan # {} THEN orphan ELSE {run}
  /\ files' = files \cup journal'
  /\ phase' = "reserved"
  /\ UNCHANGED <<links, probe, orphan, schedule, workers, run, valid, complete, verified,
                 authorized, safeguard, current, stale, wrongDelete>>

Write ==
  /\ phase = "reserved" /\ valid
  /\ verified' = verified \ journal
  /\ phase' = "writing"
  /\ UNCHANGED <<links, probe, orphan, schedule, workers, run, valid, complete, files, authorized, safeguard, current,
                 journal, stale, wrongDelete>>

Advance(before, after) ==
  /\ phase = before /\ valid /\ phase' = after
  /\ UNCHANGED <<links, probe, orphan, schedule, workers, run, valid, disk>>

\* Successful authentication, byte comparison and parsing are all required.
Verify ==
  /\ phase = "reopened" /\ valid
  /\ verified' = verified \cup journal /\ phase' = "checked"
  /\ UNCHANGED <<links, probe, orphan, schedule, workers, run, valid, complete, files, authorized, safeguard,
                 current, journal, stale, wrongDelete>>

Stop ==
  /\ workers' = 0 /\ run' = 0 /\ valid' = FALSE /\ phase' = "idle"

\* Commit the verified identity and success window together. The journal
\* switches atomically from the candidate to the former current document.
Publish ==
  /\ phase = "checked" \/ (Broken = "early" /\ phase = "closed")
  /\ enabled /\ (valid \/ Broken = "staleConsent")
  /\ authorized' = IF valid THEN authorized \cup journal ELSE authorized
  /\ safeguard' = IF safeguard = {} THEN journal ELSE safeguard
  /\ current' = journal /\ Stop
  /\ journal' = IF Broken = "retirePin" THEN current ELSE current \ safeguard
  /\ UNCHANGED <<links, probe, orphan, schedule, complete, files, verified, stale, wrongDelete>>

\* A crash or failed operation never promotes an abandoned candidate.
Interrupt ==
  /\ workers # 0 \/ journal # {}
  /\ probe' = "unknown"
  /\ orphan' = IF phase = "created" THEN orphan \cup {run} ELSE orphan
  /\ Stop /\ journal' = IF Broken = "forget" THEN {} ELSE journal
  /\ UNCHANGED <<links, schedule, complete, files, verified, authorized, safeguard, current, stale, wrongDelete>>

\* The provider now resolves the recorded identity to something else.
Changed ==
  /\ workers = 0 /\ journal # {} /\ stale' = TRUE
  /\ UNCHANGED <<links, probe, orphan, schedule, job, complete, files, verified, authorized, safeguard, current, journal, wrongDelete>>

\* Only former current documents have a publication record. A candidate
\* interrupted after verification but before commit has none.
Previous == journal \cap authorized # {}
CheckReplacement ==
  /\ workers = 0 /\ Previous /\ journal \cap files # {}
  /\ probe' \in {"missing", "unreadable", "verified"}
  /\ UNCHANGED <<links, orphan, schedule, job, disk>>

\* Retry after a crash between removal and acknowledgement only if absence
\* is confirmed. An unreadable document is not evidence of absence.
Remove ==
  /\ workers = 0 /\ journal \cap files # {}
  /\ ~stale \/ Broken = "name"
  /\ ~Previous \/ probe = "verified" \/ (Broken = "trustCommit" /\ probe \in {"missing", "unreadable"})
  /\ files' = files \ journal /\ wrongDelete' = stale
  /\ UNCHANGED <<links, probe, orphan, schedule, job, complete, verified, authorized, safeguard, current, journal, stale>>

\* A partial candidate is never a fallback. Relinquish ownership without touching the provider.
RetainPartial ==
  /\ workers = 0 /\ stale /\ journal # {} /\ ~Previous /\ journal \subseteq Windows
  /\ orphan' = orphan \cup journal /\ files' = files \ journal
  /\ journal' = {} /\ stale' = FALSE /\ probe' = "unknown"
  /\ UNCHANGED <<links, schedule, job, complete, verified, authorized, safeguard, current, wrongDelete>>

Acknowledge ==
  /\ workers = 0 /\ journal # {} /\ ~stale /\ journal \cap files = {}
  /\ journal' = {} /\ probe' = "unknown"
  /\ UNCHANGED <<links, orphan, schedule, job, complete, files, verified, authorized, safeguard, current, stale, wrongDelete>>

Next ==
  \/ Toggle \/ Tick \/ Claim \/ Collect \/ Create \/ SavePending \/ Write
  \/ Advance("writing", "closed") \/ Advance("closed", "reopened")
  \/ Verify \/ Publish \/ Interrupt \/ Changed \/ CheckReplacement \/ Remove \/ Acknowledge \/ RetainPartial

Spec == Init /\ [][Next]_vars
TypeOK ==
  /\ enabled \in BOOLEAN /\ valid \in BOOLEAN /\ stale \in BOOLEAN /\ wrongDelete \in BOOLEAN
  /\ hour \in Windows /\ run \in Docs /\ workers \in Nat /\ claims \in Nat
  /\ phase \in {"idle", "collect", "ready", "incomplete", "created", "reserved", "writing", "closed", "reopened", "checked"}
  /\ probe \in {"unknown", "missing", "unreadable", "verified"}
  /\ orphan \subseteq Windows
  /\ complete \subseteq Docs
  /\ files \subseteq Docs /\ verified \subseteq Docs /\ authorized \subseteq Docs
  /\ safeguard \subseteq Docs /\ Cardinality(safeguard) <= 1
  /\ current \subseteq Docs /\ journal \subseteq Docs
  /\ holds \subseteq Docs /\ short \subseteq Docs
  /\ Cardinality(current) <= 1 /\ Cardinality(journal) <= 1

CompleteFirst == (phase = "created" => run \in complete) /\ current \subseteq complete
VerifiedFirst == current \subseteq verified
ConsentAtCommit == current \subseteq authorized
OwnedOnly == ~wrongDelete /\ orphan \cap (files \cup journal) = {}
JournalCoversFiles == files \subseteq (current \cup safeguard \cup journal)
SafeguardSurvives ==
  /\ safeguard \subseteq (files \cap verified \cap authorized)
  /\ safeguard \cap journal = {}
  /\ \A first \in authorized : (\A d \in authorized : first <= d) => safeguard = {first}
OncePerWindow == claims <= 1
SingleWriter == workers <= 1
ReconcileFirst == phase = "collect" => journal = {}
PreserveFallback == Previous /\ probe \in {"missing", "unreadable"} => journal \subseteq files
\* While the latest copy leaves the link out, a saved copy that held it is still there.
LinkSurvives ==
  current \cap short # {} /\ holds \cap authorized # {} => holds \cap authorized \cap files # {}
LastGoodSurvives == current \subseteq files /\ current \cap journal = {}
=============================================================================
