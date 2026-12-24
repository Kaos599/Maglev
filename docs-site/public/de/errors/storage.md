# Speicher-Fehlermeldungen

_Hilfe bei Speicherfehlern in Maglev: voller Speicher, 4-GB-Grenze von FAT32 auf SD-Karten, fehlende Ordner und fehlende Berechtigungen._

Meldungen zum Speichern von Dateien, freiem Speicherplatz, SD-Karten oder Ordnerberechtigungen.

Siehe auch: [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders)

## Meldungen

### Speicher voll

Dein Handy hat nicht genug freien Speicherplatz für diesen Download.

**Was du tun kannst:** Gib über den Speicherhinweis Speicher frei oder lösche alte Dateien und setze dann fort.

Siehe auch: [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders)

Code: DISK_FULL

### Kann nicht in diesem Ordner speichern

Android hat Maglev den Zugriff auf den gewählten Download-Ordner entzogen.

**Was du tun kannst:** Tippe auf **Ordner neu wählen** und wähle deinen Ordner.

Siehe auch: [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders)

Code: PERMISSION

### Speicher ist nicht verfügbar

Der gewählte Ordner oder die SD-Karte ist nicht eingebunden oder getrennt.

**Was du tun kannst:** Stecke die SD-Karte wieder ein, oder tippe auf **Ordner neu wählen**, um zu `Download/Maglev` zurückzukehren.

Siehe auch: [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders)

Code: STORAGE_UNAVAILABLE

### Datei ist zu groß für diesen Speicher

Ältere FAT32-SD-Karten können keine einzelne Datei über 4 GB speichern.

**Was du tun kannst:** Speichere den Download stattdessen im internen Speicher (`Download/Maglev`).

Siehe auch: [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders)

Code: FILE_TOO_LARGE

### Datei konnte nicht in deinen Ordner kopiert werden

Maglev hat den Download abgeschlossen, konnte ihn aber nicht in den gewählten Ordner verschieben.

**Was du tun kannst:** Prüfe freien Speicherplatz und Ordnerberechtigungen und tippe dann auf **Erneut versuchen**.

Code: COPY_FAILED
