# Staged cleanup

Removal queues cleanup for the old admission. Re-add cancels queued work or waits for reserved work to settle. A worker must reserve the matching admission before touching staging.

A seed-limit poll is only an observation. Cleanup reserves against the live stopped admission. Resume rechecks the reservation at admission and cancels an earlier poll when it wins. Reservations last through the worker's final outcome, including failure and cancellation. A failed or cancelled worker may have touched some files, so the caller must recheck storage before allowing a start.

The model treats another transfer as independently able to progress. It abstracts filesystem verification and process recovery. Production must keep reservation ownership until I/O actually stops and revalidate files after partial failure or restart.

Safe.cfg checks both races and unrelated progress. OldCleanup.cfg and ResumeRace.cfg deliberately remove the fences and should each violate the named invariant.
