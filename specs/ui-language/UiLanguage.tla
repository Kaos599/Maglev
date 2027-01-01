---------------------------- MODULE UiLanguage ----------------------------
(* One language choice, kept in up to three places: the app's settings, the
   language Android 13 and later keeps for each app, and the last choice both
   were seen to agree on. Screens bind their text when they load, so a new
   language needs a reload. Downloads run on without screens, and their notices
   read Android's value, or the agreed one on older Android. A later version can
   withdraw a language that was picked. *)
EXTENDS Naturals

CONSTANTS
  Os13,     \* does this Android keep a language for each app?
  Design,   \* "agreed" ships; "phone", "app" and "keep" are the rejected rules
  Max       \* how many outside events one run may have

VARIABLES offered, saved, os, agreed, last, phone, shown, pc, checked, private, unseen, events
vars == <<offered, saved, os, agreed, last, phone, shown, pc, checked, private, unseen, events>>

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
Notices == Resolve(IF Os13 THEN os ELSE agreed, phone)

(* Only a value of Android's that moved since the last agreement is newer. *)
PhoneIsNewer ==
  CASE Design = "agreed" -> Os13 /\ os # agreed /\ Usable(os)
    [] Design = "keep"   -> Os13 /\ os # agreed
    [] Design = "phone"  -> Os13
    [] OTHER             -> FALSE
Merged == IF PhoneIsNewer THEN os ELSE Kept(saved)

(* An older Maglev, or an Android 12 phone that was updated, has a saved choice
   Android has never heard of. An unreadable choice already became "system". *)
Init ==
  /\ offered = TRUE
  /\ saved \in Choices /\ last = saved
  /\ os = "system" /\ agreed = "system"
  /\ phone \in Phones
  /\ shown = "en" /\ pc = "dead" /\ checked = FALSE
  /\ private = FALSE /\ unseen = FALSE /\ events = 0

Event == events < Max /\ events' = events + 1

(* Merge writes the app's settings first. What is left goes through the same
   two writes as a tap: Android's value, then the agreed one. *)
Merge ==
  /\ saved' = Merged
  /\ pc' = IF Merged # agreed \/ (Os13 /\ Merged # os) THEN "saved" ELSE "idle"
  /\ checked' = TRUE
  /\ UNCHANGED <<offered, os, agreed, last, phone, private, unseen, events>>

Start == pc = "dead" /\ Merge /\ shown' = Resolve(Merged, phone)
Resume == pc = "idle" /\ ~checked /\ Merge /\ UNCHANGED shown

Select(choice) ==
  /\ Event /\ pc = "idle" /\ checked /\ choice # saved /\ Usable(choice)
  /\ saved' = choice /\ last' = choice /\ pc' = "saved" /\ unseen' = FALSE
  /\ UNCHANGED <<offered, os, agreed, phone, shown, checked, private>>

TellAndroid ==
  /\ pc = "saved" /\ pc' = "told"
  /\ os' = IF Os13 THEN saved ELSE os
  /\ UNCHANGED <<offered, saved, agreed, last, phone, shown, checked, private, unseen, events>>

Agree ==
  /\ pc = "told" /\ pc' = "idle" /\ agreed' = saved
  /\ UNCHANGED <<offered, saved, os, last, phone, shown, checked, private, unseen, events>>

(* A reload would close private tabs, so it waits for that session to end. *)
Reload ==
  /\ pc = "idle" /\ checked /\ ~private /\ shown # Want
  /\ shown' = Want
  /\ UNCHANGED <<offered, saved, os, agreed, last, phone, pc, checked, private, unseen, events>>

(* Android's own screen is in front, so Maglev is not between two writes. Android
   keeps no history: a pick that puts its value back to the agreed one, while
   the app still has a choice to tell, looks the same as no pick at all. *)
PickInAndroid(choice) ==
  /\ Event /\ Os13 /\ pc \in {"dead", "idle"} /\ choice # os /\ Usable(choice)
  /\ os' = choice /\ last' = choice /\ checked' = FALSE
  /\ unseen' = (choice = agreed /\ saved # agreed)
  /\ UNCHANGED <<offered, saved, agreed, phone, shown, pc, private>>

ChangePhone(tag) ==
  /\ Event /\ tag # phone /\ phone' = tag /\ checked' = FALSE
  /\ UNCHANGED <<offered, saved, os, agreed, last, shown, pc, private, unseen>>

Kill ==
  /\ Event /\ pc # "dead" /\ pc' = "dead"
  /\ checked' = FALSE /\ private' = FALSE
  /\ UNCHANGED <<offered, saved, os, agreed, last, phone, shown, unseen>>

(* An update without Spanish. The pick it ends falls back to the app's own choice,
   and to following the phone when that was Spanish too. *)
Withdraw ==
  /\ Event /\ pc = "dead" /\ offered /\ offered' = FALSE
  /\ last' = IF last # "es" THEN last ELSE IF saved # "es" THEN saved ELSE "system"
  /\ UNCHANGED <<saved, os, agreed, phone, shown, pc, checked, private, unseen>>

StartPrivate ==
  /\ Event /\ pc = "idle" /\ ~private /\ private' = TRUE
  /\ UNCHANGED <<offered, saved, os, agreed, last, phone, shown, pc, checked, unseen>>
EndPrivate ==
  /\ private /\ private' = FALSE
  /\ UNCHANGED <<offered, saved, os, agreed, last, phone, shown, pc, checked, unseen, events>>

Next ==
  \/ Start \/ Resume \/ TellAndroid \/ Agree \/ Reload
  \/ \E c \in Choices : Select(c) \/ PickInAndroid(c)
  \/ \E t \in Phones : ChangePhone(t)
  \/ Kill \/ Withdraw \/ StartPrivate \/ EndPrivate

Spec == Init /\ [][Next]_vars
  /\ WF_vars(Start) /\ WF_vars(Resume) /\ WF_vars(TellAndroid)
  /\ WF_vars(Agree) /\ WF_vars(Reload)

Settled == pc = "idle" /\ checked
SameChoice == Settled => saved = agreed /\ (Os13 => saved = os)
(* After an unseen pick the two sides still agree, on the app's choice. *)
LastPickWins == Settled => unseen \/ saved = last
NoticesMatch == Settled => Notices = Want
BundledOnly == pc # "dead" => shown \in Langs /\ Usable(shown)
NoWithdrawnPick == Settled => Usable(saved) /\ (Os13 => Usable(os))
NoAutomaticPreview == Settled /\ saved = "system" => Want \in Reviewed /\ Notices \in Reviewed
ScreensFollow == <>[](private \/ shown = Want)
=============================================================================
