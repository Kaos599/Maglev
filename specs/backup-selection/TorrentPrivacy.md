# Torrent backup privacy and file selection

`Init` represents the list snapshot. `Read` represents the later detail lookup; it can return a different privacy state
or no row. `Export` represents the checks in `buildBackup` and the empty-list choice in `torrentToBackup`. Identifying
torrent statistics are admitted only for the torrents that passed those checks. The positive configuration requires both
public observations and keeps an empty file list empty. The negative configurations model trusting the old list alone and
treating an empty list as all files.

The model does not make list and detail reads atomic, model a later change after the detail read, or prove the Rust-to-JS
bridge. The focused backup tests exercise the export logic and check the native source and key conversion separately.
