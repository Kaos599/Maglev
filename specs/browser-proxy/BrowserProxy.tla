---- MODULE BrowserProxy ----
VARIABLES wanted, applying, installed, visible
vars == <<wanted, applying, installed, visible>>
Routes == {"direct", "socks", "unsupported"}
Init == /\ wanted = "direct" /\ applying = "idle"
        /\ installed = "direct" /\ visible = FALSE
Change == /\ wanted' \in Routes /\ visible' = FALSE
          /\ UNCHANGED <<applying, installed>>
Begin == /\ applying = "idle" /\ wanted # "unsupported"
         /\ applying' = wanted /\ visible' = FALSE
         /\ UNCHANGED <<wanted, installed>>
Complete == /\ applying # "idle"
            /\ installed' = applying /\ visible' = (wanted = applying)
            /\ applying' = "idle" /\ UNCHANGED wanted
Fail == /\ applying # "idle" /\ applying' = "idle"
        /\ visible' = FALSE /\ UNCHANGED <<installed, wanted>>
Spec == Init /\ [][Change \/ Begin \/ Complete \/ Fail]_vars
Safe == visible => (applying = "idle" /\ installed = wanted /\ wanted # "unsupported")
====
