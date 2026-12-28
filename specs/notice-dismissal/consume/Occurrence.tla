---- MODULE Occurrence ----
EXTENDS Naturals

CONSTANT Design
VARIABLES host, phase, live, mounted, left, ending, claimed, effects, pending, handed, failure
vars == <<host, phase, live, mounted, left, ending, claimed, effects, pending, handed, failure>>

(* Distinct identities with identical text. Detail may replace 1 with 2.
   Files starts with two kept notes whose actions are still within their lifetime. *)
First(items) == IF 1 \in items THEN 1 ELSE IF 2 \in items THEN 2 ELSE 0
Init ==
  /\ host \in {"detail", "files"} /\ phase = "open"
  /\ live = 1 /\ mounted = 1
  /\ left = IF host = "files" THEN {1, 2} ELSE {}
  /\ ending = {} /\ claimed = {} /\ effects = {}
  /\ pending = {} /\ handed = {} /\ failure = "none"

Offer ==
  /\ host = "detail" /\ phase = "open" /\ 2 \notin ending /\ live # 2
  /\ live' = 2
  /\ UNCHANGED <<host, phase, mounted, left, ending, claimed, effects, pending, handed, failure>>

(* An old timer may run after a replacement. Files removes the note from its
   pending list immediately, without claiming the action. *)
RequestEnd(i) ==
  /\ phase = "open" /\ i # 0 /\ i \in ({mounted, live} \cup left)
  /\ ending' = ending \cup {i}
  /\ left' = left \ {i}
  /\ live' = IF host = "files" THEN First(left') ELSE IF live = i THEN 0 ELSE live
  /\ UNCHANGED <<host, phase, mounted, effects, pending, handed, failure>>

(* Each delivery uses the callback from the mounted row. No render is
   required between two deliveries, a replacement, or an action and teardown. *)
Press ==
  /\ phase = "open" /\ mounted # 0
  /\ LET duplicate == mounted \in effects
         bypass == ((Design = "duplicateDetail" /\ host = "detail") \/
                    (Design = "duplicateFiles" /\ host = "files")) /\ duplicate
         runs == bypass \/ (mounted \notin claimed /\
                 (mounted = live \/ (Design = "staleDetail" /\ host = "detail")))
     IN /\ failure' = CASE runs /\ duplicate -> "twice"
                         [] runs /\ mounted # live -> "stale"
                         [] ~runs /\ mounted = live /\ mounted \notin claimed -> "lost"
                         [] OTHER -> failure
        /\ effects' = IF runs THEN effects \cup {mounted} ELSE effects
        /\ claimed' = IF runs THEN claimed \cup {mounted} ELSE claimed
        /\ ending' = IF runs THEN ending \cup {mounted} ELSE ending
        /\ left' = IF runs THEN left \ {mounted} ELSE left
        /\ live' = CASE host = "files" -> First(left')
                         [] runs /\ live = mounted -> 0
                         [] OTHER -> live
  /\ UNCHANGED <<host, phase, mounted, pending, handed>>

Dismiss ==
  /\ phase = "open" /\ mounted # 0 /\ mounted = live /\ mounted \notin claimed
  /\ claimed' = claimed \cup {mounted}
  /\ RequestEnd(mounted)

Commit ==
  /\ phase = "open"
  /\ mounted' = live
  /\ UNCHANGED <<host, phase, live, left, ending, claimed, effects, pending, handed, failure>>

Unmount ==
  /\ phase = "open"
  /\ phase' = "waiting" /\ pending' = left
  /\ mounted' = 0 /\ live' = 0 /\ left' = {}
  /\ UNCHANGED <<host, ending, claimed, effects, handed, failure>>

HandOver ==
  /\ phase = "waiting" /\ phase' = "closed"
  /\ handed' = CASE Design = "replay" /\ host = "files" -> pending \cup effects
                   [] Design = "drop" -> {}
                   [] OTHER -> pending \ claimed
  /\ UNCHANGED <<host, live, mounted, left, ending, claimed, effects, pending, failure>>

Next == Offer \/ Press \/ Dismiss \/ Commit \/ Unmount \/ HandOver \/ (\E i \in 1..2 : RequestEnd(i) /\ UNCHANGED claimed)
Spec == Init /\ [][Next]_vars /\ WF_vars(HandOver)
OnlyLive == failure # "stale"
AtMostOnce == failure # "twice"
LiveWorks == failure # "lost"
NoReplay == handed \cap claimed = {}
UntouchedReachesRoot == (phase = "waiting") ~> (phase = "closed" /\ pending \ claimed = handed)
====
