----------------------------- MODULE YtDlpUpdate -----------------------------
(* The part that reads video pages (yt-dlp) replaces itself from yt-dlp's own
   GitHub releases, with no Maglev release in between. An update checks for a
   newer release, downloads it next to the copy in use, checks its SHA-256
   against the release's SHA2-256SUMS, swaps it in and runs it once
   (`--version`). The run passes: the update is kept. It fails (a release that
   needs a newer Python than the app ships): the previous copy goes back.

   Reads of a video page can run at any moment, and Android can close Maglev
   between any two steps. The rules: a read never runs a copy that wasn't
   checked, never sees the file change under it, and the last copy that worked
   is always on disk.

   Once a copy passed, Maglev compiles it in the background into a second file, and
   reads run that one because it starts sooner. The checked copy stays the one that
   counts: the compiled file runs only while the record on disk says it was made from
   the copy in use, and no read waits while it is made.

   Copies, by name:
     "builtin"  the copy inside the app; it works and the app's signature vouches for it
     "good"     a new release that works on the app's Python
     "better"   another one that works, so a working copy can be replaced by a working copy
     "broken"   a new release that fails on the app's Python (its checksum is fine)
     "tampered" a download whose bytes aren't the release's (cut short, or changed on the way)
     "none"     no file at that path
   The compiled file is named after the copy it was made from, or "tampered" when its
   bytes changed since. *)

CONSTANTS
  DESIGN  \* "owned" (passes), or a rejected one: "today", "noLock", "ignoreBackup", "unlockBeforeTest",
          \* "noStartupRollback", "trustCompiled", "lockCompile"

Copies == {"builtin", "good", "better", "broken", "tampered", "none"}
Releases == {"good", "better", "broken"}

\* The checksum matches, or the app's own signature covers it.
Verified(c) == c \in {"builtin", "good", "better", "broken"}
\* It runs on the app's Python.
Works(c) == c \in {"builtin", "good", "better"}

VARIABLES
  app,       \* "up" or "down": whether Maglev's process is running
  ready,     \* in memory: the start-up step (VideoSites.ensureInit) ran since Maglev came up
  file,      \* on disk: the copy at the path the library runs (no_backup/.../yt-dlp/yt-dlp)
  prev,      \* on disk: the copy kept as yt-dlp.prev until the new one passed its first run, or "none"
  tmp,       \* on disk: the download in progress, yt-dlp.new, or "none"
  step,      \* in memory: where the one updater is: "idle", "checked", "downloaded", "verified", "deleted", "kept", "swapped"
  release,   \* in memory: the release the check found, or "none"
  lock,      \* in memory: "free", "read" (a read runs) or "write" (the updater swaps and test-runs, or a compiled file goes in place)
  reading,   \* in memory: the copy the running read opened, "idle" when none runs
  lastGood,  \* no code: the newest copy that has worked so far. It exists only so a rule can name it.
  installed, \* on disk, in the status file: the copy the updater checked and saw run, or "none"
  comp,      \* on disk: what the compiled file (yt-dlp.compiled) was made from, or "none"
  rec,       \* on disk, in the status file: what the record says the compiled file was made from, or "none"
  cstep,     \* in memory: where the one compile is: "idle", "compiling", "placed"
  cjob,      \* in memory: the copy being compiled, or "none"
  via        \* in memory: which file the running read opened: "file", "compiled", "idle" when none runs

compiled == <<installed, comp, rec, cstep, cjob, via>>
vars == <<app, ready, file, prev, tmp, step, release, lock, reading, lastGood, compiled>>

TypeOK ==
  /\ app \in {"up", "down"}
  /\ ready \in BOOLEAN
  /\ file \in Copies
  /\ prev \in Copies
  /\ tmp \in Copies
  /\ step \in {"idle", "checked", "downloaded", "verified", "deleted", "kept", "swapped"}
  /\ release \in Releases \cup {"none"}
  /\ lock \in {"free", "read", "write"}
  /\ reading \in Copies \cup {"idle"}
  /\ lastGood \in Copies
  /\ installed \in Copies
  /\ comp \in Copies
  /\ rec \in Copies
  /\ cstep \in {"idle", "compiling", "placed"}
  /\ cjob \in Copies
  /\ via \in {"idle", "file", "compiled"}

