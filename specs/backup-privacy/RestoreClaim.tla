---------------------- MODULE RestoreClaim ----------------------
CONSTANT Broken
VARIABLES phase, visible
vars == <<phase, visible>>

Init == /\ phase = "new"
        /\ visible = FALSE
FailedClaim == /\ phase = "new"
               /\ phase' = IF Broken = "claim" THEN "claimed" ELSE "failed"
               /\ UNCHANGED visible
Claim == /\ phase = "new"
         /\ phase' = "writing"
         /\ UNCHANGED visible
Detail == /\ phase = "writing"
          /\ visible' = (Broken = "detail")
          /\ UNCHANGED phase
SaveFailed == /\ phase = "writing"
              /\ phase' = "failed"
              /\ visible' = FALSE
Save == /\ phase = "writing"
        /\ phase' = "saved"
        /\ visible' = TRUE
Next == FailedClaim \/ Claim \/ Detail \/ SaveFailed \/ Save \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
IdentityBeforeClaim == phase # "claimed"
NoPrematureDetail == visible => phase = "saved"
=================================================================
