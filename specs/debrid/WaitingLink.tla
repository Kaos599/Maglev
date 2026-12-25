---------------------------- MODULE WaitingLink ----------------------------
EXTENDS Naturals
\* A file that waits for a fresh direct link while Wi-Fi only or VPN only holds
\* the downloads, or while the file server can't be reached. The service answers
\* anyway, so a link can be asked for that nothing can use.
CONSTANT Design
VARIABLES
  allowed,  \* Wi-Fi only and VPN only let the downloads run. Maglev can read this.
  reached,  \* the file server answers. Only a try with a link shows this.
  step,     \* "idle", or "asked": the service gave a link and the file has not taken it
  child,    \* "waiting" for a link, or "running"
  cooling,  \* the minute after a link that could not be used
  links,    \* ghost: links asked for since that minute was last over
  heldAsk   \* ghost: a link was asked for while the rule held the file
net == <<allowed, reached>>
vars == <<allowed, reached, step, child, cooling, links, heldAsk>>

Init == /\ allowed \in BOOLEAN /\ reached \in BOOLEAN /\ step = "idle" /\ child = "waiting"
        /\ cooling = FALSE /\ links = 0 /\ heldAsk = FALSE

Changes == /\ \/ allowed' = ~allowed /\ UNCHANGED reached
              \/ reached' = ~reached /\ UNCHANGED allowed
           /\ UNCHANGED <<step, child, cooling, links, heldAsk>>

Ask ==
  /\ step = "idle" /\ child = "waiting" /\ ~cooling
  /\ allowed \/ Design = "asksFirst"
  /\ step' = "asked" /\ links' = links + 1 /\ heldAsk' = (heldAsk \/ ~allowed)
  /\ UNCHANGED <<net, child, cooling>>

\* The rule can come back between the two calls.
Give ==
  /\ step = "asked" /\ step' = "idle"
  /\ child' = IF allowed /\ reached THEN "running" ELSE child
  /\ cooling' = (~(allowed /\ reached) /\ Design # "noPause")
  /\ UNCHANGED <<net, links, heldAsk>>

MinutePasses == cooling /\ cooling' = FALSE /\ links' = 0 /\ UNCHANGED <<net, step, child, heldAsk>>

Next == Changes \/ Ask \/ Give \/ MinutePasses
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask) /\ WF_vars(Give) /\ WF_vars(MinutePasses)
HeldAsksNothing == ~heldAsk
OneLinkAMinute == links <= 1
Resumes == (<>[](allowed /\ reached)) => <>(child = "running")
=============================================================================
