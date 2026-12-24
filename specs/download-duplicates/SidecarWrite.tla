---------------- MODULE SidecarWrite ----------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES action, phase, side, outcome
vars == <<action, phase, side, outcome>>
\* Inspect maps to do_probe/keep_name or conflict_locked/resume_work_safe.
\* Write maps to start_kept_copy before choose_parts, or dispatch_guarded
\* and sidecar_matches immediately before the staged metadata rename.
\* A pending reservation survives a pause/restart. The model bounds one
\* substitution, one free alternative, successful I/O and a fair writer.
\* External changes after the final filesystem check are outside the bound.
\* Keep has a free reservation. Refresh has positive verified partial bytes.
\* Paused begins after Keep's first writer has recorded positive progress.
\* Restart (manager restore) may trust only a matching checkpoint. Inspect is
\* resume admission, Write is the guard before choose_parts and prepare_part.
\* A refusal also bars a destructive FILE_CHANGED retry (retry_as).
Resumes == {"single", "split"}
\* Same URL/name/length/validator throughout. A is the durable generation.
\* Ahead is A's last flush before a crash with only 900 bytes in the list.
\* Twin is B's complete receipt. Edited keeps A's receipt but changes offsets.
\* Gone is a part or a record that was deleted: nothing is left to go on from and nothing is written over.
\* No forged receipts or changes to private state. Bounds are one or two ranges.
Saved == IF action = "split" THEN <<400,600>> ELSE <<1000>>
Offsets == IF side \in {"twin","edited"}
           THEN IF action = "split" THEN <<300,700>> ELSE <<1100>>
           ELSE Saved
Stamp == IF side = "edited" THEN Saved ELSE Offsets
\* keep_stamp binds the download id, reset count and each range to the checkpoint.
\* A start over increments the count even though the download id survives.
Generation == CASE side = "twin" -> <<"B",1>>
                [] side = "retired" -> <<"A",0>>
                [] OTHER -> <<"A",1>>
Present == side \notin {"foreign","gone"}
Owned == Present /\ Generation = <<"A",1>> /\ Stamp = Offsets
Accept == CASE Design = "identity" -> Present
            [] Design = "sum" /\ action = "split" -> Present /\ Offsets[1]+Offsets[2] = 1000
            [] Design = "generation" -> Present /\ Generation = <<"A",1>>
            [] Design = "idOnly" -> Owned \/ side = "retired"
            [] Design = "list" -> Owned /\ side # "ahead"
            [] OTHER -> Owned
Init == /\ action \in {"keep", "refresh"} \cup Resumes
        /\ phase = IF action \in Resumes THEN "paused" ELSE "reserved"
        /\ side \in IF action = "keep" THEN {"free"} ELSE IF action \in Resumes THEN {"own","ahead"} ELSE {"free","own","foreign"}
        /\ outcome = "pending"
\* A file can appear before probe or after it, including during overlap checks.
Substitute == /\ phase # "done" /\ side \in {"own","free","ahead"}
              /\ side' \in IF action \in Resumes THEN {"foreign","twin","edited","retired","gone"} ELSE {"foreign"}
              /\ UNCHANGED <<action, phase, outcome>>
\* A new name, taken only while free, with the download at 0 (start_kept_copy, restart_if_kept_files_gone).
Numbers == action = "keep" \/ side = "gone"
Restart == /\ phase = "paused" /\ phase' = "restored"
           /\ outcome' = IF ~Owned /\ (Design = "adopt" \/ Accept) THEN "adopted" ELSE outcome
           /\ UNCHANGED <<side, action>>
Inspect == /\ phase \in {"reserved","paused","restored"}
           /\ IF ~Accept /\ Design # "blind"
              THEN /\ phase' = "done"
                   /\ outcome' = IF Numbers THEN "numbered" ELSE "refused"
              ELSE /\ phase' = "inspected" /\ UNCHANGED outcome
           /\ UNCHANGED <<side, action>>
Write == /\ phase = "inspected" /\ phase' = "done"
         /\ outcome' = CASE Accept -> "write"
                         [] Design = action \/ Design = "blind" -> "write"
                         [] Numbers -> "numbered"
                         [] OTHER -> "refused"
         /\ UNCHANGED <<side, action>>
Retry == /\ phase = "done" /\ action \in Resumes /\ outcome = "refused"
         /\ outcome' = IF Design = "delete" THEN "deleted" ELSE outcome
         /\ UNCHANGED <<action, phase, side>>
