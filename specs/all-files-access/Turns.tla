---- MODULE Turns ----
EXTENDS Naturals, Sequences
CONSTANT Design
\* Three finished torrents whose files are saved. Maglev tries to move one of them on at a time, and rests after each try.
\* 1 and 2 answer "later" every time, for example because another download uses their files. 3 can move on.
\* queue: the torrents, the one not tried for the longest time first. wait: how many rests until a torrent is tried again.
\* laters: how often it said later, counted up to 2, where the waiting time stops growing.
VARIABLES queue, wait, laters, moved, resting
vars == <<queue, wait, laters, moved, resting>>
T == {1, 2, 3}
Added == <<1, 2, 3>>
Init == /\ queue = Added /\ wait = [t \in T |-> 0] /\ laters = [t \in T |-> 0] /\ moved = FALSE /\ resting = FALSE

Ready(t) == wait[t] = 0 /\ (t = 3 => ~moved)
Order == IF Design = "first" THEN Added ELSE queue
Next3 == {i \in T : Ready(Order[i]) /\ \A j \in T : j < i => ~Ready(Order[j])}
Try == /\ ~resting /\ resting' = TRUE
       /\ \E i \in Next3 : LET t == Order[i] IN
            /\ queue' = Append(SelectSeq(queue, LAMBDA u : u # t), t)
            /\ IF t = 3 THEN moved' = TRUE /\ UNCHANGED <<wait, laters>>
               ELSE /\ laters' = [laters EXCEPT ![t] = IF laters[t] < 2 THEN laters[t] + 1 ELSE 2]
                    /\ wait' = [wait EXCEPT ![t] = IF Design = "eager" THEN 1 ELSE laters'[t]]
                    /\ UNCHANGED moved
Rest == /\ (resting \/ Next3 = {}) /\ resting' = FALSE
        /\ wait' = [t \in T |-> IF wait[t] > 0 THEN wait[t] - 1 ELSE 0]
        /\ UNCHANGED <<queue, laters, moved>>
Next == Try \/ Rest
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

\* A torrent that can move on gets its turn, whatever the others answer.
EachGetsItsTurn == <>moved
\* One that only says later is asked less often: every wait is longer than the one before, up to the longest.
Longer == [][\A t \in T : wait'[t] > wait[t] => (laters[t] = 0 \/ wait'[t] = 2)]_vars
====
