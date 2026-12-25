---- MODULE ChangedFile ----
CONSTANT Design
\* One file of a torrent that finished. disk: whose bytes are at its name: "ours", "theirs" (the person changed or replaced
\* it) or "fault" (the storage damaged it, size and date stay). dated: size or date differ from what Maglev noted when the
\* file was proven whole. some: a piece of a changed file is still right. whole: what Maglev counts. judged: the last check
\* has been looked at. health: none, ask or left. wrote: Maglev wrote into the person's bytes without an answer.
VARIABLES disk, dated, some, whole, judged, health, wrote, events
vars == <<disk, dated, some, whole, judged, health, wrote, events>>
Init == /\ disk = "ours" /\ dated = FALSE /\ some = FALSE /\ whole = TRUE /\ judged = TRUE /\ health = "none"
        /\ wrote = FALSE /\ events = 0

Edit == /\ events < 2 /\ whole /\ judged /\ health = "none" /\ disk # "theirs" /\ disk' = "theirs" /\ dated' = TRUE
        /\ some' \in BOOLEAN /\ events' = events + 1 /\ UNCHANGED <<whole, judged, health, wrote>>
\* The media scanner or a player: a new date, the same bytes.
Touch == /\ events < 2 /\ whole /\ judged /\ health = "none" /\ dated' = TRUE /\ events' = events + 1
         /\ UNCHANGED <<disk, some, whole, judged, health, wrote>>
Fault == /\ events < 2 /\ whole /\ judged /\ disk = "ours" /\ disk' = "fault" /\ events' = events + 1
         /\ UNCHANGED <<dated, some, whole, judged, health, wrote>>

\* A start or a Recheck reads the pieces.
Check == /\ judged /\ health = "none" /\ whole' = (disk = "ours") /\ judged' = FALSE
         /\ UNCHANGED <<disk, dated, some, health, wrote, events>>
\* Rejected "never" (as it was): a file that isn't whole is downloaded. "pieces": it is asked about only with no right piece.
\* "always": it is asked about whatever its date says.
Asks == CASE Design = "never" -> FALSE
          [] Design = "pieces" -> disk = "theirs" /\ ~some
          [] Design = "always" -> TRUE
          [] OTHER -> dated
Judge == /\ ~judged /\ judged' = TRUE /\ health' = (IF ~whole /\ Asks THEN "ask" ELSE "none")
         /\ UNCHANGED <<disk, dated, some, whole, wrote, events>>
\* While it counts as whole, a new date has the file read. Rejected "believes": the new date is taken as it is.
Look == /\ judged /\ whole /\ health = "none" /\ dated
        /\ IF disk = "ours" \/ Design = "believes" THEN dated' = FALSE /\ health' = health ELSE dated' = dated /\ health' = "ask"
        /\ UNCHANGED <<disk, some, whole, judged, wrote, events>>
Load == /\ judged /\ ~whole /\ health = "none" /\ wrote' = (wrote \/ disk = "theirs") /\ disk' = "ours" /\ dated' = FALSE
        /\ whole' = TRUE /\ UNCHANGED <<some, judged, health, events>>
Skip == /\ health = "ask" /\ health' = "left" /\ UNCHANGED <<disk, dated, some, whole, judged, wrote, events>>
Replace == /\ health = "ask" /\ health' = "none" /\ disk' = "ours" /\ dated' = FALSE /\ whole' = TRUE
           /\ UNCHANGED <<some, judged, wrote, events>>

Work == Judge \/ Look \/ Load
Next == Work \/ Edit \/ Touch \/ Fault \/ Check \/ Skip \/ Replace \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NeverWritten == ~wrote
\* A date alone, or a fault of the storage alone, asks nothing.
OnlyWhenChanged == health = "ask" => disk # "ours" /\ dated
\* Nothing false is shared for good.
IsAsked == [](disk = "theirs" => <>(disk # "theirs" \/ health # "none"))
====
