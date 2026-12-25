---------------------------- MODULE WaitingLink ----------------------------
EXTENDS Naturals
\* A file that waits for a fresh direct link while Wi-Fi only or VPN only holds
\* the downloads, or while the file server can't be reached. The service answers
\* anyway, so a link can be asked for that nothing can use.
CONSTANT Design
VARIABLES
  open,     \* the downloader may use the network and can reach the file server
  step,     \* "idle", or "asked": the service gave a link and the file has not taken it
  child,    \* "waiting" for a link, or "running"
  cooling,  \* the minute after a link that could not be used
  links,    \* ghost: links asked for since that minute was last over
  heldAsk   \* ghost: a link was asked for while the rule held the file
vars == <<open, step, child, cooling, links, heldAsk>>

Init == /\ open \in BOOLEAN /\ step = "idle" /\ child = "waiting"
        /\ cooling = FALSE /\ links = 0 /\ heldAsk = FALSE

Changes == open' = ~open /\ UNCHANGED <<step, child, cooling, links, heldAsk>>

Ask ==
  /\ step = "idle" /\ child = "waiting" /\ ~cooling
  /\ open \/ Design = "asksFirst"
  /\ step' = "asked" /\ links' = links + 1 /\ heldAsk' = (heldAsk \/ ~open)
  /\ UNCHANGED <<open, child, cooling>>

\* The rule can come back between the two calls.
Give ==
  /\ step = "asked" /\ step' = "idle"
  /\ child' = IF open THEN "running" ELSE child
  /\ cooling' = (~open /\ Design # "noPause")
  /\ UNCHANGED <<open, links, heldAsk>>

MinutePasses == cooling /\ cooling' = FALSE /\ links' = 0 /\ UNCHANGED <<open, step, child, heldAsk>>

Next == Changes \/ Ask \/ Give \/ MinutePasses
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask) /\ WF_vars(Give) /\ WF_vars(MinutePasses)
HeldAsksNothing == ~heldAsk
OneLinkAMinute == links <= 1
Resumes == (<>[]open) => <>(child = "running")
=============================================================================
