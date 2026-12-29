---------------------------- MODULE UiLanguage ----------------------------
(* English is the only bundled catalog. The saved preference must survive a
   restart even when both choices currently display the same language. *)
VARIABLES choice, saved, shown, phone
vars == <<choice, saved, shown, phone>>

Choices == {"system", "en"}
Phones == {"en", "unsupported"}
Read(raw) == IF raw \in Choices THEN raw ELSE "system"
Resolve(pref, tag) == IF pref = "system" /\ tag = "en" THEN tag ELSE "en"

Init ==
  /\ saved \in Choices \cup {"invalid", "absent"}
  /\ phone \in Phones
  /\ choice = Read(saved)
  /\ shown = Resolve(choice, phone)

Select(pref) ==
  /\ choice' = pref
  /\ saved' = pref
  /\ shown' = Resolve(pref, phone)
  /\ UNCHANGED phone

Restart(tag) ==
  /\ phone' = tag
  /\ choice' = Read(saved)
  /\ shown' = Resolve(choice', tag)
  /\ UNCHANGED saved

Next ==
  \/ \E pref \in Choices : Select(pref)
  \/ \E tag \in Phones : Restart(tag)

Spec == Init /\ [][Next]_vars

ChoiceSurvives == saved \in Choices => choice = saved
InvalidUsesPhone == saved \notin Choices => choice = "system"
BundledOnly == shown = "en"
=============================================================================
