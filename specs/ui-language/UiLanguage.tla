---------------------------- MODULE UiLanguage ----------------------------
(* One language choice, kept in up to three places: the app's settings, the
   language Android 13 and later keeps for each app, and the last choice both
   were seen to agree on. Screens bind their text when they load, so a new
   language needs a reload. Downloads run on without screens, and their notices
   read Android's value, or the agreed one on older Android. *)
EXTENDS Naturals

CONSTANTS
  Os13,     \* does this Android keep a language for each app?
  Design,   \* "agreed" ships; "phone" and "app" are the rejected rules
  Max       \* how many outside events one run may have

VARIABLES saved, os, agreed, last, phone, shown, pc, checked, private, torn, events
vars == <<saved, os, agreed, last, phone, shown, pc, checked, private, torn, events>>

Langs == {"en", "es"}
Choices == {"system"} \cup Langs
Phones == {"en", "es", "fr"}          \* Maglev has no French

Resolve(choice, tag) ==
  IF choice # "system" THEN choice ELSE IF tag \in Langs THEN tag ELSE "en"
Want == Resolve(saved, phone)
Notices == Resolve(IF Os13 THEN os ELSE agreed, phone)

(* Only a value of Android's that moved since the last agreement is newer. *)
PhoneIsNewer ==
  CASE Design = "agreed" -> Os13 /\ os # agreed
    [] Design = "phone"  -> Os13
    [] OTHER             -> FALSE
Merged == IF PhoneIsNewer THEN os ELSE saved

(* An older Maglev, or an Android 12 phone that was updated, has a saved choice
   Android has never heard of. An unreadable choice already became "system". *)
Init ==
  /\ saved \in Choices /\ last = saved
  /\ os = "system" /\ agreed = "system"
  /\ phone \in Phones
  /\ shown = "en" /\ pc = "dead" /\ checked = FALSE
  /\ private = FALSE /\ torn = FALSE /\ events = 0

Event == events < Max /\ events' = events + 1

(* Merge writes the app's settings first. What is left goes through the same
   two writes as a tap: Android's value, then the agreed one. *)
Merge ==
  /\ saved' = Merged
  /\ pc' = IF Merged # agreed \/ (Os13 /\ Merged # os) THEN "saved" ELSE "idle"
  /\ checked' = TRUE
  /\ UNCHANGED <<os, agreed, last, phone, private, torn, events>>

Start == pc = "dead" /\ Merge /\ shown' = Resolve(Merged, phone)
Resume == pc = "idle" /\ ~checked /\ Merge /\ UNCHANGED shown

Select(choice) ==
  /\ Event /\ pc = "idle" /\ checked /\ choice # saved
  /\ saved' = choice /\ last' = choice /\ pc' = "saved"
  /\ UNCHANGED <<os, agreed, phone, shown, checked, private, torn>>

TellAndroid ==
  /\ pc = "saved" /\ pc' = "told"
  /\ os' = IF Os13 THEN saved ELSE os
  /\ UNCHANGED <<saved, agreed, last, phone, shown, checked, private, torn, events>>

Agree ==
  /\ pc = "told" /\ pc' = "idle" /\ agreed' = saved
  /\ UNCHANGED <<saved, os, last, phone, shown, checked, private, torn, events>>

(* A reload would close private tabs, so it waits for that session to end. *)
Reload ==
  /\ pc = "idle" /\ checked /\ ~private /\ shown # Want
  /\ shown' = Want
  /\ UNCHANGED <<saved, os, agreed, last, phone, pc, checked, private, torn, events>>

(* Android's own screen is in front, so Maglev is not between two writes. *)
PickInAndroid(choice) ==
  /\ Event /\ Os13 /\ pc \in {"dead", "idle"} /\ choice # os
  /\ os' = choice /\ last' = choice /\ checked' = FALSE
  /\ UNCHANGED <<saved, agreed, phone, shown, pc, private, torn>>

ChangePhone(tag) ==
  /\ Event /\ tag # phone /\ phone' = tag /\ checked' = FALSE
  /\ UNCHANGED <<saved, os, agreed, last, shown, pc, private, torn>>

Kill ==
  /\ Event /\ pc # "dead" /\ pc' = "dead"
  /\ checked' = FALSE /\ private' = FALSE
  /\ torn' = (torn \/ pc = "told")
  /\ UNCHANGED <<saved, os, agreed, last, phone, shown>>

StartPrivate ==
  /\ Event /\ pc = "idle" /\ ~private /\ private' = TRUE
  /\ UNCHANGED <<saved, os, agreed, last, phone, shown, pc, checked, torn>>
EndPrivate ==
  /\ private /\ private' = FALSE
  /\ UNCHANGED <<saved, os, agreed, last, phone, shown, pc, checked, torn, events>>

Next ==
  \/ Start \/ Resume \/ TellAndroid \/ Agree \/ Reload
  \/ \E c \in Choices : Select(c) \/ PickInAndroid(c)
  \/ \E t \in Phones : ChangePhone(t)
  \/ Kill \/ StartPrivate \/ EndPrivate

Spec == Init /\ [][Next]_vars
  /\ WF_vars(Start) /\ WF_vars(Resume) /\ WF_vars(TellAndroid)
  /\ WF_vars(Agree) /\ WF_vars(Reload)

Settled == pc = "idle" /\ checked
SameChoice == Settled => saved = agreed /\ (Os13 => saved = os)
(* If the process dies between the two writes and the person then picks the old
   language again in Android, the two sides still agree, on the app's choice. *)
LastPickWins == Settled => torn \/ saved = last
NoticesMatch == Settled => Notices = Want
BundledOnly == shown \in Langs
ScreensFollow == <>[](private \/ shown = Want)
=============================================================================