\* A fresh install: the built-in copy is in place and nothing else.
Init ==
  /\ app = "up"
  /\ ready = FALSE
  /\ file = "builtin"
  /\ prev = "none"
  /\ tmp = "none"
  /\ step = "idle"
  /\ release = "none"
  /\ lock = "free"
  /\ reading = "idle"
  /\ lastGood = "builtin"
  /\ installed = "none"
  /\ comp = "none"
  /\ rec = "none"
  /\ cstep = "idle"
  /\ cjob = "none"
  /\ via = "idle"

\* The designs that compile. The other rejected ones were tried before there was a compiled file.
Compiles == DESIGN \in {"owned", "trustCompiled", "lockCompile"}
Owned == Compiles \/ DESIGN \in {"ignoreBackup", "noLock", "unlockBeforeTest", "noStartupRollback"}

\* The compiled file has the recorded hash, and the record names the copy in use, which
\* the updater checked and saw run.
Usable == comp # "none" /\ rec = comp /\ rec = file /\ installed = file

\* The file a read runs. "trustCompiled" looks only at the compiled file's own hash.
RunsCompiled ==
  /\ Compiles
  /\ IF DESIGN = "trustCompiled" THEN comp # "none" /\ rec = comp ELSE Usable

\* The first read or update after Maglev comes up. The shipped design first puts
\* back a copy whose test run never finished, and drops a half download. Then the
\* library copies its built-in copy in only when the path is empty.
MaglevGetsReady ==
  /\ app = "up" /\ ~ready /\ lock = "free"
  /\ LET back == Owned /\ DESIGN # "noStartupRollback" /\ prev # "none"
         f == IF back THEN prev ELSE file
     IN /\ file' = IF f = "none" THEN "builtin" ELSE f
        /\ prev' = IF back THEN "none" ELSE prev
  /\ tmp' = IF Owned THEN "none" ELSE tmp
  /\ ready' = TRUE
  /\ UNCHANGED <<app, step, release, lock, reading, lastGood, compiled>>

\* You open a video link (or a refused download asks for fresh links): yt-dlp runs
\* once. The shipped design waits for a swap to finish (read lock).
ReadStarts ==
  /\ (~Compiles \/ prev = "none")
  /\ app = "up" /\ ready /\ reading = "idle"
  /\ IF DESIGN \in {"today", "noLock"} THEN UNCHANGED lock
     ELSE /\ lock = "free"
          /\ lock' = "read"
  /\ reading' = IF RunsCompiled THEN comp ELSE file
  /\ via' = IF RunsCompiled THEN "compiled" ELSE "file"
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, lastGood, installed, comp, rec, cstep, cjob>>

ReadEnds ==
  /\ reading # "idle"
  /\ reading' = "idle"
  /\ via' = "idle"
  /\ lock' = IF lock = "read" THEN "free" ELSE lock
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, lastGood, installed, comp, rec, cstep, cjob>>

\* The daily job, "Check now" or the card's Update button. The shipped design
\* compares the release's SHA-256 with the file's own, so a copy already in place
\* is never downloaded again. Today the library compares a tag it saved.
CheckFindsNewer ==
  /\ app = "up" /\ ready /\ step = "idle"
  /\ prev = "none"
  /\ \E r \in Releases :
       /\ r # file
       /\ release' = r
  /\ step' = "checked"
  /\ UNCHANGED <<app, ready, file, prev, tmp, lock, reading, lastGood, compiled>>

\* The newest release is the copy in use already. It runs once more and is recorded, for
\* when Maglev was closed before the record of its update was written.
CheckFindsSame ==
  /\ Compiles /\ app = "up" /\ ready /\ step = "idle" /\ lock = "free" /\ prev = "none"
  /\ file \in Releases /\ Works(file) /\ installed # file
  /\ installed' = file
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, lock, reading, lastGood, comp, rec, cstep, cjob, via>>

\* The download lands next to the copy in use. Its bytes may not be the release's.
Download ==
  /\ app = "up" /\ step = "checked"
  /\ \E intact \in BOOLEAN : tmp' = IF intact THEN release ELSE "tampered"
  /\ step' = IF DESIGN = "today" THEN "verified" ELSE "downloaded"
  /\ UNCHANGED <<app, ready, file, prev, release, lock, reading, lastGood, compiled>>

