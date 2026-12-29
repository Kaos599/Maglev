# Shared Android background worker

Expo uses one worker for all [background tasks](https://docs.expo.dev/versions/v58.0.0/sdk/background-task/#multiple-background-tasks). The last registration sets the interval. Re-registering an existing name leaves the options unchanged, and adding a task leaves the current wake in place.

| Action | Code |
| --- | --- |
| Change a watch or toggle backups | Serialize changes to the two task registrations in `utils/backgroundJobs.ts`. Only replace registrations whose timing needs to change. |
| Restore after process death | Expo may restore tasks in either order. Every registered task must request the same interval. |
| Wake | Watches still use `isDue` before any search. Backups claim a single hour in Android storage. |

`Cadence` checks the shared interval after a successful sync. `Independent` reproduces the old behavior when a watch registers after backups. A missing registration after enabling backups is an error. The model covers completed registrations and restore order, not Android delays or failed registrations. The watch tests cover migration and failed registration.
