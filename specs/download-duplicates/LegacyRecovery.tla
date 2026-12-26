---------------- MODULE LegacyRecovery ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, path, backup, receipt, directory, restored, overwrote, required
vars == <<phase, path, backup, receipt, directory, restored, overwrote, required>>
\* A receipt binds the row, original inode and recovery directory before Move.
\* A competitor may take the name or replace the recovery directory.
Init == /\ phase = "stage" /\ path = "original" /\ backup = "empty"
        /\ receipt = "none" /\ directory = "trusted"
        /\ restored = FALSE /\ overwrote = FALSE /\ required = FALSE
Journal == /\ phase = "stage" /\ phase' = "journaled" /\ receipt' = "bound"
           /\ UNCHANGED <<path, backup, directory, restored, overwrote, required>>
Move == /\ phase = "journaled" /\ path = "original" /\ directory = "trusted" /\ phase' = "moved"
        /\ backup' = path /\ path' = "missing"
        /\ UNCHANGED <<receipt, directory, restored, overwrote, required>>
Publish == /\ phase = "moved" /\ phase' = "done"
           /\ path' = IF path = "missing" THEN "copy" ELSE path
           /\ UNCHANGED <<backup, receipt, directory, restored, overwrote, required>>
Compete == /\ phase \in {"stage", "journaled", "moved", "recover"}
           /\ path # "competitor" /\ path' = "competitor"
           /\ UNCHANGED <<phase, backup, receipt, directory, restored, overwrote, required>>
SwapDir == /\ phase \in {"stage", "journaled", "moved", "recover"}
           /\ directory = "trusted" /\ directory' = "foreign" /\ backup' = "foreign"
           /\ UNCHANGED <<phase, path, receipt, restored, overwrote, required>>
SwapBackup == /\ phase = "moved" /\ backup = "original" /\ backup' = "foreign"
              /\ UNCHANGED <<phase, path, receipt, directory, restored, overwrote, required>>
Crash == /\ phase \in {"stage", "journaled", "moved"} /\ phase' = "recover"
         /\ UNCHANGED <<path, backup, receipt, directory, restored, overwrote, required>>
CanRestore == /\ (path = "missing" \/ Design = "overwrite")
              /\ receipt = "bound" /\ directory = "trusted"
              /\ (backup = "original" \/ Design = "blind")
Recover == /\ phase = "recover" /\ phase' = "done"
           /\ path' = IF CanRestore THEN backup ELSE path
           /\ restored' = CanRestore
           /\ overwrote' = (CanRestore /\ path # "missing")
           /\ required' = (path = "missing" /\ receipt = "bound" /\ backup = "original" /\ directory = "trusted")
           /\ UNCHANGED <<backup, receipt, directory>>
Terminal == /\ phase = "done" /\ UNCHANGED vars
Next == Terminal \/ Journal \/ Move \/ Publish \/ Compete \/ SwapDir \/ SwapBackup \/ Crash \/ Recover
RestoredSafe == restored => (path = "original" /\ receipt = "bound" /\ directory = "trusted")
RecoveryCompletes == required => (restored /\ path = "original")
NoClobber == ~overwrote
Spec == Init /\ [][Next]_vars
================================================
