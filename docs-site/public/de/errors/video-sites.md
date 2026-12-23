# Fehlermeldungen der Videoseiten

_Hilfe bei Fehlern, wenn Maglev Videoseiten liest oder von ihnen herunterlädt: nicht unterstützte Links, Anmeldehinweise, Ratenlimits und gesperrte Videos._

Finde die Meldung, die Maglev beim Prüfen oder Herunterladen eines Videolinks angezeigt hat.

Siehe auch: [Videos und Audio](/maglev/docs/guides/video-and-audio) · [Für Videos mit Kontopflicht anmelden](/maglev/docs/guides/sign-in)

## Meldungen

### Kein Video hier, das Maglev lesen kann. Öffne es im Browser von Maglev, um das Video zu finden.

Der Videoleser von Maglev hat auf diesem Link kein unterstütztes Video erkannt.

**Was du tun kannst:** Öffne den Link im Tab **Browser** von Maglev, spiele das Video ab und prüfe **Videos finden**.

Code: SITE_NOT_SUPPORTED

### Diese Seite zeigt dieses Video nur angemeldeten Leuten.

Die Seite verbirgt dieses Video hinter einer Kontoprüfung.

**Was du tun kannst:** Melde dich unter **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden** an und versuche es dann erneut. Private Tabs senden keine Konto-Cookies.

Code: SITE_NEEDS_LOGIN

### Dieses Video konnte nicht gelesen werden. Versuche es erneut.

Maglev konnte die Videodetails von dieser Seite nicht zu Ende lesen.

**Was du tun kannst:** Tippe auf **Erneut versuchen**. Wenn es weiter fehlschlägt, führe **Einstellungen → Videoseiten → Jetzt aktualisieren** aus.

Code: SITE_FAILED

### In diesem Beitrag ist kein Video. Öffne ihn im Browser von Maglev, um ihn zu sehen.

Dieser Link führt zu einem Beitrag ohne herunterladbares Video (zum Beispiel nur Text oder Bilder).

**Was du tun kannst:** Öffne die Seite im Tab **Browser** von Maglev, um zu sehen, was darauf ist.

Code: SITE_NO_VIDEO

### Die Seite bietet es in einer Form an, die Maglev noch nicht speichern kann. Öffne es im Browser von Maglev und suche nach einer anderen Kopie.

Die Seite bot nur Videoformate an, die Maglev gerade nicht speichern kann.

**Was du tun kannst:** Aktualisiere die Video-Unterstützung unter **Einstellungen → Videoseiten**, oder öffne die Seite im Tab **Browser** von Maglev.

Code: SITE_NO_FORMAT

### Videoseiten sind in dieser Version nicht verfügbar.

Die Unterstützung für Videoseiten fehlt in dieser Version von Maglev oder ist deaktiviert.

**Was du tun kannst:** Installiere eine offizielle Release-APK von [Maglev installieren](/maglev/docs/start/install).

Code: VIDEO_SITES_UNAVAILABLE

### Die Video-Unterstützung läuft noch in der Version, die mit der App kam, und Seiten lehnen sie ab. Maglev holt die neue über Wi-Fi von selbst, oder tippe auf Jetzt aktualisieren.

Der mitgelieferte Videoleser ist älter als das, was die Seite gerade verlangt.

**Was du tun kannst:** Verbinde dich mit Wi-Fi und lass Maglev automatisch aktualisieren, oder tippe unter **Einstellungen → Videoseiten** auf **Jetzt aktualisieren**.

Code: VIDEO_SITES_OUTDATED

### Diese Seite sendet das Video in kleinen Stücken. Öffne es im Browser von Maglev, spiele es ab und tippe dann in Videos finden auf das Video.

Diese Seite liefert das Video in kleinen Stream-Teilen statt als eine direkte Datei.

**Was du tun kannst:** Öffne die Seite im Tab **Browser** von Maglev, drücke auf Wiedergabe und tippe dann in **Videos finden** auf das Video.

Code: SITE_STREAM_ONLY

### Die Seite sperrt dieses Video, daher kann Maglev es nicht speichern.

Das Video nutzt DRM-Schutz und kann daher nicht gespeichert werden.

**Was du tun kannst:** Maglev umgeht DRM-Schutz nicht.

Code: SITE_PROTECTED

### Vielleicht ist es privat, entfernt oder an deinem Ort gesperrt.

Das Video ist vielleicht privat, gelöscht oder in deiner Region gesperrt.

**Was du tun kannst:** Öffne den Link in einem Browser, um zu prüfen, ob es noch öffentlich und verfügbar ist.

Code: SITE_UNAVAILABLE

### Versuche es erneut, wenn es erschienen ist.

Dieses Video oder diese Premiere hat noch nicht begonnen.

**Was du tun kannst:** Warte, bis es veröffentlicht ist, und versuche es dann erneut.

Code: SITE_UPCOMING

### Maglev kann es speichern, sobald der Stream beendet ist.

Dies ist ein laufender Live-Stream.

**Was du tun kannst:** Warte, bis der Stream endet, und versuche es dann erneut.

Code: STREAM_LIVE

### Sie ist leer, oder jedes Video darin ist privat oder entfernt.

Die Wiedergabeliste enthält keine öffentlichen Videos, die Maglev lesen kann.

