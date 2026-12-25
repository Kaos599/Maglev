--------------------------- MODULE Settlement ---------------------------
EXTENDS Naturals
CONSTANT Design

\* One original transfer. After removal its ID may belong to a new Waiting
\* generation. Journal and receipt below always name the original key.
VARIABLES kind, copied, online, removed, cleaned, journal, rust, count, failed, restarted
vars == <<kind, copied, online, removed, cleaned, journal, rust, count, failed, restarted>>

Init ==
    /\ kind \in {"legacy", "tracked", "absent"}
    /\ rust = CASE kind = "legacy" -> "seen"
                  [] kind = "tracked" -> "waiting"
                  [] OTHER -> "unknown"
    /\ copied = FALSE /\ online = FALSE /\ removed = FALSE /\ cleaned = FALSE
    /\ journal = FALSE /\ count = 0 /\ failed = FALSE /\ restarted = FALSE

\* Ready requires a successful flush. Failure after Book.deliver changed
\* memory leaves the disk at Waiting until Flush or Restart.
Ready == online /\ (rust # "dirty" \/ Design = "early")
Settled == Ready /\ rust \in {"seen","pending","acked","dirty"}
           /\ (~removed \/ Design = "detached")
Staged == Ready /\ ~removed /\ rust = "waiting"
Durable == rust \in {"seen","pending","acked"}

Copy ==
    /\ ~copied /\ ~removed /\ (Design # "block" \/ Ready)
    /\ copied' = TRUE
    /\ UNCHANGED <<kind, online, removed, cleaned, journal, rust, count, failed, restarted>>
Connect ==
    /\ ~online /\ online' = TRUE
    /\ UNCHANGED <<kind, copied, removed, cleaned, journal, rust, count, failed, restarted>>

\* Android can keep the verified key even if the JNI write fails.
Publish(local, native) ==
    /\ copied /\ Staged /\ ~cleaned
    /\ journal' = (journal \/ local)
    /\ rust' = IF native THEN "pending" ELSE "dirty"
    /\ failed' = (failed \/ (~local /\ ~native))
    /\ UNCHANGED <<kind, copied, online, removed, cleaned, count, restarted>>
Attempt == \E a,b \in BOOLEAN : Publish(a,b)
Flush ==
    /\ rust = "dirty" /\ rust' = "pending"
    /\ UNCHANGED <<kind, copied, online, removed, cleaned, journal, count, failed, restarted>>

\* Automatic cleanup needs evidence for this copy. Receipt polling and
\* acknowledgement can finish before this action gets a turn.
Cleanup ==
    /\ copied /\ ~removed /\ ~cleaned
    /\ journal \/ (Settled /\ ~(Design = "legacy" /\ kind = "legacy")
                            /\ ~(Design = "lost" /\ failed /\ rust = "acked"))
               \/ (Design = "missing" /\ Ready /\ ~Staged)
    /\ cleaned' = TRUE
    /\ UNCHANGED <<kind, copied, online, removed, journal, rust, count, failed, restarted>>

\* User removal is independent of the optional service. A successful
\* removal retains any bound proof with the durable removal record.
Remove ==
    /\ ~removed /\ removed' = TRUE
    /\ journal' = (journal \/ (copied /\ kind = "tracked" /\ ~Durable /\ ~(Design = "erase" /\ failed)))
    /\ UNCHANGED <<kind, copied, online, cleaned, rust, count, failed, restarted>>
Replay ==
    /\ online /\ journal /\ rust = "waiting"
    /\ rust' = "pending"
    /\ UNCHANGED <<kind, copied, online, removed, cleaned, journal, count, failed, restarted>>
Commit ==
    /\ online /\ rust = "pending" /\ count < 2
    /\ count' = IF Design = "twice" THEN count + 1 ELSE 1
    /\ UNCHANGED <<kind, copied, online, removed, cleaned, journal, rust, failed, restarted>>
Ack ==
    /\ online /\ rust = "pending" /\ count = 1
    /\ rust' = "acked" /\ journal' = FALSE
    /\ UNCHANGED <<kind, copied, online, removed, cleaned, count, failed, restarted>>
Restart ==
    /\ ~restarted /\ restarted' = TRUE /\ online' = FALSE
    /\ rust' = IF rust = "dirty" THEN "waiting" ELSE rust
    /\ UNCHANGED <<kind, copied, removed, cleaned, journal, count, failed>>

Next == Copy \/ Connect \/ Attempt \/ Flush \/ Cleanup \/ Remove \/ Replay
        \/ Commit \/ Ack \/ Restart \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Copy) /\ WF_vars(Connect)
        /\ WF_vars(Attempt) /\ WF_vars(Flush) /\ WF_vars(Cleanup)
        /\ WF_vars(Replay) /\ WF_vars(Commit) /\ WF_vars(Ack)

Essential == (~removed => ENABLED Remove) /\ (~removed /\ ~copied => ENABLED Copy)
CurrentOnly == Settled => ~removed /\ Durable
CleanupProof == cleaned => copied /\ (journal \/ Durable)
Retained == removed /\ copied /\ kind = "tracked" => journal \/ Durable
Once == /\ count <= 1
        /\ (count > 0 => kind = "tracked" /\ copied /\ rust \in {"pending","acked"})
        /\ (rust = "acked" => count = 1)
Released == (copied /\ kind # "absent") ~> (cleaned \/ removed)
Credited == (copied /\ kind = "tracked") ~> (rust = "acked" /\ count = 1)
=============================================================================
