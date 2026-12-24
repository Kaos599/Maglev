---- MODULE Avc ----
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES input, at, pending, written, stopped
vars == <<input, at, pending, written, stopped>>
\* Two distinct pictures. The first may have several slices in its one sample.
Init == /\ input \in {<<"key","last">>, <<"aud","setup","key","aud","last">>,
                     <<"key","setup","last","aud">>, <<"key">>, <<"setup">>}
        /\ at = 1 /\ pending = <<>> /\ written = <<>> /\ stopped = FALSE
Picture(x) == x \in {"key","last"}
Step == /\ ~stopped /\ at <= Len(input)
        /\ LET x == input[at] IN
           IF Picture(x) \/ Design = "split" THEN
              /\ written' = IF Design = "drop" /\ at = Len(input) THEN written
                            ELSE Append(written, Append(pending,x))
              /\ pending' = <<>>
           ELSE /\ pending' = IF Design = "lose" THEN <<>> ELSE Append(pending,x)
                /\ UNCHANGED written
        /\ at' = at + 1 /\ UNCHANGED <<input,stopped>>
Finish == /\ at > Len(input) /\ stopped' = TRUE /\ UNCHANGED <<input,at,pending,written>>
Spec == Init /\ [][Step \/ Finish]_vars /\ WF_vars(Step \/ Finish)
Pictures == \A i \in 1..Len(written): Picture(written[i][Len(written[i])])
Complete == stopped => Len(written) = Len(SelectSeq(input,Picture))
Preserved == (IF Len(written) = 0 THEN <<>> ELSE
              IF Len(written) = 1 THEN written[1] ELSE written[1] \o written[2])
              \o pending = SubSeq(input,1,at-1)
Ends == <>stopped
====
