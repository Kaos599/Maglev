# All files access: one copy in a picked folder

On Android 11 and later an app can write by path only inside Download and Documents. Any other picked folder is staged: the download goes to Maglev's own folder and is copied at the end, so it needs twice the space. With access to all files, Maglev writes straight into the picked folder.

The model follows one download from the add on, while the person gives or takes the access, a card is pulled out, or Android ends Maglev.

```mermaid
stateDiagram-v2
  [*] --> Direct: added with access
  [*] --> Staged: added without
  Direct --> Sharing: finished
  Staged --> Copying: finished
  Copying --> SharingStaged: copy checked
  SharingStaged --> Sharing: access given, every piece read back, then the first copy is freed
  Direct --> Held: Maglev starts and can't write there
  Sharing --> Held: Maglev starts and can't write there
  Held --> Direct: access or card is back
  Held --> Sharing: access or card is back
```

| Rule | What it says |
|---|---|
| `OneCopy` | A download added with the access never has a second copy. |
| `NoLoss` | Once a download was whole, a whole copy exists: the first one, or a checked saved one. |
| `NoRestart` | Nothing already downloaded is thrown away by giving or taking the access. |
| `NoBlindWrite` | Nothing runs in a folder Maglev can't write to. |
| `ModeKept` | How a download is saved is fixed when it is added. The one change is a finished, checked, staged torrent that goes on sharing from the saved file. |
| `Returns` | A held download goes on by itself once the access and the card are back. |
| `Settles` | With the access, the second copy of a staged torrent goes away. |

| Design | What it did | Result |
|---|---|---|
| `FreeEarly.cfg` | Freed the first copy while the saved one was not checked. | `NoLoss` breaks. |
| `Recreate.cfg` | Started downloads without looking whether the folder can be written. | `NoRestart` breaks: the files look gone and are made again. |
| `FollowAccess.cfg` | Chose the way of saving again at each start. | `NoRestart` breaks: a half finished staged download starts over in the picked folder. |
| `NeverReturns.cfg` | Left held downloads to the person. | `Returns` breaks. |
| `AllFiles.cfg` | The design. | All rules hold. |

| Action | Code |
|---|---|
| `Grant`, `Revoke` | Android's page. `AllFilesAccess.kt` reads the answer. Android ends the app when the access is taken away. |
| `Add` | `StorageManager.activeTarget` for the download folder, `handlePickResult` in `MaglevEngineModule.kt` for one download. The engine saves the folder with the download, which fixes the mode. |
| `Write` | The engine writing to the folder it was given. |
| `Copy`, `Check` | The copy into the picked folder and its size check (`SafStorageManager.kt`, `EngineHost.kt`). |
| `Start` | `folder_access.rs`, called by `MaglevEngine::new` before a torrent's files are opened. |
| `Start`, for a link | `folder_is_closed` in `http_dl/rules.rs`, asked before the part file is opened or judged. |
| `Release` | `StorageHealthDriver.recheckMounts`, which asks `folderMounted`. A held link is tried again as after a missing card. |
| `Eject`, `Insert` | `StorageHealthDriver.onMedia`. |
| `MoveOn`, `Free` | Not built. A staged torrent keeps its first copy as before, until it stops sharing. |

The model leaves out free space, the person deleting files, cloud folders (always staged) and the time a copy takes. A third way of saving, through file handles for people without the access, would be another value of `mode` chosen in `Add`.
