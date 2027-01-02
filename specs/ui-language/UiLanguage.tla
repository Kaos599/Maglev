---------------------------- MODULE UiLanguage ----------------------------
(* One language choice, kept in up to three places: the app's settings, the
   language Android 13 and later keeps for each app, and the last choice both
   were seen to agree on. A phone can be updated to Android 13, which then has no
   language for Maglev yet. Screens bind their text when they load, so a new
   language needs a reload. Downloads run on without screens, and their notices
   read Android's value, or the agreed one on older Android. A later version can
   withdraw a language that was picked. *)
EXTENDS Naturals

CONSTANTS
  Starts13, \* does the phone begin on Android 13 or later, which keeps a language for each app?
  Design,   \* "agreed" ships; "phone", "app", "keep" and "carry" are the rejected rules
  Max       \* how many outside events one run may have

VARIABLES offered, saved, os13, os, agreed, before, last, phone, shown, pc, checked, private, unseen, events
vars == <<offered, saved, os13, os, agreed, before, last, phone, shown, pc, checked, private, unseen, events>>

Reviewed == {"en"}
Langs == Reviewed \cup {"es"}            \* Spanish is Experimental: offered, and never picked by the phone
Choices == {"system"} \cup Langs
Phones == {"en", "es", "fr"}          \* Maglev has no French

(* A withdrawn language has no text in the app any more. *)
Usable(choice) == choice # "es" \/ offered
Kept(choice) == IF Design = "keep" \/ Usable(choice) THEN choice ELSE "system"

Resolve(choice, tag) ==
  IF Kept(choice) # "system" THEN choice ELSE IF tag \in Reviewed THEN tag ELSE "en"
