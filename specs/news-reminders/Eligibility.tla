---- MODULE Eligibility ----
EXTENDS Naturals
CONSTANT Design
VARIABLES minute, blocked, done, kind, choice, transfers
vars == <<minute, blocked, done, kind, choice, transfers>>
Features == {"browser","video","watches"}
Kinds == {"feature","support","community","notes"}
Skip == "skip"
Pick == IF "browser" \notin done \/ Design = "used" THEN "browser"
        ELSE IF "video" \notin done THEN "video"
        ELSE IF "watches" \notin done THEN "watches" ELSE Skip
Select == CASE kind = "feature" -> Pick
            [] kind = "support" /\ done \cap {"star","sponsor"} # {} -> Skip
            [] kind \in done -> Skip
            [] OTHER -> kind
Init == /\ minute \in {479,480,1319,1320}
        /\ blocked \in {"none","busy","app","permission","channel","switch"}
        /\ kind \in Kinds
        /\ done \in IF kind = "feature" THEN SUBSET Features
                    ELSE IF kind = "support" THEN SUBSET {"star","sponsor"}
                    ELSE SUBSET {kind}
        /\ transfers = TRUE /\ choice = "check"
Sample ==
    /\ choice = "check"
    /\ choice' = IF (blocked = "none" \/ (Design = "busy" /\ blocked = "busy"))
                    /\ (minute \in 480..1319 \/ Design = "night")
                 THEN Select ELSE Skip
    /\ transfers' = ~(Design = "shared" /\ blocked = "channel")
    /\ UNCHANGED <<minute,blocked,done,kind>>
Spec == Init /\ [][Sample \/ (choice # "check" /\ UNCHANGED vars)]_vars /\ WF_vars(Sample)
Posted == choice \notin {"check",Skip}
GoodMoment == Posted => minute >= 480 /\ minute < 1320 /\ blocked = "none"
Independent == transfers
Unused == Posted => /\ choice \notin done
                    /\ (kind = "support" => done = {})
                    /\ (kind = "feature" => choice \in Features)
FirstUnused == (Posted /\ kind = "feature") =>
    /\ (choice # "browser" => "browser" \in done)
    /\ (choice = "watches" => "video" \in done)
Eligible == /\ blocked = "none" /\ minute \in 480..1319
            /\ IF kind = "feature" THEN done # Features ELSE done = {}
Decision == <>(choice # "check" /\ (Posted = Eligible))
====
