-------------------------- MODULE PrivatePageRead --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES browserPrivate, lookup, captured, phase, account, handoff, left,
    press,  \* what the screen holds: the next read may use the account
    asked,  \* you pressed Try again with my account for this link, and not Try again since
    page    \* the kind of tab the link's page was opened in: "none", "private" or "regular"
vars == <<browserPrivate, lookup, captured, phase, account, handoff, left, press, asked, page>>
Choice == <<press, asked, page>>

Init == /\ browserPrivate \in BOOLEAN
        /\ lookup \in {"ok", "unavailable"}
        /\ captured = "unset" /\ phase = "input"
        /\ account = "none" /\ handoff = "none" /\ left = FALSE
        /\ press = FALSE /\ asked = FALSE /\ page = "none"

Start == /\ phase = "input" /\ phase' = "looking"
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff, left>>
         /\ UNCHANGED Choice

Capture == /\ phase = "looking" \/ (phase = "gone" /\ Design = "late")
           /\ captured' = IF browserPrivate \/ (lookup = "unavailable" /\ Design # "unknown-regular")
                          THEN "private" ELSE "regular"
           /\ phase' = "checking"
           /\ UNCHANGED <<browserPrivate, lookup, account, handoff, left>>
           /\ UNCHANGED Choice

Leave == /\ phase = "looking" /\ phase' = "gone" /\ left' = TRUE
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff>>
         /\ UNCHANGED Choice

BrowserChanges == /\ phase \notin {"input", "looking"}
                  /\ browserPrivate' = ~browserPrivate
                  /\ UNCHANGED <<lookup, captured, phase, account, handoff, left>>
                  /\ UNCHANGED Choice

Read == /\ phase \in {"checking", "retry"}
        /\ account' = IF press THEN "on"
                      ELSE IF captured = "private" /\ Design # "forgets" THEN "off" ELSE "auto"
        /\ phase' = "read"
        /\ UNCHANGED <<browserPrivate, lookup, captured, handoff, left>>
        /\ UNCHANGED Choice

Retry == /\ phase = "read" /\ phase' = "retry" /\ press' = FALSE /\ asked' = FALSE
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff, left, page>>

\* Try again with my account, on the error of this link.
UseAccount == /\ phase = "read" /\ phase' = "retry" /\ press' = TRUE /\ asked' = TRUE
              /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff, left, page>>

\* Another link on the same screen: nothing said for the last one counts.
NextLink == /\ phase = "read" /\ phase' = "looking"
            /\ captured' = "unset" /\ account' = "none" /\ page' = "none"
            /\ asked' = FALSE /\ press' = (Design = "sticky" /\ press)
            /\ UNCHANGED <<browserPrivate, lookup, handoff, left>>

\* The browser's tabs are private exactly while private browsing is on, so a private link's page opens only then.
OpenPage == /\ phase = "read"
            /\ captured = "regular" \/ browserPrivate \/ Design = "opens-regular"
            /\ page' = IF browserPrivate THEN "private" ELSE "regular"
            /\ UNCHANGED <<browserPrivate, lookup, captured, phase, account, handoff, left, press, asked>>

HandOff == /\ phase = "read" /\ phase' = "done"
           /\ handoff' = IF Design = "drops-handoff" THEN "regular" ELSE captured
           /\ UNCHANGED <<browserPrivate, lookup, captured, account, left>>
           /\ UNCHANGED Choice

Next == \/ Start \/ Capture \/ Leave \/ BrowserChanges \/ Read \/ Retry \/ HandOff
        \/ UseAccount \/ NextLink \/ OpenPage
Spec == Init /\ [][Next]_vars
PrivateRead == captured = "private" => account \in {"none", "off"} \/ (account = "on" /\ (asked \/ phase = "retry"))
PrivateHandoff == captured = "private" => handoff \in {"none", "private"}
PrivatePage == captured = "private" => page # "regular"
UnknownSafe == lookup = "unavailable" => captured # "regular"
NoReadAfterLeave == left => phase = "gone"
=============================================================================
