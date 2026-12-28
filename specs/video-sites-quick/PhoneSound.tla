----------------------------- MODULE PhoneSound -----------------------------
\* One automatic sound choice in VideoSiteInfo.build. A phone group is usable if it
\* can produce a row and keeps the picture when the original can join one.
CONSTANT AllowUnusable
VARIABLES phonePresent, phoneUsable, originalUsable, selected
vars == <<phonePresent, phoneUsable, originalUsable, selected>>

Init == /\ phonePresent \in BOOLEAN
        /\ phoneUsable \in BOOLEAN
        /\ (phoneUsable => phonePresent)
        /\ originalUsable \in BOOLEAN
        /\ selected = "pending"

Choose == /\ selected = "pending"
          /\ selected' = IF phonePresent /\ (phoneUsable \/ AllowUnusable)
                          THEN "phone" ELSE "original"
          /\ UNCHANGED <<phonePresent, phoneUsable, originalUsable>>

Spec == Init /\ [][Choose]_vars
KeepUsable == (selected # "pending" /\ originalUsable /\ ~phoneUsable) => selected = "original"
PreferUsablePhone == (selected # "pending" /\ phoneUsable) => selected = "phone"
=============================================================================
