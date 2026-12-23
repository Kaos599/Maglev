# Open containing folder

A tap should reveal the shared folder that holds this transfer. A change in Settings
cannot redirect a recorded copy. Opening a folder never saves a picker result.

```mermaid
flowchart LR
  Resolve -->|Android 10+ and known accessible target|View
  Resolve -->|older or no target|Downloads
  View -->|launch failed|Picker
  Picker -->|launch failed|Downloads
  Downloads -->|launch failed|Error
  View --> Done
  Picker --> Done
  Downloads --> Done
```

- EngineHost captures the destination on the serialized engine thread, using the
  torrent ID or prefixed download ID. The decorated download row follows recovery
  to phone storage. Provider queries and the handoff run on I/O.
- FileActions resolves a recorded copy first, then the one-off binding, then
  Settings for ordinary staging. A staged target requires persisted read access.
  Saved file paths give the common parent, including provider renames. A missing recorded name never resolves to a sibling that differs only by case.
- FileActions checks a local path is still a directory before building the URI.
  SafStorageManager maps shared paths using the current profile. Private paths and
  missing destinations go to Downloads. The picker gets the same initial URI as
  VIEW and acquires no new grant.

Run `node scripts/check-models.js specs/open-folder --jobs 1`. One tap spans two
API groups, both grant states and either launch outcome. Exact,
Consent and Legacy protect the target. Attempt and Terminates require a launch
attempt where possible and a finite result under weak fairness. Deleted catches
building a URI for a missing directory. SettingsRace catches rereading Settings
after capture. Sibling, UseDefault, Private, Revoked and PreQ cover the other
unsafe routes.

The model starts with a captured destination and allows Settings to change before
resolution. Access and existence represent the I/O check. The file manager may
ignore an accepted intent, and access may change after the check. Verify those
cases and the initial directory on devices.

Previous catches using a new copy for the old folder. For an old staging path, only its own receipt or one-off binding can identify the tree. Without either, open Downloads. Capture the default choice before dispatching filesystem work to I/O.
