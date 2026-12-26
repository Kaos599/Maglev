---- MODULE FullRemoval ----
EXTENDS Naturals
CONSTANT Design

\* Remove on a phone without a free byte. The saved list can't be written again, so the removal is noted by renaming a file
\* that is already there, which needs no room. The note counts for one saved list only: each save has its own number.
\* Android can close Maglev between any two steps, and the same torrent can be added again.
VARIABLES up,       \* Maglev runs
          full,     \* no save can be written
          list,     \* the torrent's row in the saved list: none, old, new (added again)
          save,     \* the number of the saved list
          mark,     \* the number the note names, 0 without a note
          live,     \* the row the running app has
          files,    \* whose downloaded files are there
          want,     \* what the person was told is there
          stage,    \* idle, unlink, clear, owed
          refused   \* Remove answered with an error for lack of room
vars == <<up, full, list, save, mark, live, files, want, stage, refused>>
MaxSave == 4

Init == /\ up = TRUE /\ full \in BOOLEAN /\ list = "old" /\ save = 1 /\ mark = 0 /\ live = "old" /\ files = "old"
        /\ want = "old" /\ stage = "idle" /\ refused = FALSE

RoomChanges == full' = ~full /\ UNCHANGED <<up, list, save, mark, live, files, want, stage, refused>>

Idle == up /\ stage = "idle"
CanSave == ~full /\ save < MaxSave

Remove == /\ Idle /\ live # "none" /\ CanSave
          /\ list' = "none" /\ save' = save + 1 /\ live' = "none" /\ want' = "none" /\ stage' = "unlink"
          /\ UNCHANGED <<up, full, mark, files, refused>>

RemoveFull ==
    /\ Idle /\ live # "none" /\ full
    /\ CASE Design \in {"marked", "byHash"} ->
              mark' = save /\ live' = "none" /\ want' = "none" /\ stage' = "unlink" /\ UNCHANGED <<files, refused>>
         [] Design = "filesFirst" ->
              files' = "none" /\ want' = "none" /\ stage' = "owed" /\ UNCHANGED <<mark, live, refused>>
         [] Design = "refuses" ->
              refused' = TRUE /\ UNCHANGED <<mark, live, files, want, stage>>
    /\ UNCHANGED <<up, full, list, save>>

Unlink == /\ up /\ stage = "unlink" /\ files' = "none" /\ stage' = "idle"
          /\ UNCHANGED <<up, full, list, save, mark, live, want, refused>>

SaveOwed == /\ up /\ stage = "owed" /\ CanSave /\ list' = "none" /\ save' = save + 1 /\ live' = "none" /\ stage' = "idle"
            /\ UNCHANGED <<up, full, mark, files, want, refused>>

AddAgain == /\ Idle /\ live = "none" /\ CanSave
            /\ list' = "new" /\ save' = save + 1 /\ live' = "new" /\ files' = "new" /\ want' = "new"
            /\ stage' = (IF mark = 0 THEN "idle" ELSE "clear")
            /\ UNCHANGED <<up, full, mark, refused>>

\* Any other save while a note is there.
OtherSave == /\ Idle /\ mark # 0 /\ CanSave /\ list' = live /\ save' = save + 1 /\ stage' = "clear"
             /\ UNCHANGED <<up, full, mark, live, files, want, refused>>

Clear == /\ up /\ stage = "clear" /\ mark' = 0 /\ stage' = "idle"
         /\ UNCHANGED <<up, full, list, save, live, files, want, refused>>

Kill == up /\ up' = FALSE /\ live' = "none" /\ stage' = "idle" /\ UNCHANGED <<full, list, save, mark, files, want, refused>>

Start == LET counts == mark # 0 /\ (Design = "byHash" \/ mark = save) IN
         /\ ~up /\ up' = TRUE
         /\ live' = (IF counts THEN "none" ELSE list)
         /\ mark' = (IF counts THEN mark ELSE 0)
         /\ UNCHANGED <<full, list, save, files, want, stage, refused>>

Next == \/ RoomChanges \/ Remove \/ RemoveFull \/ Unlink \/ SaveOwed \/ AddAgain \/ OtherSave \/ Clear \/ Kill \/ Start
Spec == Init /\ [][Next]_vars

\* A removed torrent never comes back.
StaysRemoved == (up /\ want = "none" /\ stage # "owed") => live = "none"
\* The same torrent added again stays. Other torrents are not in this model: the code leaves rows out by their hash.
NothingLost == (up /\ want # "none") => live = want
\* A torrent in the list has its files.
FilesThere == (up /\ live # "none" /\ stage # "owed") => files = live
WorksWhenFull == ~refused
====
