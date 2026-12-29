------------------------ MODULE QueueCleanupDurable ------------------------
EXTENDS Naturals
(* The close of an ended list: its account grant is parked or removed, its
   result notification goes out, and the debt saved with its end is cleared.
   Android can close Maglev between the saved end and the close; the next
   start then finishes it. The screen offers Try again only for a close that
   failed, never for one that is merely owed.

   A close is one step here. Closed by Android between the notification and
   the save that clears the debt, Maglev posts the same notification again
   under the same ID, so it takes the first one's place. *)
CONSTANT Broken
VARIABLES
  queue, owed, alive, grant, deleted,
  notice,  \* a close failed in this process: the screen says so and offers Try again
  told,    \* the list's result notification went out
  posts    \* how often this process posted it
vars == <<queue, owed, alive, grant, deleted, notice, told, posts>>
Init == /\ queue = "running" /\ owed = FALSE /\ alive = TRUE
        /\ grant = TRUE /\ deleted = FALSE /\ notice = FALSE
        /\ told = FALSE /\ posts = 0
\* The result notification, once per process however often the close is tried. An Undo posts none.
Tell == /\ told' = (told \/ queue = "ended")
        /\ posts' = IF queue = "ended" /\ (posts = 0 \/ Broken = "again") THEN posts + 1 ELSE posts
End == /\ alive /\ queue = "running" /\ queue' = "ended"
       /\ owed' = TRUE
       /\ UNCHANGED <<alive, grant, deleted, notice, told, posts>>
\* A close can fail before the notification went out, or after it (the save that clears the debt).
Fail == /\ alive /\ owed /\ notice' = TRUE
        /\ owed' = IF Broken = "forget" THEN FALSE ELSE owed
        /\ \/ Tell
           \/ UNCHANGED <<told, posts>>
        /\ UNCHANGED <<queue, alive, grant, deleted>>
Undo == /\ alive /\ queue = "ended" /\ ~deleted /\ queue' = "undoing"
        /\ owed' = (Broken # "admit")
        /\ UNCHANGED <<alive, grant, deleted, notice, told, posts>>
Finish == /\ alive /\ queue = "undoing" /\ queue' = "undone"
          /\ UNCHANGED <<owed, alive, grant, deleted, notice, told, posts>>
Complete == /\ alive /\ owed /\ queue # "undoing"
            /\ (queue # "undone" \/ Broken # "undone")
            /\ owed' = FALSE /\ grant' = FALSE /\ notice' = FALSE
            /\ Tell
            /\ UNCHANGED <<queue, alive, deleted>>
Kill == /\ alive /\ alive' = FALSE /\ notice' = FALSE /\ posts' = 0
        /\ UNCHANGED <<queue, owed, grant, deleted, told>>
\* What a start closes: every ended list that owes it. The rejected "undoOnly" design closed taken-back lists only.
Recovers == /\ owed /\ Broken # "skip"
            /\ queue = "undone" \/ (queue = "ended" /\ Broken # "undoOnly")
Restart == /\ ~alive /\ alive' = TRUE
           /\ \/ /\ Recovers
                 /\ owed' = FALSE /\ grant' = FALSE
                 /\ Tell
              \/ /\ ~Recovers
                 /\ UNCHANGED <<owed, grant, told, posts>>
           /\ UNCHANGED <<queue, deleted, notice>>
\* The close fails at the start too (storage is still unavailable): now the person is asked.
RestartBlocked == /\ ~alive /\ queue \in {"ended", "undone"} /\ owed /\ alive' = TRUE
                  /\ notice' = TRUE
                  /\ UNCHANGED <<queue, owed, grant, deleted, told, posts>>
Dismiss == /\ alive /\ queue = "ended" /\ (~owed \/ Broken = "discard")
           /\ deleted' = TRUE
           /\ UNCHANGED <<queue, owed, alive, grant, notice, told, posts>>
Next == End \/ Finish \/ Undo \/ Fail \/ Complete \/ Kill \/ Restart \/ RestartBlocked \/ Dismiss
Spec == Init /\ [][Next]_vars
\* "Couldn't finish stopping": what the screen shows. The rejected "flash" design showed it for every debt.
Shown == alive /\ queue \in {"ended", "undone"} /\ (notice \/ (Broken = "flash" /\ owed))
NoLostCleanup == (queue \in {"ended", "undone"} /\ grant) => owed
NoPrematureDismiss == deleted => ~owed
UndoRecordsDebt == queue = "undoing" => owed
RestartRecovers == [][Restart /\ queue \in {"ended", "undone"} => ~owed']_vars
UndoKeepsRecovery == (alive /\ queue = "undone" /\ owed) => ENABLED Complete
ShownOnlyAfterFailure == Shown => notice
ToldWhenClosed == (queue = "ended" /\ ~owed) => told
ToldOnce == posts <= 1
=============================================================================