Want == Resolve(saved, phone)
(* The agreed choice, which is "system" before the first one. *)
Agreed == IF agreed = "none" THEN "system" ELSE agreed
(* After the update to Android 13 the older choice speaks until the first agreement. *)
Notices ==
  Resolve(IF ~os13 THEN Agreed ELSE IF os = "system" /\ agreed = "none" /\ before # "none" THEN before ELSE os, phone)

(* Only a value of Android's that moved since the last agreement is newer. *)
PhoneIsNewer ==
  CASE Design \in {"agreed", "carry"} -> os13 /\ os # Agreed /\ Usable(os)
    [] Design = "keep"   -> os13 /\ os # Agreed
    [] Design = "phone"  -> os13
    [] OTHER             -> FALSE
Merged == IF PhoneIsNewer THEN os ELSE Kept(saved)

(* An older Maglev has a saved choice Android has never heard of. An unreadable choice already became "system". *)
Init ==
  /\ offered = TRUE
  /\ saved \in Choices /\ last = saved
  /\ os13 = Starts13
  /\ os = "system" /\ agreed = "none" /\ before = "none"
  /\ phone \in Phones
  /\ shown = "en" /\ pc = "dead" /\ checked = FALSE
  /\ private = FALSE /\ unseen = FALSE /\ events = 0

Event == events < Max /\ events' = events + 1

(* Merge writes the app's settings first. What is left goes through the same
   two writes as a tap: Android's value, then the agreed one. *)
Merge ==
  /\ saved' = Merged
  /\ pc' = IF Merged # agreed \/ (os13 /\ Merged # os) THEN "saved" ELSE "idle"
  /\ checked' = TRUE
  /\ UNCHANGED <<offered, os13, os, agreed, before, last, phone, private, unseen, events>>

Start == pc = "dead" /\ Merge /\ shown' = Resolve(Merged, phone)
Resume == pc = "idle" /\ ~checked /\ Merge /\ UNCHANGED shown

Select(choice) ==
  /\ Event /\ pc = "idle" /\ checked /\ choice # saved /\ Usable(choice)
  /\ saved' = choice /\ last' = choice /\ pc' = "saved" /\ unseen' = FALSE
  /\ UNCHANGED <<offered, os13, os, agreed, before, phone, shown, checked, private>>

TellAndroid ==
  /\ pc = "saved" /\ pc' = "told"
  /\ os' = IF os13 THEN saved ELSE os
  /\ UNCHANGED <<offered, saved, os13, agreed, before, last, phone, shown, checked, private, unseen, events>>

Agree ==
  /\ pc = "told" /\ pc' = "idle" /\ agreed' = saved
  /\ UNCHANGED <<offered, saved, os13, os, before, last, phone, shown, checked, private, unseen, events>>

(* A reload would close private tabs, so it waits for that session to end. *)
Reload ==
  /\ pc = "idle" /\ checked /\ ~private /\ shown # Want
  /\ shown' = Want
  /\ UNCHANGED <<offered, saved, os13, os, agreed, before, last, phone, pc, checked, private, unseen, events>>

(* Android's own screen is in front, so Maglev is not between two writes. Android
   keeps no history: a pick that puts its value back to the agreed one, while
   the app still has a choice to tell, looks the same as no pick at all. *)
PickInAndroid(choice) ==
  /\ Event /\ os13 /\ pc \in {"dead", "idle"} /\ choice # os /\ Usable(choice)
  /\ os' = choice /\ last' = choice /\ checked' = FALSE
  /\ unseen' = (choice = Agreed /\ saved # Agreed)
  /\ UNCHANGED <<offered, saved, os13, agreed, before, phone, shown, pc, private>>

ChangePhone(tag) ==
  /\ Event /\ tag # phone /\ phone' = tag /\ checked' = FALSE
  /\ UNCHANGED <<offered, saved, os13, os, agreed, before, last, shown, pc, private, unseen>>

Kill ==
  /\ Event /\ pc # "dead" /\ pc' = "dead"
  /\ checked' = FALSE /\ private' = FALSE
  /\ UNCHANGED <<offered, saved, os13, os, agreed, before, last, phone, shown, unseen>>

(* The phone is updated to Android 13. What was agreed without Android's own value
   is put aside: read as an agreement, it makes Android's empty value look new. *)
Upgrade ==
  /\ Event /\ pc = "dead" /\ ~os13 /\ os13' = TRUE
  /\ before' = agreed
  /\ agreed' = IF Design = "carry" THEN agreed ELSE "none"
  /\ UNCHANGED <<offered, saved, os, last, phone, shown, pc, checked, private, unseen>>

(* An update without Spanish. The pick it ends falls back to the app's own choice,
   and to following the phone when that was Spanish too. *)
Withdraw ==
  /\ Event /\ pc = "dead" /\ offered /\ offered' = FALSE
  /\ last' = IF last # "es" THEN last ELSE IF saved # "es" THEN saved ELSE "system"
  /\ UNCHANGED <<saved, os13, os, agreed, before, phone, shown, pc, checked, private, unseen>>

StartPrivate ==
  /\ Event /\ pc = "idle" /\ ~private /\ private' = TRUE
  /\ UNCHANGED <<offered, saved, os13, os, agreed, before, last, phone, shown, pc, checked, unseen>>
EndPrivate ==
  /\ private /\ private' = FALSE
  /\ UNCHANGED <<offered, saved, os13, os, agreed, before, last, phone, shown, pc, checked, unseen, events>>

Next ==
  \/ Start \/ Resume \/ TellAndroid \/ Agree \/ Reload
  \/ \E c \in Choices : Select(c) \/ PickInAndroid(c)
  \/ \E t \in Phones : ChangePhone(t)
  \/ Kill \/ Upgrade \/ Withdraw \/ StartPrivate \/ EndPrivate

Spec == Init /\ [][Next]_vars
  /\ WF_vars(Start) /\ WF_vars(Resume) /\ WF_vars(TellAndroid)
  /\ WF_vars(Agree) /\ WF_vars(Reload)

Settled == pc = "idle" /\ checked
SameChoice == Settled => saved = agreed /\ (os13 => saved = os)
(* After an unseen pick the two sides still agree, on the app's choice. *)
LastPickWins == Settled => unseen \/ saved = last
NoticesMatch == Settled => Notices = Want
BundledOnly == pc # "dead" => shown \in Langs /\ Usable(shown)
NoWithdrawnPick == Settled => Usable(saved) /\ (os13 => Usable(os))
NoAutomaticPreview == Settled /\ saved = "system" => Want \in Reviewed /\ Notices \in Reviewed
ScreensFollow == <>[](private \/ shown = Want)
=============================================================================
