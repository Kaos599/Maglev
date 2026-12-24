---- MODULE News ----
EXTENDS Naturals
CONSTANT Design
VARIABLES count, version, age, sent, visible, strikes, enabled, refused, fault
vars == <<count, version, age, sent, visible, strikes, enabled, refused, fault>>
None == "none"
Messages == {"community","feature","support","notes1","notes2"}
Counts == {0,4,5,6,19,20,21,49,50,51}
NextCount(n) == CASE n = 0 -> 4 [] n = 6 -> 19 [] n = 21 -> 49 [] OTHER -> n+1
Milestone(n) == CASE n = 5 -> "community" [] n = 20 -> "feature"
                  [] n = 50 -> "support" [] OTHER -> None
Notes(v) == IF v = 1 THEN "notes1" ELSE "notes2"
\* Monotone counters identify every opportunity consumed, including those skipped.
Passed == {Milestone(n) : n \in {k \in {5,20,50} : k <= count}}
          \cup {Notes(v) : v \in 1..version}
SlotAfterUpgrade == IF visible = Notes(version) /\ version > 0 /\ Design # "stale"
                    THEN None ELSE visible
Init == /\ count = 0 /\ version = 0 /\ age = 336 /\ sent = {}
        /\ visible = None /\ strikes = 0 /\ enabled = FALSE /\ refused = FALSE /\ fault = None

\* One serialized decision. Ready is the final sample of the phone and action history.
\* A missed opportunity expires even when another reminder occupies the slot.
Decide(m, n, ready, slot, expected) ==
    LET post == /\ m # None /\ ready /\ enabled
                /\ (n >= 5 \/ Design = "early")
                /\ (age >= 336 \/ Design = "short")
                /\ (slot = None \/ Design = "replace")
                /\ (m \notin sent \/ Design = "repeat")
    IN /\ visible' = IF post THEN m ELSE slot
       /\ sent' = IF post THEN sent \cup {m} ELSE sent
       /\ age' = IF post THEN 0 ELSE age
       /\ fault' = CASE post /\ m # expected -> "priority"
                     [] post /\ m \in (Passed \ sent) -> "catchUp"
                     [] ~post -> None [] n < 5 -> "early" [] age < 336 -> "short"
                     [] slot # None -> "replace" [] m \in sent -> "repeat"
                     [] strikes = 2 -> "stopped" [] OTHER -> None
       /\ UNCHANGED <<strikes, enabled, refused>>
Finish == /\ count < 51 /\ count' = NextCount(count) /\ UNCHANGED version
          /\ \E ready \in BOOLEAN : Decide(Milestone(count'), count', ready, visible, Milestone(count'))
Upgrade == /\ version < 2 /\ version' = version+1 /\ UNCHANGED count
           \* Invalidate the old token before considering the new version, even when blocked.
           /\ \E ready \in BOOLEAN :
                 Decide(Notes(version'), count, ready, SlotAfterUpgrade, Notes(version'))
\* Both events in one transaction. The new count is available to both candidates.
Together(hit, note) ==
    /\ count < 51 /\ version < 2
    /\ count' = NextCount(count) /\ version' = version+1
    /\ LET m == Milestone(count')
           u == Notes(version')
           pick == IF note /\ Design = "notesFirst" THEN u ELSE IF hit THEN m ELSE u
       IN /\ m # None
          /\ Decide(pick, count', hit \/ note, SlotAfterUpgrade, IF hit THEN m ELSE u)
Replay == /\ UNCHANGED <<count,version>>
          /\ \E m \in Passed : Decide(m,count,m \in sent \/ Design = "catchUp",visible,m)
Wait == /\ age < 336 /\ age' = IF age = 0 THEN 335 ELSE 336
        /\ UNCHANGED <<count,version,sent,visible,strikes,enabled,refused,fault>>
Answer(a) ==
    /\ visible # None /\ visible' = None
    /\ strikes' = CASE a = "later" -> strikes+1
                  [] a = "open" /\ Design # "openKeeps" -> 0
                  [] a = "clear" /\ Design = "swipeResets" -> 0
                  [] OTHER -> strikes
    /\ enabled' = (strikes' < 2)
    \* Independent history bit records whether the last explicit answer was a refusal.
    /\ refused' = IF a = "clear" THEN refused ELSE a = "later"
    /\ fault' = IF a = "later" /\ (enabled' # (~refused) \/ strikes' # (IF refused THEN 2 ELSE 1))
                THEN "refusal" ELSE None
    /\ UNCHANGED <<count,version,age,sent>>
Switch == /\ (strikes < 2 \/ Design = "forget")
          /\ enabled' = ~enabled /\ visible' = None
          /\ UNCHANGED <<count,version,age,sent,strikes,refused,fault>>
\* A restart can lose the visible card. Receipts and the cooldown survive.
Restart == /\ visible # None /\ visible' = None
           /\ age' = IF Design = "reset" THEN 336 ELSE age
           /\ UNCHANGED <<count,version,sent,strikes,enabled,refused,fault>>
Next == Restart \/ Finish \/ Upgrade \/ Replay \/ Wait \/ Switch
        \/ (\E hit, note \in BOOLEAN : Together(hit,note))
        \/ (\E a \in {"later","open","clear"} : Answer(a))
        \/ (strikes = 2 /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
TypeOK == /\ count \in Counts /\ version \in 0..2 /\ age \in {0,335,336}
          /\ sent \subseteq Messages /\ visible \in sent \cup {None}
          /\ strikes \in 0..2 /\ enabled \in BOOLEAN /\ refused \in BOOLEAN
NoClockReset == [][(visible # None /\ visible' = None) => age' = age]_vars
RightMoment == [][(sent' # sent) =>
    \/ (count' # count /\ <<count',visible'>> \in {<<5,"community">>,<<20,"feature">>,<<50,"support">>})
    \/ (version' # version /\ visible' = Notes(version'))]_vars
MilestoneFirst == fault # "priority"
NoCatchUp == fault # "catchUp"
RefusalPolicy == fault # "refusal"
CurrentNotes == visible \in {"notes1","notes2"} => (version > 0 /\ visible = Notes(version))
FifthFirst == fault # "early"
Fortnight == fault # "short"
OneSlot == fault # "replace"
Once == fault # "repeat"
Stopped == /\ (strikes = 2 => ~enabled) /\ (~enabled => visible = None) /\ fault # "stopped"
\* A qualifying event has an immediate posting path, even with no future timer.
CanNotify == (enabled /\ age = 336) =>
    /\ (count \in {4,19,49} /\ version < 2 /\ SlotAfterUpgrade = None =>
        /\ ENABLED (Together(TRUE,TRUE) /\ visible' = Milestone(NextCount(count)))
        /\ ENABLED (Together(FALSE,TRUE) /\ visible' = Notes(version+1)))
    /\ (count = 4 /\ visible = None => ENABLED (Finish /\ visible' = "community"))
    /\ (count = 19 /\ visible = None => ENABLED (Finish /\ visible' = "feature"))
    /\ (count = 49 /\ visible = None => ENABLED (Finish /\ visible' = "support"))
    /\ (count >= 5 /\ version < 2 /\ visible \in {None,"notes1"} => ENABLED (Upgrade /\ visible' = Notes(version+1)))
====
