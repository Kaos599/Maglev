---- MODULE RenameFallback ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, temporary, final, display, setting
vars == <<phase, temporary, final, display, setting>>
Size == 3

Init == /\ phase = "temporary" /\ temporary = 0 /\ final = 0 /\ display = 0 /\ setting = "A"
WriteTemp == /\ phase = "temporary" /\ temporary < Size
             /\ temporary' = temporary + 1
             /\ display' = IF Design = "hide-temp" THEN 0 ELSE temporary'
             /\ UNCHANGED <<phase, final, setting>>
Rename == /\ phase = "temporary" /\ temporary = Size
          /\ phase' = "verify" /\ final' = Size /\ temporary' = 0 /\ UNCHANGED <<display, setting>>
Fallback == /\ phase = "temporary" /\ temporary = Size
            /\ phase' = "fallback" /\ display' = 0 /\ UNCHANGED <<temporary, final, setting>>
WriteFinal == /\ phase = "fallback" /\ final < Size
              /\ final' = final + 1 /\ display' = final' /\ UNCHANGED <<phase, temporary, setting>>
Verify == /\ phase = "fallback" /\ final = Size
          /\ phase' = "verify" /\ temporary' = 0 /\ UNCHANGED <<final, display, setting>>
Publish == /\ phase = "verify" /\ phase' = "published" /\ UNCHANGED <<temporary, final, display, setting>>
ChangeSetting == /\ setting = "A" /\ setting' = "B"
                 /\ UNCHANGED <<phase, temporary, final, display>>
Next == ChangeSetting \/ WriteTemp \/ Rename \/ Fallback \/ WriteFinal \/ Verify \/ Publish
Spec == Init /\ [][Next]_vars

Debt == IF phase = "published" THEN 0
        ELSE IF Design = "temp-credit" /\ phase = "temporary" THEN Size - display
        ELSE Size
Reserved == phase # "published" => Debt = Size
Visible == display = IF phase = "temporary" THEN temporary ELSE final
RowTarget == IF Design = "relabel" THEN setting ELSE "A"
Bound == phase # "published" => RowTarget = "A"
====
