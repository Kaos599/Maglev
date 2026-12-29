---- MODULE CompletedPrivateOptions ----
EXTENDS Naturals
CONSTANT Design
VARIABLES pending, revoked, expired, delivered,
    form,     \* Download options: "none", "account" (an answer read with your account), "public", or "expired" (the old
              \* form with a word that the account choice ran out)
    allowed,  \* you chose the account on this screen, so its later reads may use it
    chosen,   \* you chose to go on without the account
    started   \* the kind of answer a download began on: "none", "account" or "public"
vars == <<pending, revoked, expired, delivered, form, allowed, chosen, started>>
Init == /\ pending = TRUE /\ revoked = FALSE /\ expired = FALSE /\ delivered = 0
        /\ form = "none" /\ allowed = FALSE /\ chosen = FALSE /\ started = "none"
Screen == <<form, allowed, chosen, started>>
Revoke == /\ ~revoked /\ revoked' = TRUE /\ UNCHANGED <<pending, expired, delivered>> /\ UNCHANGED Screen
Expire == /\ ~expired /\ expired' = TRUE /\ UNCHANGED <<pending, revoked, delivered>> /\ UNCHANGED Screen
Take(private, same) ==
  /\ pending
  /\ pending' = FALSE
  /\ delivered' = IF private /\ same /\ ~revoked /\ ~expired THEN delivered + 1 ELSE delivered
  /\ form' = IF delivered' > delivered THEN "account" ELSE "none"
  /\ UNCHANGED <<revoked, expired, allowed, chosen, started>>
\* The answer on the form is ten minutes old: the screen's own timer reads again, or a tap on Download does (tapped).
\* The card's yes was for its one answer. Without a choice on this screen that read would leave the account out.
Refresh(tapped) ==
  /\ form \in {"account", "expired"}
  /\ LET now == IF allowed THEN "account" ELSE IF Design = "swaps" THEN "public" ELSE "expired" IN
     /\ form' = now
     /\ started' = IF tapped /\ now # "expired" THEN now ELSE started
  /\ UNCHANGED <<pending, revoked, expired, delivered, allowed, chosen>>
UseAgain == /\ form = "expired" /\ form' = "account" /\ allowed' = TRUE
            /\ UNCHANGED <<pending, revoked, expired, delivered, chosen, started>>
GoWithout == /\ form \in {"account", "expired"} /\ form' = "public" /\ allowed' = FALSE /\ chosen' = TRUE
             /\ UNCHANGED <<pending, revoked, expired, delivered, started>>
Stop == UNCHANGED vars
Next == \/ Revoke \/ Expire \/ (\E private, same \in BOOLEAN : Take(private, same)) \/ Stop
        \/ (\E tapped \in BOOLEAN : Refresh(tapped)) \/ UseAgain \/ GoWithout
Spec == Init /\ [][Next]_vars
Once == delivered \in 0..1
Scope == [][(delivered' > delivered) => (~revoked /\ ~expired /\ pending)]_vars
\* What was read with your account is never replaced by what the site shows everyone, nor saved in its place, unasked.
NoQuietSwap == (form = "public" \/ started = "public") => chosen
====
