---- MODULE Twins ----
EXTENDS Naturals
CONSTANT Design
\* Two torrents of one release and one file in Maglev's own folder. The first one is finished and its file is saved in the
\* picked folder too. It stops at its seed limit, or is removed and its files are kept: then its first copy can be freed. The
\* second one can be added at any time. It finds that file and uses it as it is, with no copy of its own.
\* staged: the file is in Maglev's own folder. first: shares, stopped or gone. second: none, unfinished, finished or gone.
\* comparing: the two copies are being compared, which takes long for a big file. answers: the engine can say who uses a file.
VARIABLES staged, first, second, comparing, answers, changes
vars == <<staged, first, second, comparing, answers, changes>>
Init == staged = TRUE /\ first = "shares" /\ second = "none" /\ comparing = FALSE /\ answers = TRUE /\ changes = 0

Used == second \in {"unfinished", "finished"}
End == first = "shares" /\ first' \in {"stopped", "gone"} /\ UNCHANGED <<staged, second, comparing, answers, changes>>
Come == second = "none" /\ staged /\ second' = "unfinished" /\ UNCHANGED <<staged, first, comparing, answers, changes>>
Finish == second = "unfinished" /\ second' = "finished" /\ UNCHANGED <<staged, first, comparing, answers, changes>>
Leave == Used /\ second' = "gone" /\ UNCHANGED <<staged, first, comparing, answers, changes>>
Falter == changes < 2 /\ answers' = ~answers /\ changes' = changes + 1 /\ UNCHANGED <<staged, first, second, comparing>>

Nobody == CASE Design = "blind" -> TRUE
            [] Design = "guess" -> ~(answers /\ Used)
            [] Design = "records" -> answers /\ second # "finished"
            [] OTHER -> answers /\ ~Used
Compare == first # "shares" /\ staged /\ ~comparing /\ Nobody /\ comparing' = TRUE
           /\ UNCHANGED <<staged, first, second, answers, changes>>
Free == comparing /\ (Nobody \/ Design = "once") /\ staged' = FALSE /\ comparing' = FALSE
        /\ UNCHANGED <<first, second, answers, changes>>
Keep == comparing /\ ~Nobody /\ Design # "once" /\ comparing' = FALSE
        /\ UNCHANGED <<staged, first, second, answers, changes>>
Work == Compare \/ Free \/ Keep
Next == End \/ Come \/ Finish \/ Leave \/ Falter \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

\* The file stays as long as the second torrent needs it.
SecondKeeps == Used => staged
\* It goes once nobody needs it any more.
Frees == <>[](first # "shares" /\ ~Used /\ answers) => <>~staged
====