Next == Retry \/ Restart \/ Substitute \/ Inspect \/ Write \/ (phase = "done" /\ UNCHANGED vars)
Preserve == /\ outcome \notin {"adopted","deleted"}
            /\ (outcome = "write" => Owned)
Useful == phase = "done" => IF Owned THEN outcome = "write"
                           ELSE outcome = IF Numbers THEN "numbered" ELSE "refused"
Settles == <>(phase = "done")

\* A matching HTTP 200 interrupts a single-file resume at 1000 bytes.
\* One old writer already has a ticket. Publishing zero invalidates it.
\* Zero maps to the staged rename, SaveList to the generation save, Cut to
\* set_len(0) and preallocation. Crash can restore at any boundary. A list
\* older than the new stamp still has its intact prefix. Only during restore
\* can restore_keep_checkpoint advance it to the same row's next single zero.
\* A candidate describes the sidecar found at that boundary. "invalid"
\* covers ordinary metadata or layout failures. 1000 is the prior list offset.
VARIABLES step, checkpoint, listed, prefix, late, restored, candidate
whole == <<step, checkpoint, listed, prefix, late, restored, candidate>>
WholeInit == /\ step = "range" /\ checkpoint = 1000 /\ listed = 1000
             /\ prefix = 1000 /\ late = TRUE /\ restored = 0 /\ candidate = "none"
Zero == /\ step = "range"
        /\ \/ /\ step' = "zero" /\ checkpoint' = 0
              /\ late' = (late /\ Design = "lateZero")
           \/ /\ step' = IF Design = "ignoreFailure" THEN "ready" ELSE "blocked"
              /\ UNCHANGED <<checkpoint, late>>
           \/ /\ Design = "cutFirst" /\ step' = "ready"
              /\ UNCHANGED <<checkpoint, late>>
        /\ UNCHANGED <<listed, prefix, restored>>
SaveList == /\ step = "zero"
            /\ \/ /\ step' = "ready" /\ listed' = 0
               \/ /\ step' = IF Design = "ignoreList" THEN "ready" ELSE "blocked"
                  /\ UNCHANGED listed
            /\ UNCHANGED <<checkpoint, prefix, late, restored>>
Cut == /\ step = "ready" /\ step' = "cut" /\ prefix' = 0
       /\ UNCHANGED <<listed, checkpoint, late, restored>>
Delayed == /\ late /\ step # "restart" /\ late' = FALSE /\ checkpoint' = 1000
           /\ UNCHANGED <<step, listed, prefix, restored>>
