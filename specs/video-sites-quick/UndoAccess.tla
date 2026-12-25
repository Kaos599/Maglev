----------------------------- MODULE UndoAccess -----------------------------
\* Undo of a batch whose files Android won't let Maglev delete, because the access to all files is off. While the undo
\* counts as work, the foreground service runs. PlaylistQueue.tla has the undo itself; here it is one file to remove.
CONSTANT Design
VARIABLES
  queue,   \* "undoing" or "undone"; on disk
  noted,   \* TRUE when the last try was refused for the access; on disk
  access,  \* "on" or "off", as Android has it
  told,    \* the access Maglev knows of; in memory
  runner   \* "none" (no process), "idle", "trying", "refused" (the answer is here, nothing is noted), "look" (before the
           \* runner ends it looks for work once more) or "timer" (another try in 30 s); in memory
vars == <<queue, noted, access, told, runner>>

TypeOK == /\ queue \in {"undoing", "undone"} /\ noted \in BOOLEAN /\ access \in {"on", "off"} /\ told \in {"on", "off"}
          /\ runner \in {"none", "idle", "trying", "refused", "look", "timer"}
Init == /\ queue = "undoing" /\ noted = FALSE /\ access \in {"on", "off"} /\ told = access /\ runner = "trying"

Alive == runner # "none"
\* What keeps the service running.
Busy == Alive /\ queue = "undoing" /\ ~noted
\* The runner passes the undo by while it is noted and the access is off. The rejected design goes by the note alone.
Runs == queue = "undoing" /\ (~noted \/ (access = "on" /\ Design # "noteOnly"))

\* Android ends Maglev when the access is taken away, not when it is given.
Revoke == /\ access = "on" /\ access' = "off" /\ runner' = "none" /\ UNCHANGED <<queue, noted, told>>
Grant == /\ access = "off" /\ access' = "on" /\ UNCHANGED <<queue, noted, told, runner>>
Die == /\ Alive /\ runner' = "none" /\ UNCHANGED <<queue, noted, access, told>>
\* Maglev starts and looks at what is on disk.
Start == /\ ~Alive /\ told' = access /\ runner' = (IF Runs THEN "trying" ELSE "idle") /\ UNCHANGED <<queue, noted, access>>

Try == /\ runner = "trying"
       /\ IF access = "on" THEN queue' = "undone" /\ runner' = "idle"
          ELSE queue' = queue /\ runner' = "refused"
       /\ UNCHANGED <<noted, access, told>>
\* The access is read again for the note. When it came back meanwhile this was an ordinary refusal.
Note == /\ runner = "refused"
        /\ IF Design = "retry" \/ access = "on" THEN noted' = FALSE /\ runner' = "timer"
           ELSE noted' = TRUE /\ runner' = "look"
        /\ UNCHANGED <<queue, access, told>>
Look == /\ runner = "look" /\ runner' = (IF Runs THEN "trying" ELSE "idle") /\ UNCHANGED <<queue, noted, access, told>>
Timer == /\ runner = "timer" /\ runner' = "trying" /\ UNCHANGED <<queue, noted, access, told>>
\* Maglev hears that the access is given, and starts the runner. One that is still at work looks once more by itself.
Hear == /\ Alive /\ access = "on" /\ told = "off" /\ told' = "on"
        /\ runner' = (IF runner = "idle" /\ Runs THEN "trying" ELSE runner) /\ UNCHANGED <<queue, noted, access>>

Work == Try \/ Note \/ Look \/ Timer \/ Hear
Next == Revoke \/ Grant \/ Die \/ Start \/ Work
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

\* What was refused for the access is not tried again and again, and doesn't keep the service.
Rests == (Alive /\ queue = "undoing" /\ access = "off") ~> (~Busy \/ access = "on")
\* With the access the undo ends.
Ends == (Alive /\ queue = "undoing" /\ access = "on") ~> (queue = "undone" \/ access = "off" \/ ~Alive)
=============================================================================
