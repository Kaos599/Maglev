------------------------ MODULE RestoredTorrentAction ------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES live, receipt, selected, checked, resumed, restarted, late
vars == <<live, receipt, selected, checked, resumed, restarted, late>>

Init == /\ live = 1 /\ receipt \in {0, 1}
        /\ selected = FALSE /\ checked = 0 /\ resumed = 0 /\ restarted = FALSE /\ late = FALSE
Remove == /\ live = 1 /\ live' = 0
          /\ UNCHANGED <<receipt, selected, checked, resumed, restarted, late>>
Replace == /\ live = 0 /\ live' = 2
           /\ UNCHANGED <<receipt, selected, checked, resumed, restarted, late>>
PreviewMatch == /\ live = receipt /\ live # 0 /\ ~selected
                /\ selected' = TRUE /\ UNCHANGED <<live, receipt, checked, resumed, restarted, late>>
Restart == /\ ~restarted /\ restarted' = TRUE
           /\ UNCHANGED <<live, receipt, selected, checked, resumed, late>>
Admit(action) ==
    \/ /\ live # 0 /\ receipt = live /\ (~restarted \/ Broken = "restart")
    \/ /\ live # 0 /\ receipt # 0 /\ ~restarted /\ Broken = action
    \/ /\ live # 0 /\ selected /\ ~restarted /\ Broken = "precheck"
    \/ /\ live # 0 /\ receipt = 0 /\ ~restarted /\ Broken = "missing"
Recheck == /\ checked = 0 /\ Admit("recheck") /\ checked' = live /\ late' = restarted
           /\ UNCHANGED <<live, receipt, selected, resumed, restarted>>
Resume == /\ resumed = 0 /\ Admit("resume") /\ resumed' = live /\ late' = restarted
          /\ UNCHANGED <<live, receipt, selected, checked, restarted>>
Next == Remove \/ Replace \/ PreviewMatch \/ Restart \/ Recheck \/ Resume
Spec == Init /\ [][Next]_vars
OnlyReceipt == /\ checked \in {0, receipt} /\ resumed \in {0, receipt}
SameEngine == ~late
=============================================================================