Gap == listed = 1000 /\ checkpoint = 0
Candidates == {"zero","positive","split","foreign","skipped","invalid"}
\* A's saved generation is 1. Each rejected design omits one comparison.
Row(c) == IF c = "foreign" THEN "B" ELSE "A"
Gen(c) == IF c = "skipped" THEN 3 ELSE 2
Positions(c) == CASE c = "split" -> <<0,0>> [] c = "positive" -> <<100>> [] OTHER -> <<0>>
Promote(c) == /\ c \in Candidates /\ Design # "stranded"
              /\ (Row(c) = "A" \/ Design = "foreign")
              /\ (Gen(c) = 1 + 1 \/ Design = "skipped")
              /\ (c # "invalid" \/ Design = "invalid")
              /\ (Len(Positions(c)) = 1 \/ Design = "split")
              /\ (Positions(c)[1] = 0 \/ Design = "positive")
Crash == /\ step # "restart" /\ step' = "restart"
         /\ candidate' \in IF Gap THEN Candidates ELSE {"none"}
         /\ listed' = IF Promote(candidate') THEN 0 ELSE listed
         /\ restored' = IF Promote(candidate') THEN Positions(candidate')[1]
                        ELSE IF listed = 1000 THEN 1000 ELSE checkpoint
         /\ UNCHANGED <<checkpoint, prefix, late>>
WholeNext == ((Zero \/ SaveList \/ Cut \/ Delayed) /\ UNCHANGED candidate)
             \/ Crash \/ (step = "restart" /\ UNCHANGED whole)
Reconciled == /\ (candidate = "zero" => listed = 0 /\ restored = 0)
              /\ (candidate \in Candidates \ {"zero"} => listed = 1000 /\ restored = 1000)

\* A transfer starts while memory and the record name 1000 bytes the part may not hold. "gone": the part was deleted.
\* "split": the parts hold 1000 in all, 400 from the start on, and one connection goes on. "changed": the server has a
\* new version since the record was saved. "unrecorded": split bytes whose record was deleted.
\* Lower and Collapse map to choose_parts, Empty to start_from_zero (the record and rec.held in one lock), Fill to
\* set_len, Opened to the end of prepare_part. Note maps to write_record_sidecar: a pause, a rule or the shutdown can
\* run it at any step, and the blocking calls go on after it. It writes nothing until this transfer has opened its part
\* (Live::opening). again is a transfer that opened it before and goes round once more, for a new address.
\* Stopped is the next start, which trusts one position of its own version when the part is that long.
VARIABLES start, again, at, saved, mem, holds, long, went
fresh == <<start, again, at, saved, mem, holds, long, went>>
Rec(shape, pos) == [shape |-> shape, pos |-> pos]
FreshInit == /\ start \in {"gone","split","changed","unrecorded"} /\ at = "open"
             /\ again \in (IF start \in {"gone","split"} THEN BOOLEAN ELSE {FALSE})
             /\ saved = CASE start = "gone" -> Rec("single", 1000) [] start = "split" -> Rec("split", 1000)
                          [] start = "changed" -> Rec("old", 1000) [] OTHER -> Rec("none", 0)
             /\ mem = 1000 /\ holds = (IF start \in {"split","unrecorded"} THEN 400 ELSE 0)
             /\ long = (start # "gone") /\ went = 0
Lower == /\ at = "open" /\ start = "split" /\ at' = "lowered"
         /\ mem' = IF Design = "keepSum" THEN mem ELSE 400
         /\ UNCHANGED <<start, again, saved, holds, long, went>>
Collapse == /\ at = "lowered" /\ at' = "ready" /\ saved' = Rec("single", 400)
            /\ UNCHANGED <<start, again, mem, holds, long, went>>
Empty == /\ at = "open" /\ start # "split" /\ at' = "emptied" /\ saved' = Rec("single", 0)
         /\ mem' = IF Design = "keepHeld" THEN mem ELSE 0
         /\ UNCHANGED <<start, again, holds, long, went>>
Fill == /\ at = "emptied" /\ at' = "ready" /\ holds' = 0 /\ long' = TRUE
        /\ UNCHANGED <<start, again, saved, mem, went>>
Opened == /\ at = "ready" /\ at' = "running" /\ mem' = saved.pos
          /\ UNCHANGED <<start, again, saved, holds, long, went>>
Note == /\ at # "stopped"
        /\ saved' = IF saved.shape # "split" /\ (at = "running" \/ again \/ Design = "beforeOpened")
                    THEN Rec("single", mem) ELSE saved
        /\ UNCHANGED <<start, again, at, mem, holds, long, went>>
Stopped == /\ at # "stopped" /\ at' = "stopped"
           /\ went' = IF saved.shape = "single" /\ long THEN saved.pos ELSE 0
           /\ UNCHANGED <<start, again, saved, mem, holds, long>>
FreshNext == Lower \/ Collapse \/ Empty \/ Fill \/ Opened \/ Note \/ Stopped \/ (at = "stopped" /\ UNCHANGED fresh)
allVars == <<vars, whole, fresh>>
Spec == /\ Init /\ WholeInit /\ FreshInit /\ start = "gone" /\ ~again /\ [][Next /\ UNCHANGED <<whole, fresh>>]_allVars
        /\ WF_vars(Inspect) /\ WF_vars(Write)
Still == action = "single" /\ phase = "paused" /\ side = "own" /\ outcome = "pending"
WholeSpec == /\ WholeInit /\ Still /\ FreshInit /\ start = "gone" /\ ~again
             /\ [][WholeNext /\ UNCHANGED <<vars, fresh>>]_allVars /\ WF_whole(Crash)
FreshSpec == /\ FreshInit /\ Still /\ WholeInit /\ [][FreshNext /\ UNCHANGED <<vars, whole>>]_allVars
             /\ WF_fresh(Stopped)
\* Nothing is ever continued behind bytes the part doesn't hold.
OnlyHeld == went <= holds
FreshEnds == <>(at = "stopped")
SafeOffset == /\ restored <= prefix
              /\ (step = "blocked" => prefix = 1000)
              /\ (step = "cut" => checkpoint = 0 /\ listed = 0)
Recovered == <>(step = "restart")
====
