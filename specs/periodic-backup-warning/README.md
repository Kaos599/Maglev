# Hourly backup warnings

The settings journal keeps a durable attempt marker separately from the most recent failure. A configuration change revokes the active attempt and retains any prior warning. A revoked worker releases its lease without recording a failure. A current attempt that fails or is interrupted by process death sets a warning. The next successful attempt clears it.

`BackupWarning` checks that only a failed or interrupted current attempt can set the warning. `StaleWarning` demonstrates the old behavior when changing settings during an attempt leaves a warning. The model covers the schedule and warning in `PeriodicBackup.kt`. The rotation and provider rules are in [periodic-backup](../periodic-backup/README.md).
