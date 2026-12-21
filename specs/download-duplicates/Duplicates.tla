---------------- MODULE Duplicates ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES owner, prompt, race, result, consent, changed, proved
vars == <<owner,prompt,race,result,consent,changed,proved>>
Stopped == {"paused","error","needs_link"}
Replaceable == Stopped \cup {"file","finished"}
Init == /\ owner \in Replaceable \cup {"none","active","queued","leaving"}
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
Race == /\ prompt \notin {"probe","done","installed","unlinked","wait"} /\ ~race /\ race' = TRUE
        /\ UNCHANGED <<owner,prompt,result,consent,changed,proved>>
Start == /\ prompt = "start"
         /\ IF race /\ Design # "blind" THEN End("recheck") ELSE End("new")
Choose == /\ prompt = "ask"
          /\ (End("open") \/ End("keep") \/ (owner \in Stopped /\ Move("verify")))
Check == /\ prompt = "verify"
         /\ \E same \in BOOLEAN :
            IF race /\ Design # "oldOwner" THEN End("recheck")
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
Unlink == /\ prompt = "installed" /\ prompt' = "unlinked" /\ changed' = TRUE
          /\ UNCHANGED <<owner,race,consent,proved,result>>
Finish == /\ prompt = "unlinked" /\ End("replace")
Interrupt == /\ prompt \in {"confirm","installed","unlinked"}
             /\ End(IF prompt = "confirm" THEN "cancel" ELSE result)
Cancel == /\ prompt \in {"probe","wait","ask","start","mismatch","confirm"} /\ End("cancel")
Next == Unlink \/ Finish \/ Interrupt \/ Resolve \/ Probe \/ Race \/ Start \/ Choose \/ Check \/ Replace \/ Confirm \/ Cancel
        \/ (prompt = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Check) /\ WF_vars(Unlink) /\ WF_vars(Finish) /\ WF_vars(Resolve)
SafeStart == result = "new" => (owner = "none" /\ ~race)
Durable == changed => result \in {"installed","replace"}
Visible == owner = "leaving" => prompt \in {"probe","wait","done"}
Preserved == (changed \/ consent) => (consent /\ ~race /\ owner \in Replaceable)
Validated == result = "resume" => (proved /\ ~race /\ owner \in Stopped)
Settles == (prompt \in {"verify","wait","installed","unlinked"}) ~> (prompt \notin {"verify","wait","installed","unlinked"})
====