**Was du tun kannst:** Prüfe in einem Browser, ob die Wiedergabeliste öffentlich ist und Videos enthält.

Code: PLAYLIST_EMPTY

### Die Seite hat nicht rechtzeitig geantwortet. Versuche es erneut.

Die Webseite hat zu lange für die Antwort gebraucht.

**Was du tun kannst:** Prüfe deine Internetverbindung und tippe auf **Erneut versuchen**.

Code: READ_TIMEOUT

### Maglev liest keine Videos von Adressen in deinem eigenen Netzwerk.

Maglev ruft keine Videoseiten von Adressen in deinem Heimnetz ab.

**Was du tun kannst:** Nutze einen öffentlichen Internet-Link, oder öffne lokale Adressen bei Bedarf direkt.

Code: LAN_ADDRESS

### Snapchat funktioniert gerade nicht. Maglev aktualisiert seinen Videoleser von selbst, versuche es also später erneut.

Snapchat hat seine Seite geändert, und der Leser kann sie gerade nicht lesen.

**Was du tun kannst:** Warte auf das automatische Update der Video-Unterstützung von Maglev und versuche es dann später erneut.

Code: SITE_SNAPCHAT_DOWN

### Snapchat-Storys und -Profile können nicht gespeichert werden.

Snapchat-Storys und -Profile werden nicht unterstützt.

**Was du tun kannst:** Versuche stattdessen einen direkten Spotlight-Videolink.

Code: SITE_SNAPCHAT_STORY

### Dein Konto kann dieses Video nicht ansehen. Vielleicht ist es nur für Mitglieder oder privat.

Dein angemeldetes Konto hat keine Berechtigung, dieses Video anzusehen.

**Was du tun kannst:** Bestätige in einem Browser, dass dein Konto es ansehen kann.

Code: SITE_SIGN_IN_REFUSED

### YouTube hat dieses Video auch mit deinem Konto blockiert. Eine erneute Anmeldung hilft nicht. Versuche es später erneut.

Die Seite hat die Anfrage auch mit angemeldetem Konto blockiert.

**Was du tun kannst:** Versuche ein anderes Netzwerk oder schalte dein VPN aus und versuche es dann erneut.

Code: SITE_BLOCKED_WITH_SIGN_IN

### YouTube begrenzt dein Konto oder deine Verbindung für bis zu einer Stunde. Versuche es später erneut.

Die Seite hat Anfragen von deinem Konto oder Netzwerk vorübergehend gedrosselt.

**Was du tun kannst:** Warte eine Weile, bevor du es erneut versuchst, oder schalte dein VPN aus.

Code: SITE_RATE_LIMITED

### Schalte das private Surfen aus, um dein Konto zu nutzen. Auf diesem Handy meldet es dich dabei auch von jeder Seite im Browser von Maglev ab.

Private Tabs senden oder speichern nie Konto-Cookies.

**Was du tun kannst:** Nutze einen normalen Tab oder **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden**.

Code: SIGN_IN_PRIVATE

### Der Browser von Maglev kann seine Anmeldung auf diesem Handy nicht weitergeben.

Maglev konnte die Anmeldung für diese Seite in seinem eingebauten Browser nicht abschließen.

**Was du tun kannst:** Importiere eine Cookies-Datei unter **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden**, aber nur, wenn du der Quelle vertraust.

Code: SIGN_IN_BROWSER_UNSUPPORTED

### Diese Seite zeigt dieses Video nur angemeldeten Leuten.

Für diese Seite wurde keine gespeicherte Anmeldung gefunden.

**Was du tun kannst:** Melde dich unter **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden** an.

Code: SIGN_IN_MISSING

### Maglev kann die importierte Cookies-Datei nicht mehr öffnen.

Die gewählte Cookies-Datei konnte nicht gelesen werden.

**Was du tun kannst:** Wähle eine gültige Cookies-Datei `.txt` und versuche es erneut.

Code: SIGN_IN_FILE_UNREADABLE

### Maglev konnte dein Konto gerade nicht nutzen. Versuche es erneut.

Die Konto-Anmeldung ist gerade nicht verfügbar.

**Was du tun kannst:** Starte Maglev neu oder prüfe, ob es ein App-Update gibt.

Code: SIGN_IN_UNAVAILABLE

### Verbinde dich mit dem Internet und versuche es dann erneut.

Maglev konnte die Seite über deine aktuelle Verbindung nicht erreichen.

**Was du tun kannst:** Prüfe dein Wi-Fi, deine mobilen Daten oder dein VPN und tippe auf **Erneut versuchen**.

Code: NETWORK

### YouTube braucht einen Teil von Maglev, der auf diesem Handy nicht läuft. Eine Neuinstallation von Maglev kann helfen.

Der Helfer, der die Seite dieser Website lesen soll, ist unerwartet stehen geblieben.

**Was du tun kannst:** Versuche es erneut und aktualisiere die Video-Unterstützung unter **Einstellungen → Videoseiten**.

Code: SITE_JS_ENGINE_FAILED

### Diese Seite lässt Maglev diese Seite gerade nicht lesen. Öffne sie stattdessen im Browser von Maglev.

Code: SITE_BLOCKS_READER
