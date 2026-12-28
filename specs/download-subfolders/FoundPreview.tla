--------------------------- MODULE FoundPreview ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES input, response, started, explicit
vars == <<input, response, started, explicit>>
\* The first input is a basename with video MIME. The second has an explicit document extension.
Kind(i) == IF i = 1 THEN "Videos" ELSE "Documents"
Init == /\ input = 1 /\ response = 0 /\ started = "" /\ explicit \in BOOLEAN
Edit == /\ input = 1 /\ started = "" /\ input' = 2
        /\ UNCHANGED <<response, started, explicit>>
Resolve(i) == /\ i \in 1..input /\ response' = i
              /\ UNCHANGED <<input, started, explicit>>
Visible ==
  IF response # 0 /\ (response = input \/ Broken = "stale")
  THEN IF response = 1 /\ Broken = "mime" THEN "Other" ELSE Kind(response)
  ELSE ""
Start ==
  /\ started = ""
  /\ started' = IF explicit THEN "Chosen" ELSE IF Visible \in {"", "Other"} THEN Kind(input) ELSE Visible
  /\ UNCHANGED <<input, response, explicit>>
Next == Edit \/ Start \/ (\E i \in 1..2: Resolve(i))
Spec == Init /\ [][Next]_vars
CurrentPreview == Visible = "" \/ Visible = Kind(input)
CurrentDestination == started = "" \/ started = (IF explicit THEN "Chosen" ELSE Kind(input))
=============================================================================
