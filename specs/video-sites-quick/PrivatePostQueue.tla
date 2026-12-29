---- MODULE PrivatePostQueue ----
CONSTANT Broken
VARIABLES explicit, valid, state, grant, used, cached, hidden,
    tab,      \* private browsing is open
    reading,  \* a photo of the post is being read
    ticket,   \* that read's answer may be kept for the list's other photos
    kept,     \* the list holds the post's answer, in memory
    known,    \* the post was read and nothing has made the answer unusable since
    again     \* the post was read a second time although its answer was still good
vars == <<explicit,valid,state,grant,used,cached,hidden,tab,reading,ticket,kept,known,again>>
Init == /\ explicit \in BOOLEAN /\ valid = TRUE /\ state \in {"job","card","picker"}
        /\ grant = FALSE /\ used = FALSE /\ cached = FALSE /\ hidden = TRUE
        /\ tab \in BOOLEAN /\ reading = FALSE /\ ticket = FALSE /\ kept = FALSE
        /\ known = FALSE /\ again = FALSE
\* What the list holds goes, and an answer still on its way is not kept any more.
Drop(slip) == /\ kept' = (Broken = slip /\ kept)
              /\ ticket' = (Broken = "late" /\ ticket)
              /\ known' = FALSE
Revoke == /\ valid /\ valid' = FALSE /\ grant' = FALSE
          /\ Drop("keep-revoked")
          /\ UNCHANGED <<explicit,state,used,cached,hidden,tab,reading,again>>
CloseTab == /\ tab /\ tab' = FALSE
            /\ Drop("keep-closed")
            /\ UNCHANGED <<explicit,valid,state,grant,used,cached,hidden,reading,again>>
OpenTab == /\ ~tab /\ tab' = TRUE
           /\ UNCHANGED <<explicit,valid,state,grant,used,cached,hidden,reading,ticket,kept,known,again>>
End == /\ state = "queue" /\ state' = "ended" /\ grant' = FALSE
       /\ Drop("keep-ended")
       /\ UNCHANGED <<explicit,valid,used,cached,hidden,tab,reading,again>>
Convert == /\ state \in {"job","card","picker"} /\ state' = "queue"
           /\ hidden' = ~(state = "card" /\ Broken = "public")
           /\ grant' = (explicit /\ (valid \/ Broken = "regrant" \/ (state = "picker" /\ Broken = "picker")) /\ Broken # "drop")
           /\ UNCHANGED <<explicit,valid,used,cached,tab,reading,ticket,kept,known,again>>
\* The next photo. A kept answer serves it without a read.
Read == /\ state = "queue" /\ ~reading /\ ~kept
        /\ reading' = TRUE /\ used' = grant /\ ticket' = tab
        /\ again' = (again \/ known)
        /\ UNCHANGED <<explicit,valid,state,grant,cached,hidden,tab,kept,known>>
Answer == /\ reading /\ reading' = FALSE
          /\ kept' = (ticket /\ Broken # "reread") /\ known' = ticket /\ ticket' = FALSE
          /\ cached' = (cached \/ (explicit /\ Broken = "cache"))
          /\ UNCHANGED <<explicit,valid,state,grant,used,hidden,tab,again>>
Spec == Init /\ [][Revoke \/ CloseTab \/ OpenTab \/ End \/ Convert \/ Read \/ Answer]_vars
Scoped == /\ hidden /\ ~cached /\ (grant => (valid /\ explicit))
          /\ ((state = "queue" /\ explicit /\ valid) => grant)
\* The kept answer never outlives the private tab, the list or the account choice it was read with.
KeptScoped == kept => tab /\ state = "queue" /\ (used => valid)
ReadOnce == ~again
====
