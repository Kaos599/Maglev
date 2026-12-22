---------------- MODULE Duplicates ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES slot, owner, prompt, race, result, consent, changed, proved
vars == <<owner,prompt,race,result,consent,changed,proved>>
Empty == {"paused","error","needs_link"}
Occupied == {"partial","substituted","sidecar"}
UnsafeWork == {"substituted","sidecar"}
Stopped == Empty \cup Occupied
Complete == {"file","finished","otherFinal"}
Replaceable == CASE Design = "deleteFirst" -> Empty \cup Complete
                    [] Design = "trustPartial" -> Empty \cup {"substituted"}
                    [] OTHER -> Empty
Init == /\ owner \in Stopped \cup Complete \cup {"none","active","queued","leaving"}
        /\ prompt = "probe" /\ race = FALSE /\ result = "none"
        /\ consent = FALSE /\ changed = FALSE /\ proved = FALSE
Move(p) == /\ prompt' = p /\ UNCHANGED <<owner,race,result,consent,changed,proved>>
End(r) == /\ prompt' = "done" /\ result' = r
          /\ UNCHANGED <<owner,race,consent,changed,proved>>
Probe == /\ prompt = "probe" /\ Move(CASE owner = "none" -> "start"
                           [] owner = "leaving" /\ Design # "hidden" -> "wait"
                           [] OTHER -> "ask")
Resolve == /\ prompt = "wait"
           /\ owner' \in {"none","paused","finished","file","active"}
           /\ prompt' = "probe"
           /\ UNCHANGED <<race,result,consent,changed,proved>>
Race == /\ prompt \notin {"probe","done","installed","committed","wait"} /\ ~race /\ race' = TRUE
        /\ UNCHANGED <<owner,prompt,result,consent,changed,proved>>
Start == /\ prompt = "start"
         /\ IF race /\ Design # "blind" THEN End("recheck") ELSE End("new")
\* First numbered candidate and a free successor, inspected under the claim lock.
Keep == End(IF slot = "free" \/ (slot = "sidecar" /\ Design = "ignoreSidecar")
            THEN "first" ELSE "second")
Choose == /\ prompt = "ask"
          /\ (End("open") \/ Keep \/ (owner \in Stopped /\ Move("verify")))
Check == /\ prompt = "verify"
         /\ \E same \in BOOLEAN :
            IF (race /\ Design # "oldOwner") \/ (owner \in UnsafeWork /\ Design # "trustEmpty") THEN End("recheck")
            ELSE IF same \/ Design = "trustName"
                 THEN /\ prompt' = "done" /\ result' = "resume" /\ proved' = same
                      /\ UNCHANGED <<owner,race,consent,changed>>
                 ELSE Move("mismatch")
Replace == /\ prompt \in {"ask","mismatch"} /\ owner \in Replaceable
           /\ Move("confirm")
Confirm == /\ prompt = "confirm"
           /\ IF race /\ Design # "stale" THEN End("recheck")
              ELSE /\ consent' = TRUE /\ changed' = (Design = "early")
                   /\ result' = IF Design = "early" THEN "lost" ELSE "installed"
                   /\ prompt' = "installed" /\ UNCHANGED <<owner,race,proved>>
Commit == /\ prompt = "installed" /\ prompt' = "committed" /\ changed' = TRUE
          /\ UNCHANGED <<owner,race,consent,proved,result>>
Finish == /\ prompt = "committed" /\ (End("replace") \/ End("failed"))
Interrupt == /\ prompt \in {"confirm","installed","committed"}
             /\ End(IF prompt = "confirm" THEN "cancel" ELSE result)
Cancel == /\ prompt \in {"probe","wait","ask","start","mismatch","confirm"} /\ End("cancel")
Next == Commit \/ Finish \/ Interrupt \/ Resolve \/ Probe \/ Race \/ Start \/ Choose \/ Check \/ Replace \/ Confirm \/ Cancel
        \/ (prompt = "done" /\ UNCHANGED vars)
allVars == <<slot,vars>>
Spec == Init /\ slot \in {"free","final","part","sidecar"} /\ [][Next /\ UNCHANGED slot]_allVars /\ WF_vars(Check) /\ WF_vars(Commit) /\ WF_vars(Finish) /\ WF_vars(Resolve)
SafeStart == result = "new" => (owner = "none" /\ ~race)
Durable == changed => result \in {"installed","replace","failed"}
OriginalSafe == owner \in (Complete \cup Occupied) => ~changed
Visible == owner = "leaving" => prompt \in {"probe","wait","done"}
Preserved == (changed \/ consent) => (consent /\ ~race /\ owner \in Replaceable)
FreeSlot == result = "first" => slot = "free"
WorkSafe == result = "resume" => owner \notin UnsafeWork
Validated == result = "resume" => (proved /\ ~race /\ owner \in Stopped)
Settles == (prompt \in {"verify","wait","installed","committed"}) ~> (prompt \notin {"verify","wait","installed","committed"})
====
