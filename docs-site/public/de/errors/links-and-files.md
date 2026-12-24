# Fehlermeldungen bei Links und Dateien

_Hilfe bei Meldungen zu direkten Dateilinks, Cloud-Freigabelinks, HLS- und DASH-Streams, abgelaufenen Downloads und blockierten Serverantworten in Maglev._

Meldungen, die beim Herunterladen eines direkten Dateilinks, eines Cloud-Freigabelinks oder eines Streams erscheinen können.

Siehe auch: [Dateien, Links und Stapel](/maglev/docs/guides/files-and-links)

## Meldungen

### Der Server hat einen Fehler zurückgegeben

Die Webseite hat mit einem Fehlercode statt mit der Datei geantwortet.

**Was du tun kannst:** Versuche es später erneut, oder öffne den Link im Browser von Maglev, um zu prüfen, ob er umgezogen ist.

Code: HTTP_STATUS

### Dieser Link braucht eine Anmeldung

Der Server verlangt ein Konto oder eine Anmeldung, bevor Maglev diese Datei herunterladen darf.

**Was du tun kannst:** Öffne die Seite in deinem Browser, melde dich an und kopiere einen frischen Download-Link, wenn die Seite einen anbietet.

Code: AUTH_REQUIRED

### Die Seite hat diesen Link abgelehnt

Der Server hat die Download-Anfrage blockiert.

**Was du tun kannst:** Öffne die Seite im Browser von Maglev und starte den Download von dort.

Code: LINK_REFUSED

### Dieser Download-Link ist abgelaufen

Temporäre Download-Links funktionieren nach kurzer Zeit nicht mehr.

**Was du tun kannst:** Tippe auf **Link aktualisieren**, um einen frischen Link einzufügen, oder auf **Neu starten**, um von vorn herunterzuladen.

Code: LINK_EXPIRED

### Die Datei auf dem Server hat sich geändert

Die Datei unter diesem Link ist eine andere als die, die Maglev zu herunterladen begann.

**Was du tun kannst:** Tippe auf **Neu starten**, um die neue Kopie sauber herunterzuladen.

Code: FILE_CHANGED

### Keine Datei

Der Link hat eine Webseite statt einer herunterladbaren Datei geöffnet.

**Was du tun kannst:** Öffne ihn im Browser von Maglev, um die Datei oder das Video auf der Seite zu finden.

Code: NOT_A_FILE

### Dateiprüfung fehlgeschlagen

Die heruntergeladene Datei entsprach nicht der erwarteten Prüfsumme.

**Was du tun kannst:** Versuche, die Datei erneut herunterzuladen.

Code: CHECKSUM_MISMATCH

### Download reagiert nicht mehr

Es kamen zu lange keine Daten an, und Maglev hat die Übertragung pausiert.

**Was du tun kannst:** Prüfe deine Verbindung und tippe auf **Fortsetzen**.

Code: STALLED

### Der Link wollte dein lokales Netz erreichen

Maglev hat eine Weiterleitung blockiert, die auf ein Gerät in deinem Heimnetz zeigte.

**Was du tun kannst:** Prüfe die Quelle des Links, bevor du es erneut versuchst.

Code: LOCAL_REDIRECT

### Link blockiert

Maglev hat diese Adresse nicht geöffnet oder heruntergeladen.

**Was du tun kannst:** Prüfe, ob der Link mit `http://` oder `https://` beginnt.

Code: BLOCKED

### Dieser Freigabelink wird nicht unterstützt

Maglev kann diese Art von Cloud-Freigabelink nicht automatisch lesen.

**Was du tun kannst:** Öffne ihn im Browser von Maglev und lade die Datei direkt herunter.

Code: SHARE_UNSUPPORTED

### Dieser Freigabelink ist privat

Die Datei oder der Ordner ist nur für angemeldete Nutzer zugänglich.

**Was du tun kannst:** Stelle sicher, dass du sie ansehen darfst, oder öffne sie in einem Browser.

Code: SHARE_PRIVATE

### Zu viele Anfragen an diese Cloud-Seite

Der Cloud-Host hat Downloads von diesem Link vorübergehend gedrosselt.

**Was du tun kannst:** Warte eine Weile und tippe auf **Fortsetzen**.

Code: SHARE_RATE_LIMITED

### Geschützter Stream

Dieser Video- oder Audio-Stream nutzt DRM-Schutz und kann nicht gespeichert werden.

**Was du tun kannst:** Maglev umgeht DRM-Schutz nicht.

Code: STREAM_PROTECTED

### Stream-Format wird nicht unterstützt

Maglev kann dieses Stream-Format nicht speichern.

**Was du tun kannst:** Versuche eine andere Qualität oder öffne die Seite im Browser von Maglev.

Code: STREAM_UNSUPPORTED

### Video und Ton konnten nicht zusammengefügt werden

Beide Teile wurden heruntergeladen, aber das Zusammenfügen zu einer Datei ist fehlgeschlagen.

**Was du tun kannst:** Versuche eine andere Qualität oder gib etwas Speicherplatz frei.

Code: MUX_FAILED

### Keine App kann diese Datei öffnen

Keine installierte App auf deinem Handy ist für diesen Dateityp zuständig.

**Was du tun kannst:** Finde die Datei in deinem Dateimanager oder installiere eine App, die sie öffnet.

Code: NO_APP