\* SHA-256 of the download against SHA2-256SUMS. A mismatch is deleted.
ChecksumChecked ==
  /\ app = "up" /\ step = "downloaded"
  /\ IF tmp = release
     THEN /\ step' = "verified"
          /\ UNCHANGED tmp
     ELSE /\ step' = "idle"
          /\ tmp' = "none"
  /\ UNCHANGED <<app, ready, file, prev, release, lock, reading, lastGood, compiled>>

\* Today: the library deletes the yt-dlp folder, then copies the download in, and
\* nothing runs it before reads do.
TodayDeletesOld ==
  /\ DESIGN = "today" /\ app = "up" /\ step = "verified"
  /\ file' = "none"
  /\ step' = "deleted"
  /\ UNCHANGED <<app, ready, prev, tmp, release, lock, reading, lastGood, compiled>>

TodayCopiesNew ==
  /\ DESIGN = "today" /\ app = "up" /\ step = "deleted"
  /\ file' = tmp
  /\ tmp' = "none"
  /\ step' = "idle"
  /\ lastGood' = IF Works(tmp) THEN tmp ELSE lastGood
  /\ UNCHANGED <<app, ready, prev, release, lock, reading, compiled>>

\* The shipped design takes the write lock (it waits for a running read), then
\* keeps a copy of the file in use as yt-dlp.prev.
KeepPrevious ==
  /\ Owned /\ app = "up" /\ step = "verified"
  /\ IF DESIGN = "noLock" THEN UNCHANGED lock
     ELSE /\ lock = "free"
          /\ lock' = "write"
  /\ prev' = file
  /\ step' = "kept"
  /\ UNCHANGED <<app, ready, file, tmp, release, reading, lastGood, compiled>>

\* One rename puts the download at the path. The rejected "unlockBeforeTest" lets
\* reads in again before the new copy has run once.
Swap ==
  /\ Owned /\ app = "up" /\ step = "kept"
  /\ file' = tmp
  /\ tmp' = "none"
  /\ step' = "swapped"
  /\ lock' = IF DESIGN = "unlockBeforeTest" THEN "free" ELSE lock
  /\ UNCHANGED <<app, ready, prev, release, reading, lastGood, compiled>>

\* `yt-dlp --version` on the new copy. It runs: delete yt-dlp.prev. It fails: rename
\* yt-dlp.prev back. Either way the lock is let go. A pass also deletes the compiled file
\* and records the copy; Maglev can be closed before either.
TestRunPasses ==
  /\ Owned /\ app = "up" /\ step = "swapped" /\ Works(file)
  /\ prev' = "none"
  /\ lastGood' = file
  /\ lock' = IF lock = "write" THEN "free" ELSE lock
  /\ step' = "idle"
  /\ IF Compiles
     THEN /\ installed' \in {installed, file}
          /\ comp' \in {comp, "none"}
     ELSE UNCHANGED <<installed, comp>>
  /\ UNCHANGED <<app, ready, file, tmp, release, reading, rec, cstep, cjob, via>>

\* If rollback or backup deletion fails, the backup remains authoritative.
\* No new swap can overwrite it. Process restart can retry recovery.
RestoreBlocked ==
  /\ (Compiles \/ DESIGN = "ignoreBackup")
  /\ app = "up" /\ step = "swapped"
  /\ lock' = "free" /\ step' = "idle"
  /\ UNCHANGED <<app, ready, file, prev, tmp, release, reading, lastGood, compiled>>

TestRunFailsRollBack ==
  /\ Owned /\ app = "up" /\ step = "swapped" /\ ~Works(file)
  /\ file' = prev
  /\ prev' = "none"
  /\ lock' = IF lock = "write" THEN "free" ELSE lock
  /\ step' = "idle"
  /\ UNCHANGED <<app, ready, tmp, release, reading, lastGood, compiled>>

\* Some time after a read or an update, and with no lock: the compile reads the copy in
\* use once and compiles exactly the bytes that have the checked hash. Counting the try
\* drops the old record. The rejected "lockCompile" keeps the copy still with the lock.
CompileStarts ==
  /\ Compiles /\ app = "up" /\ ready /\ cstep = "idle"
  /\ installed = file /\ ~Usable
  /\ IF DESIGN = "lockCompile" THEN lock = "free" /\ lock' = "write" ELSE UNCHANGED lock
  /\ cstep' = "compiling"
  /\ cjob' = file
  /\ rec' = "none"
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, reading, lastGood, installed, comp, via>>

