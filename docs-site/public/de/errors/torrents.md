# Torrent-Fehlermeldungen

_Hilfe bei Meldungen beim Hinzufügen oder Herunterladen eines Torrents oder Magnet-Links in Maglev: ungültige Links, Tracker-Fehler und hängende Peers._

Meldungen, die beim Hinzufügen eines Magnet-Links oder einer `.torrent`-Datei oder während eines Torrents erscheinen können.

Siehe auch: [Torrents und Magnet-Links](/maglev/docs/guides/torrents) · [Geschwindigkeit, Warteschlange und Teilen](/maglev/docs/guides/speed-and-seeding)

## Meldungen

### Dieser Link ist kein gültiger Torrent

Der Magnet-Link oder die `.torrent`-Datei ist unvollständig oder unlesbar.

**Was du tun kannst:** Kopiere den vollständigen Magnet-Link oder lade die `.torrent`-Datei erneut herunter.

Code: INVALID_SOURCE

### Diese Datei konnte nicht gelesen werden

Die `.torrent`-Datei konnte nicht geöffnet oder ausgewertet werden.

**Was du tun kannst:** Lade die `.torrent`-Datei erneut herunter und teile sie mit Maglev oder öffne sie darin.

Code: FILE_UNREADABLE

### Schon in deiner Liste

Dieser Torrent ist schon in Übertragungen.

**Was du tun kannst:** Öffne ihn in Übertragungen, statt ihn erneut hinzuzufügen.

Code: DUPLICATE

### Kein Peer hat mit der Dateiliste geantwortet

Maglev hat darauf gewartet, dass jemand, der diesen Torrent teilt, seine Dateiliste sendet, und niemand hat geantwortet.

**Was du tun kannst:** Lass ihn ein paar Minuten laufen, prüfe dein Netzwerk oder VPN, oder versuche einen Torrent mit mehr Peers.

Code: METADATA_TIMEOUT

### Tracker-Problem

Ein Tracker hat nicht geantwortet oder einen Fehler zurückgegeben.

**Was du tun kannst:** Torrents finden Peers trotzdem über andere Tracker oder DHT. Details findest du im Tab **Tracker**.

Code: TRACKER

### Dateien fehlen

Die heruntergeladenen Dateien wurden außerhalb von Maglev verschoben, umbenannt oder gelöscht.

**Was du tun kannst:** Tippe auf **Erneut prüfen**, wenn du sie zurückverschoben hast, oder entferne den Torrent.

Code: FILES_MISSING