\* It fails, takes too long, doesn't run, or an update replaced the copy meanwhile.
CompileStops ==
  /\ cstep = "compiling"
  /\ cstep' = "idle"
  /\ cjob' = "none"
  /\ lock' = IF DESIGN = "lockCompile" THEN "free" ELSE lock
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, reading, lastGood, installed, comp, rec, via>>

\* The compiled file ran once under its temporary name. One rename puts it in place, only
\* when the lock is free right now and the copy in use is still the one it was made from.
CompiledPlaced ==
  /\ cstep = "compiling"
  /\ (DESIGN = "lockCompile" \/ lock = "free")
  /\ file = cjob /\ installed = cjob
  /\ lock' = "write"
  /\ comp' = cjob
  /\ cstep' = "placed"
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, reading, lastGood, installed, rec, cjob, via>>

\* Still under the lock: the record names the copy and both hashes.
CompiledRecorded ==
  /\ cstep = "placed"
  /\ rec' = cjob
  /\ cstep' = "idle"
  /\ cjob' = "none"
  /\ lock' = "free"
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, reading, lastGood, installed, comp, via>>

\* The compiled file's bytes change on disk while no read has it open.
CompiledDamaged ==
  /\ Compiles /\ comp \notin {"none", "tampered"} /\ via # "compiled"
  /\ comp' = "tampered"
  /\ UNCHANGED <<app, ready, file, prev, tmp, step, release, lock, reading, lastGood, installed, rec, cstep, cjob, via>>

\* Android can close Maglev at any moment, the daily job's process included.
\* Memory goes; the files stay as they are.
AndroidKillsMaglev ==
  /\ app = "up"
  /\ app' = "down"
  /\ ready' = FALSE
  /\ step' = "idle"
  /\ release' = "none"
  /\ lock' = "free"
  /\ reading' = "idle"
  /\ via' = "idle"
  /\ cstep' = "idle"
  /\ cjob' = "none"
  /\ UNCHANGED <<file, prev, tmp, lastGood, installed, comp, rec>>

\* You open Maglev, or WorkManager starts it for the daily job.
MaglevStarts ==
  /\ app = "down"
  /\ app' = "up"
  /\ UNCHANGED <<ready, file, prev, tmp, step, release, lock, reading, lastGood, compiled>>

Next ==
  \/ MaglevGetsReady \/ ReadStarts \/ ReadEnds
  \/ CheckFindsNewer \/ CheckFindsSame \/ Download \/ ChecksumChecked
  \/ TodayDeletesOld \/ TodayCopiesNew
  \/ KeepPrevious \/ Swap \/ TestRunPasses \/ TestRunFailsRollBack \/ RestoreBlocked
  \/ CompileStarts \/ CompileStops \/ CompiledPlaced \/ CompiledRecorded \/ CompiledDamaged
  \/ AndroidKillsMaglev \/ MaglevStarts

Spec == Init /\ [][Next]_vars

\* Rules.

\* A read only ever runs a copy whose checksum matched (or the app's own built-in copy).
NeverRunUnverified == reading \notin {"idle", "none"} => Verified(reading)

\* While a read runs, the file at the path is the complete copy it opened. Python
\* opens yt-dlp again by name for every module it loads, so a swap under a read breaks it.
NoReadSeesHalfSwap ==
  reading # "idle" => (reading # "none" /\ (IF via = "compiled" THEN comp ELSE file) = reading)

\* The last copy that worked is always on disk: in use, or kept to roll back to.
AlwaysAWorkingCopy == lastGood \in {file, prev}

\* A read only ever runs a copy that works on the app's Python.
ReadsRunAWorkingCopy == reading # "idle" => Works(reading)

\* A compiled file only ever runs in the name of the copy it was made from: the one in
\* use, which the updater checked and saw run.
CompiledIsTheCheckedCopy ==
  via = "compiled" => (reading = comp /\ reading = file /\ reading = installed)

\* Nothing but a swap, or the rename of a finished compiled file, keeps a read waiting.
CompilingHoldsNobodyUp ==
  lock = "write" => (step \in {"kept", "swapped"} \/ cstep = "placed")
=============================================================================
