# Maglev-Änderungsprotokoll und Versionshinweise

_Versionshinweise für jede Version von Maglev unter Android, gruppiert in Stable-, Beta- und Early-Builds, mit Änderungen, Korrekturen und Download-Details._

Was sich in jeder Maglev-Version geändert hat, neueste zuerst.

## Versionshinweise

### Stable

1.7 1.6 1.5 1.4 1.3 1.2 1.1.3 1.1.2 1.1.1 1.1 1.0

### 1.7Versionshinweise

#### 1.7 · Was ist neu

- **Zur Warteschlange hinzufügen:** Füge Links, Torrents und Videos jetzt hinzu und starte sie später alle auf einmal aus Übertragungen.
- **Gespeicherte Ordner:** Behalte die Ordner, die du am meisten nutzt, und wähle einen, wann immer du einen Download hinzufügst.
- **Teile:** Wähle, in wie viele Teile ein Download aufgeteilt wird, und sieh, ob das dein Standard oder nur für diesen Download gilt.
- **Kopierter Link:** Kopiere einen Link irgendwo, öffne Übertragungen und lade ihn mit einem Tippen herunter.
- **Fertige Dateien:** Tippe auf einen fertigen Torrent, um seine Dateien zu öffnen; eine Datei mit nichtssagendem Namen wird nach ihrer Seite benannt; du wählst, wie viele Zeilen Torrent-Namen belegen.
- **Files-Button:** Im Browser zeigt ein Files-Button, den du verschieben oder verstecken kannst, die Videos und Dateien einer Seite.
- **Statistiken:** Sieh, wie viele mobile Daten Boost verbraucht hat.
- **Geschwindigkeitslimit pro Download:** Setze mit demselben Regler wie in den Einstellungen ein eigenes Limit für einen Download.

#### 1.7 · Was ist geändert

- **Schneller, geschmeidiger, leichter zu bedienen:** Maglev sucht, sortiert und lädt Statistiken schneller, bleibt flüssig und verbraucht weniger Akku, während Dinge herunterladen, und funktioniert besser mit großer Schrift, TalkBack und Tastatur.
- **Maglev stoppen:** Die Download-Benachrichtigung hat einen Button Maglev stoppen, und gestoppte Downloads bleiben gestoppt.
- **Videos, die abspielen:** Maglev wählt ein Videoformat, das dein Handy abspielen kann, und sagt es, wenn eine größere Höhe es nicht tut.
- **Mehr Seiten funktionieren:** Manche Videoseiten, die Maglev vorher abgelehnt haben, laden jetzt herunter, darunter Bandcamp.
- **Besser lesbar:** Ausgewählte Chips, grüne Beschriftungen und Symbole sind in jedem Design klarer.
- **Tabs und Tickets:** Ordne Tabs neu und ändere Tickets ohne Ziehen.
- **Kürzere Einstellungen und ein Handbuch:** Einstellungen sagen dasselbe in weniger, einfacheren Wörtern, und About → Help and guides öffnet das neue Benutzerhandbuch.
- **Netzwerk:** Die Regel, nur in benannten Wi-Fi-Netzen herunterzuladen, ist entfernt, weil neuere Android-Versionen den Namen des Netzes verbergen. Nur Wi-Fi funktioniert weiter.

#### 1.7 · Was wurde behoben

- **Downloads:** Ein Download behält Namen und Fortschritt, wenn deine Verbindung abbricht oder wechselt, und setzt dort fort, wo er aufgehört hat, auch auf Servern, die nicht sagen, ob sich die Datei geändert hat, und eine in eine zu kleine SD-Karte kopierte Datei bleibt sicher auf deinem Handy, statt abgeschnitten zu werden.
- **Debrid-Links:** Ein TorBox-Download-Link funktioniert nach einem Maglev-Neustart weiter und wird sicher auf deinem Handy gespeichert.
- **Videos:** Ein erneut hinzugefügtes Video setzt dort fort, wo es aufgehört hat, und zeigt die richtige Größe.
- **Browser:** Zurück verlässt wirklich eine fehlgeschlagene Seite, private Tabs blockieren mehr Werbung, Downloadkarten bleiben über der Tastatur, und Videos von Geräten in deinem Heimnetzwerk laden herunter.
- **Instagram:** Erneut versuchen mit meinem Konto funktioniert, und Story-, Highlight- und Freigabelinks öffnen.
- **Ältere Handys:** Updates, Werbeblockierung und Videoseiten funktionieren unter Android 7, und Android 10 speichert im richtigen Ordner.
- **Sicherheit:** Links aus Feeds, Seiten und Torrents erreichen keine Geräte in deinem Heimnetzwerk, und eine kaputte Werbeblockliste oder ein kaputtes Video kann die App nicht abstürzen lassen.
- **Außerdem:** Automatische Updates installieren sich, sobald ein Torrent aufhört zu teilen, die Suche nach einem Torrent öffnet Torrent hinzufügen, ein Link, der schon in Übertragungen ist, öffnet sich statt doppelt hinzugefügt zu werden, und das Leeren des Statistik-Verlaufs zählt alte Downloads nicht mehr doppelt.

*- @confusedjpeg fand und behob die Instagram-Anmeldung im Browser: Erneut versuchen mit meinem Konto nutzt jetzt wirklich dein Konto, und Story-, Highlight- und Freigabelinks öffnen (#880, #881).
- @shamilhabeebnelli sorgte dafür, dass Webseiten Maglev nicht erreichen lassen können, Geräte in deinem Heimnetzwerk zu kontaktieren, egal wie die Adresse geschrieben ist (#742).
- @ImperialXeno meldete den hinter der Tastatur versteckten Download-Dialog (#841), bat darum, Dateien nach der Seite zu benennen, von der sie kamen (#888), und schlug vor, Torrent hinzufügen aus Suche zu öffnen und lange Dateinamen zu kürzen (#839).
- @Sunnu126 bat um einen Ausweg aus dem Hinweis „schon in Übertragungen“, der jetzt einen Button Öffnen hat (#739).
- @Modder-Linux bat um Zur Warteschlange hinzufügen, damit Links warten und später zusammen starten können (#821).*

### 1.6Versionshinweise

#### 1.6 · Was ist neu
- **Mehr Seiten:** YouTube Music, SoundCloud und viele weitere Seiten; Musikseiten öffnen unter Audio.
- **Links teilen:** Lade Google-Drive-, OneDrive- und MediaFire-Links herunter.
- **Musik:** Als Audio gespeicherte Songs bekommen Tags und Coverbild sowie Songtexte, wenn sie gefunden werden können.
- **Videos:** Von Videoseiten können Untertitel, Cover und Kapitel ins gespeicherte Video gelangen.
- **Playlists:** Eine Playlist oder ein Album von jeder Videoseite bekommt einen eigenen Ordner mit nummerierten Dateien.
- **Torrents:** Durchsuche Dateien nach Ordner in Torrent hinzufügen und im Tab Dateien, und Nach Abschluss stoppen stoppt das Teilen eines fertigen Torrents.
- **Statistiken:** Teile dein Jahr als Karte aus dem ⋮-Menü von Statistiken.
- **Außerdem:** Browser-Tab-Gruppen, Lesezeichen-Import und -Export, Ziehen zum Aktualisieren bewegt den Zug mit deinem Finger, ein Installieren-Button für APKs und ein Schalter zum Ausschalten der Vibration.

#### 1.6 · Was ist geändert
- **Übertragungen:** Eine Nachrichtenleiste ersetzt die gestapelten Banner; das Menü hat Alle pausieren, Auswählen, Fertiggestellt leeren und Downloads öffnen.
- **Torrent-Seite:** Ein Aktionsblock mit jeder Aktion einmal und einfachere Infozeilen.
- **Benachrichtigungen:** Wähle Eine Zusammenfassung oder Eine pro Download in einem Blatt, mit Vorschau beider.
- **Einstellungen:** Boost zog zu Geschwindigkeit, und Limits, Teile und Stream-Stücke nutzen Regler.
- **Statistiken:** Ihre Datenschutzeinstellungen zogen ins ⋮-Menü von Statistiken.
- **Verlauf:** Ein Abschnitt pro Tag, einklappbar, mit vollen Datumsangaben.
- **Nur Wi-Fi:** Bei neuen Installationen aus.
- **Außerdem:** About ist in Help, Community und Legal gruppiert, YouTube zeigt Titel und Kanal sofort, jeder Jetzt prüfen-Button prüft nur seine eigene Liste, und Seeding mit geschlossener App weckt das Handy seltener.

#### 1.6 · Was wurde behoben
- Ältere Handys: Die 32-Bit-App schließt nicht mehr beim Start unter Android 7 bis 10, und untere Buttons unter Android 8.1 sitzen über der Navigationsleiste.
- Speicher: Freier Speicher wird erneut geprüft, sodass Downloads, die passen, nicht mehr abgelehnt werden, und in einen Ordner auf einer SD-Karte gespeicherte Dateien öffnen und teilen sich.
- YouTube: Videos, die „Konnte dieses Video nicht lesen“ zeigten, laden wieder herunter, und ein durch einen Neustart gestoppter 1080p-Download bietet Aktualisieren für einen frischen Link.
- Links: Ein abgelaufener Link bietet Neu beginnen ohne Verlust des gespeicherten Teils, kein Netz sagt jetzt „Keine Internetverbindung“, und Öffnen in der Gespeichert-Benachrichtigung funktioniert für einen eigenen Ordner.
- Browser: Seiten öffnen auf Handys, deren Systembrowser fehlt oder kaputt ist, Erneut versuchen funktioniert nach einem Fehler, getippte Dateiadressen laden herunter, und neue Tabs sitzen beim Wischen rechts.
- Instagram, TikTok und VK: Anmelden über den Browser zählt, TikTok-Downloads funktionieren, und VK-Videos werden gelesen oder sagen, warum sie es nicht können.
- yt-dlp: Ein fehlgeschlagenes Update zeigt warum, und Jetzt prüfen versucht es erneut.
- Außerdem: Der Tab Dateien wechselt flüssig, ein schneller Doppeltipp auf Starten fügt einen Download hinzu, ein doppeltes Hinzufügen hinterlässt keinen hängenden Fehler mehr, das Ändern von Verbindungen pro Torrent verlangt einen Neustart, und Automatisches Herunterladen liest Magnet-Links in mehr Feeds.

*- @gietabhi10 behob Downloads von direkten Dateilinks im Browser: Maglev sendet nicht mehr die Adresse der Datei selbst als Seite, von der sie kam, was manche Seiten ablehnten (#744).
- @shamilhabeebnelli gab Maglev eine Regel für eine Adresse im eigenen Netzwerk, sodass Link-Leser, Assistent und Statistiken Formen wie 127.1 gleich behandeln (#743).
- @Avithegod2010 ließ einfache „Hinzugefügt“-Bestätigungen sich nach etwa 10 Sekunden selbst leeren, wobei ein neuer Stapel den letzten ersetzt, statt sich zu stapeln (#666), und ließ die Prüfung der Browser-Tabs auf einem Windows-Checkout dasselbe Ergebnis geben (#665).*

### 1.5Versionshinweise

#### 1.5 · Was ist neu
- **Boost-Modus:** Link-, Video- und Torrent-Downloads nutzen Wi-Fi und mobile Daten zusammen, mit einem Tageslimit für die genutzten Daten.
- **Fotos und Musik:** Speichere Bilder von Instagram, X, Bluesky, Pinterest, Tumblr und Flickr sowie JioSaavn-Songs, -Alben und -Playlists als Audio.
- **Schnelleres Hinzufügen:** Teile einen Link und er startet sofort mit dem Download, füge viele Links ein und prüfe sie vor dem Hinzufügen, und Maglev erscheint jetzt unter Öffnen mit für Weblinks.
- **Bessere Browser-Downloads:** Videos spielen mit eingeschalteter Werbeblockierung, Player von Anime-Seiten werden gefunden, eine angetippte .torrent öffnet Torrent hinzufügen, Dateien ohne Endung bekommen eine, und Videostreams werden als MP4 gespeichert.
- **Torrents:** Peer-Verbindungen können verschlüsselt werden, Torrents aus Suchergebnissen warten nicht mehr ewig, und ein Torrent kann mit Dateien fortfahren, die schon im Ordner liegen, sogar mit solchen, die eine andere App heruntergeladen hat.
- **Statistiken:** Ein neu aufgebauter Statistik-Bildschirm, in Abschnitte aufgeteilt statt eines langen Scrollens.
- **Ruhigere Benachrichtigungen:** Eine Zusammenfassung für alle Downloads und ein Hinweis, wenn sie fertig sind, oder wähle eine Benachrichtigung pro Download.
- **Außerdem:** Maglev stoppen in Einstellungen und Übertragungen, automatische Weiterleitungen einer Seite blockieren, klarere Meldungen für fehlende Seiten und Snapchat, und Firefox-Browser listen Maglev jetzt für jede Dateiart.

#### 1.5 · Was wurde behoben
- Torrents: Ein wegen fehlendem VPN pausierter Torrent behält die bereits heruntergeladenen Teile, du kannst jede heruntergeladene Datei eines Torrents entfernen und ihn behalten, um später mehr zu wählen, und Hinweise auf der Torrent-Seite bleiben auf dem Bildschirm, wo auch immer du gescrollt hast.
- Downloads: Der Standardordner Download/Maglev fällt nicht mehr auf den App-Speicher zurück, wenn ein anderer Maglev-Build eine Datei darin hinterlassen hat; fehlt dein gewählter Ordner, zeigt der Download einen Fehler mit einem Weg zu den Speicher-Einstellungen und die Datei bleibt erhalten; das Entfernen eines Videos entfernt auch seine gespeicherten Untertitel; das Abbrechen eines pausierten Downloads löscht ihn aus der Sammelbenachrichtigung.
- Fotos: Fotobeiträge heißen in Dateinamen, Fehlern und Anmeldemeldungen nicht mehr „video“.
- Browser: Player von Anime-Seiten werden wieder auf älteren Systembrowsern gefunden, Dunkle Seiten folgt Maglevs Aussehen, reine Text- und JSON-Seiten bleiben lesbar, und Seiteneinstellungen bleibt offen, während du Schalter änderst.
- Übertragungen: Die Karte „N von N hinzugefügt“ leert sich selbst, die Restzeit wird nicht abgeschnitten, und TalkBack kehrt nach dem Schließen seines Menüs zum Mehr-Button zurück.
- Suche und Feeds: Zurücksetzen stellt auch die Sortierung wieder her, Magnets zählen Netzwerkadressen nicht mehr als Peers, und die Feeds-Chips werden nicht halbiert.
- Einstellungen: Lange Beschreibungen brechen vollständig um, das Boost-Limit wird gespeichert, wenn die Tastatur schließt, die Einstellungssuche findet Boost mode, und Updates zeigt, wann Quellen zuletzt geprüft wurden.
- Außerdem: Statistiken zählt Alben, Tracks und Songs korrekt mit einem Uhrstil, Nur-Audio-Speicherungen entfernen die Videohöhe aus ihren Namen, klarere Backup-Hinweise, kompakte Speicher-freigeben-Buttons und eine vollständige Open-Source-Lizenzliste.

*- @jawz26 fügte Always allow für blockierte Weiterleitungen hinzu, sodass eine Seite dich weiter an gewählte Orte senden kann, während ihre anderen Weiterleitungen blockiert bleiben (#584).
- @Avithegod2010 ließ TalkBack nach dem Schließen des Blatts in Übertragungen zum ⋮ Mehr-Button zurückkehren (#661).*

### 1.4Versionshinweise

#### 1.4 · Was ist neu
- Ein neuer Werbeblocker in Maglevs Browser, gebaut auf Braves Blockier-Engine (adblock-rust). Er nutzt acht volle Listen: EasyList, EasyPrivacy, uBlock Origins eigene Listen einschließlich seiner Schnellkorrekturen und HaGeZis Tracker- und Telemetrieliste. Einstellungen → Browser → Filterlisten zeigt sie und wann jede aktualisiert wurde.
- Einstellungen → Browser → Filterlisten bietet jetzt jede Liste, die uBlock Origin anbietet, in Gruppen: Werbung, Datenschutz, Schadsoftware, Ärgernisse, Mehrzweck und Regionen. Eine eingeschaltete Liste wird dann auf dein Handy geladen, und die Liste der Listen erneuert sich täglich. Ein paar nützliche Listen sind von Anfang an an (schädliche Seiten, Peter Lowes Liste, AdGuard Mobile Ads, Cookie-Hinweise, Pop-up-Overlays, „In App öffnen“-Banner und Link-Tracking), und Listen für deine Sprache oder dein Land schalten sich von selbst ein, einmal pro Sprache oder Land. Eine, die noch nicht geladen werden kann, wartet und wird erneut versucht; Jetzt aktualisieren versucht es auch.
- Der Blocker verbirgt außerdem die leeren Kästchen, die Werbung hinterlässt, und führt uBlock Origins kleine Seitenkorrekturen aus, die viele „Schalte deinen Werbeblocker aus“-Wände rückgängig machen. Schalte ihn für eine Seite im ⋮-Menü des Browsers aus.
- Der Blocker fängt jetzt mehr ab: Tracking- und Telemetrieadressen, die DNS-Blocker abdecken, blockierte Frames und Beacons sowie chatartige Verbindungen, die Seiten außerhalb normaler Anfragen öffnen.
- Eine Seite, die selbst eine Werbung oder ein Tracker ist, wird blockiert, mit einer kurzen Seite, die das sagt.
- Debrid-Dienste: Lade Torrents über dein eigenes TorBox-Konto herunter. TorBox holt den Torrent, dann speichert Maglev die Dateien auf deinem Handy. Schalte es unter Einstellungen → Debrid-Dienste ein und wähle dann beim Hinzufügen eines Torrents Direct oder Debrid. Eine Wolke auf einer Übertragung bedeutet, dass sie über TorBox kam.
- Wenn TorBox einen Torrent schon hat, sagt Torrent hinzufügen „Bereit auf TorBox“ und du kannst wählen, welche Dateien du speicherst. Wenn nicht, kannst du TorBox ihn holen lassen oder direkt herunterladen.
- AllDebrid, Real-Debrid und Offcloud funktionieren ebenfalls als Debrid-Dienste.
- Alle Debrid-Dienste sind experimentell und brauchen einen kostenpflichtigen Tarif bei dem Dienst. Kostenlose TorBox-Konten können nicht aus Apps genutzt werden, daher bietet Maglev sie dafür nicht an und lädt stattdessen direkt herunter. Dein Konto bleibt verbunden, und ein kostenpflichtiger TorBox-Tarif erlaubt Maglev, es zu nutzen. Sag uns auf GitHub, wie es läuft.
- Playlists zeigen ein Bild neben jedem Video in Videos auswählen.
- Füge deine eigene Suchmaschine für Maglevs Browser hinzu, etwa SearXNG oder Kagi, unter Einstellungen → Browser → Allgemein.
- Einstellungen → Tipps hat 18 neue Tipps für Videolinks, Tonformate, Playlists, Dateifilter, Anmeldung und mehr.
- Maglevs Browser verbirgt jetzt Pop-up-Overlays und „In App öffnen“-Banner, entfernt Tracking aus Links und bittet Seiten, deine Daten nicht zu verkaufen oder zu teilen.
- Tippe auf die Adressleiste des Browsers, um einen kopierten Link mit einem Tippen zu öffnen oder nach kopiertem Text zu suchen.
- Videostreams, die früher als .ts gespeichert wurden, werden jetzt als MP4-Dateien gespeichert, die überall abspielen und geteilt werden. Nichts wird neu kodiert, die Qualität bleibt also gleich. Ein Stream, der nicht in ein MP4 passt, wird weiterhin als .ts gespeichert, wie zuvor.

#### 1.4 · Was ist geändert
- Maglev hat jetzt einen Tab Browser. Wenn du Maglev schon nutzt, erscheint er zwischen Feeds und Einstellungen; neue Installationen bekommen Browser anstelle von Feeds. Schalte Tabs unter Einstellungen → Darstellung → Tabs ein oder aus.
- Torrent hinzufügen zeigt eine Auswahlkarte, die sagt, ob die Dateien passen, statt einer getrennten Speicherleiste.
- Die Einstellungszeile Videoseiten zeigt das Tonformat, wenn Downloads als Audio gespeichert werden.
- Blätter zeigen eine Scrollleiste nur, wenn es mehr zu scrollen gibt.
- Video-, Browser- und Playlist-Downloads nutzen jetzt mehrere Teile gleichzeitig, wie andere Link-Downloads, und der Standard sind 8 Teile (bis zu 32), sodass sie schneller fertig sind. Einstellungen → Hinzufügen und Abschließen → Video-Stream-Teile gleichzeitig legt fest, wie viele Stücke eines Videos zusammen geholt werden (3, 6, 9 oder 12). Mehr kann bei einer schnellen Verbindung schneller sein und braucht mehr Speicher.
- Maglev wechselt nicht mehr ohne Fragen den Ordner eines Torrents oder startet ihn neu. Wenn Dateien von einer früheren Installation übrig sind oder gelöscht wurden, während Maglev geschlossen war, wartet der Torrent als „Deine Entscheidung nötig“. Wähle einen Ordner, Denselben Ordner verwenden (nur wenn Dateien gelöscht wurden) oder Abbrechen. Maglev bemerkt gelöschte Dateien auch innerhalb einer Minute, während es offen ist.
- Torrents erreichen mehr Peers. uTP und IPv6 sind an, tote Adressen werden schneller verworfen, und jeder Torrent kann standardmäßig 60 Verbindungen halten. Die Karte sagt „Verbindung zu Peers · 0 von N erreichbar“ oder „Mit N Peers verbunden, warte auf Daten“.

#### 1.4 · Was wurde behoben
- Videos auf Nachrichtenseiten, die einen Werbeplayer laden, etwa BBC News, spielen mit eingeschalteter Werbeblockierung, statt ewig zu laden.
- Tracking-Parameter wie utm_source und fbclid werden aus einer getippten oder aus einer anderen App geöffneten Adresse entfernt, nicht nur aus Links, die du antippst, und Adressleiste und Verlauf zeigen die saubere Adresse.
- Eine ohne https:// getippte Seite, deren sichere Adresse ein Zertifikat für einen anderen Namen hat, öffnet über http, statt „Diese Seite konnte nicht sicher geöffnet werden“ zu zeigen. Eine mit https:// getippte Adresse lehnt ein schlechtes Zertifikat weiterhin ab.
- Cookie-Hinweise, Google-Anmelde-Pop-ups und „In App öffnen“-Banner stören weniger: AdGuards Cookie-Hinweisliste und eine neue Maglev-Fixes-Liste sind standardmäßig an (Einstellungen → Browser → Filterlisten).
- Während du in Dateien filtern bei Torrent hinzufügen tippst, bleibt Download starten über der Tastatur.
- Überspringen bei fertigen Dateien sagt jetzt, dass fertige Dateien nicht übersprungen werden können, und überspringt den Rest.
- Wenn ein Update Maglevs Prüfungen nicht besteht, sagt Einstellungen → Updates warum.
- Das Erstellen einer MP3 wirkt nicht mehr bei 90 % hängend, während die Datei fertig ist.
- Manche Dateilinks, die auf einen anderen Server wechseln, schlugen beim Download fehl; jetzt funktionieren sie.
- Ein geteilter Instagram-Beitrag ohne Video bietet an, ihn in Maglevs Browser zu öffnen.
- Die Link-Tracking-Liste schaltet sich jetzt von selbst ein: Ihr erster Download wurde abgelehnt.
- „Diese Seite konnte nicht sicher geöffnet werden“ erscheint nur, wenn die geöffnete Seite ein schlechtes Zertifikat hat, nicht wenn etwas innerhalb einer Seite es hat, und es erscheint sofort.
- Ein verstecktes Werbe-Frame kommt zurück, wenn die Seite es später auf etwas Erlaubtes zeigt.
- Jetzt aktualisieren kontaktiert den Listenkatalog nicht mehr, wenn Nur Wi-Fi oder Nur VPN es verbietet.
- Nach Hinzufügen stoppen bei einer Playlist erscheint Erneut versuchen für jedes Video, das nicht hinzugefügt wurde.

### 1.3Versionshinweise

#### 1.3 · Was ist neu
- Teile einen Videolink an Maglev und eine Karte öffnet sofort über der App, in der du warst. Tippe auf Herunterladen und es lädt im Hintergrund in deiner üblichen Qualität herunter, oder tippe auf Mehr Optionen, um zu wählen.
- Mehr Optionen öffnet Downloadoptionen: Wähle Video oder Audio, die Qualität, die Tonsprache und Tonqualität, den Dateinamen und wohin gespeichert wird. Du kannst auch die Untertitel der Seite speichern, jede Sprache als eigene Datei neben dem Video.
- Videos mit synchronisiertem Ton: Wähle jede Tonsprache, die das Video hat. Einstellungen → Videoseiten → Tonsprache startet jedes Video in seiner Originalsprache oder in der Sprache deines Handys, und die Karte sagt, welchen Ton du bekommst.
- Playlists: Ein Playlist-Link öffnet Videos auswählen, wo du die gewünschten Videos anhakt. Maglev fügt sie einzeln im Hintergrund hinzu, und du kannst das Hinzufügen jederzeit stoppen. Eine Benachrichtigung und eine Zeile in Übertragungen sagen, wie jedes Video gelaufen ist. Ein aus einer Playlist geteiltes Video bietet Ganze Playlist öffnen.
- Audio-Downloads listet jede Tondatei, die die Seite hat, nach Bitrate und mit ihrer Größe, etwa „160 kbps · Beste · 4,1 MB“. Wähle das Format: Beste Qualität (der Standard) nimmt den besten Ton und speichert Opus als getaggte .opus-Datei, AAC als .m4a und MP3, FLAC oder WAV so, wie sie sind. Original behält die Datei der Seite unverändert. Opus, M4A und MP3 speichern in diesem Format. MP3 kann Variabel oder 96 bis 320 kbps sein, mit Titel, Interpret und Cover. Der Download zeigt „MP3 wird erstellt“ mit einem Prozentwert.
- Nur Audio funktioniert jetzt auch auf Seiten, die eine Datei mit Bild und Ton zusammen liefern, etwa X, Instagram und TikTok. Maglev behält den Ton als .m4a-Datei oder erstellt eine MP3, wenn du das wählst.
- Auf Seiten, die Bild und Ton getrennt halten, etwa YouTube, kannst du jede Tondatei wählen, die die Seite anbietet. Auf YouTube ist der Standard jetzt sein Opus-Ton (bis etwa 160 kbps) statt AAC mit 128 kbps.
- 1440p und 2160p, wenn die Seite sie hat.
- Maglev kann auf fast jeder Seite nach einem Video suchen, nicht nur auf denen, die es kennt. Während es sucht, siehst du „Suche ein Video auf dieser Seite…“ mit Abbrechen, und es stoppt nach etwa 20 Sekunden. Eine Seite ohne Video bietet an, sie in Maglevs Browser zu öffnen.
- Dateien filtern: Torrent hinzufügen und der Tab Dateien eines Torrents haben ein Feld Dateien filtern, wenn der Torrent mehr als eine Datei hat. Alle und Keine wirken auf die passenden Dateien, und „Keine Dateien passen“ erscheint, wenn keine passen. Im Tab Dateien hakt Diese auswählen jeden Treffer an, sodass Zuerst, Normal, Überspringen oder Entfernen auf alle auf einmal wirken.
- Sieben weitere Seiten, die Maglev kennt: Facebook, Twitch-Clips, Streamable, Tumblr, LinkedIn, Rumble und Bilibili.
- Seiten, die nur streamen, etwa SoundCloud, können auch heruntergeladen werden. Ihr Ton wird als .m4a gespeichert oder als MP3, wenn du das wählst.
- Einstellungen → Videoseiten legt fest, was ein Videolink standardmäßig speichert, unter Speichern als: Video oder Audio, die Videoqualität (bis 2160p oder Jedes Mal fragen) und die Tonsprache. Audioqualität (Beste, bis 160, 128, 96 oder 64 kbps oder Kleinste), Audioformat und MP3-Bitrate sind die Standardwerte für die Schnellkarte, Downloadoptionen und Playlists, und du kannst sie weiterhin für jedes Video in Downloadoptionen ändern.
- Videos, die dein Konto brauchen, sagen das jetzt, und du kannst dich auf der Seite in Maglevs Browser anmelden und es erneut versuchen. Einstellungen → Videoseiten → Seiten, die dein Konto verwenden listet die Seiten, auf denen Maglev dein Konto nutzt, lässt dich eine Seite hinzufügen und jederzeit aufhören, mit oder ohne Abmelden.
- Für eine Seite, die dich in Maglevs Browser nicht anmelden lässt, kannst du eine cookies.txt-Datei von einem Computer importieren. Maglev bewahrt sie verschlüsselt auf dem Handy auf.
- Link ändern: Eine pausierte oder ladende Datei kann einen neuen Link nehmen. Öffne den Download und tippe neben Link auf Ändern, füge dann einen Link ein oder nutze Auf der Seite finden. Ist der neue Link dieselbe Datei, behält der Download seinen Fortschritt. Ist er es nicht, wählst du Alten Link behalten oder Mit diesem Link neu beginnen.
- Ein Download, der 30 Sekunden lang langsam oder festgefahren war, bietet „Langsam? Versuche einen anderen Link.“, was dasselbe Link-ändern-Blatt öffnet.
- Nach Typ sortieren: Einstellungen → Speicher → Nach Typ sortieren legt neue Downloads in einen Ordner für ihre Art, etwa Videos oder Musik. Dateien, die du schon hast, bleiben, wo sie sind, und ein für einen Download gewählter Ordner wird so genutzt, wie er ist. Bei neuen Installationen ist es an. Wenn du aktualisierst, laufen deine Downloads weiter dorthin, wo sie jetzt hingehen, bis du es einschaltest.
- Einstellungen → Browser → Datenschutz und Seitendaten → Pop-up- und Werbeauswahl aus privaten Tabs behalten: Ist es aus, gehen deine Pop-up- und Werbeauswahlen für eine Seite in einem privaten Tab zurück, wie sie waren, wenn du privates Surfen verlässt. Es ist ausgegraut, solange Privates Surfen aus ist.

#### 1.3 · Was ist geändert
- Suchergebnisse mit wenigen Seedern sagen das klar: „0 Seeder“ oder „Wenige Seeder: 1“, und die Vorschau erklärt, dass ein Torrent von seinen Seedern herunterlädt, den Leuten, die ihn teilen.
- Videogrößen, die die Seite genau angibt, werden klar gezeigt, etwa „1080p · 82 MB“. Größen, die Maglev nur schätzen kann, sind mit „~“ markiert, etwa „~82 MB“.
- Fortschrittsbalken bewegen sich weiter, während Maglev eine Seite liest, einen Link prüft oder einen Download abschließt, sodass sie nicht mehr hängend wirken. „MP3 wird erstellt“ zeigt seinen echten Prozentwert.
- Wenn der Link eines Video-Downloads abläuft, liest Maglev die Seite erneut und fährt mit derselben Qualität und demselben Namen fort. Das funktioniert jetzt auch für Videos von jeder Seite und für gestreamte Downloads, nicht nur für die Seiten, die Maglev kennt.
- Die Videoqualität zog von Einstellungen → Browser zu Einstellungen → Videoseiten und ist jetzt auch der Standard für Videolinks.
- Das ⋮-Menü eines Downloads passt zu dem eines Torrents: Ordner, Teilen, Link kopieren und Löschen oben, dann Link ändern…, Geschwindigkeitslimit und Untertitel finden.
- Aus Maglevs Browser gespeicherte Dateien und Streams werden nach dem Seitentitel benannt, statt Namen wie „master.m3u8“ oder eine Reihe zufälliger Buchstaben zu bekommen.
- About: Die Support-Maglev-Links sind aktualisiert.
- Anmeldungen in Maglevs Browser sind nicht mehr in Androids App-Backups enthalten. Vor 1.3 erstellte Backups können sie noch enthalten, also lösche, wenn du auf Seiten in Maglevs Browser angemeldet bist, das alte Backup in den Backup-Einstellungen deines Google-Kontos.
#### 1.3 · Was wurde behoben
- Eine .torrent-Datei auf dem Übertragungen-Bildschirm öffnen und eine .torrent mit Maglev aus einer anderen App öffnen führen direkt zu Torrent hinzufügen, statt zu sagen, die Datei sei kein Link.
- Das Kopieren eines fertigen Downloads in einen gewählten Ordner hinterlässt keine halb geschriebene Datei und keine zweite Kopie mit „(1)“ im Namen mehr, wenn Android Maglev während der Kopie schließt.
- Nur Wi-Fi, Nur VPN und deine anderen Download-Regeln wirken sofort auf jeden Download, auch während die Dateien eines Torrents verschoben werden.

*- @confusedjpeg fügte den Dateifilter bei Torrent hinzufügen hinzu, sodass ein Torrent mit vielen Dateien schneller auszuwählen ist (#458).*

### 1.2Versionshinweise

#### 1.2 · Was ist geändert
- Sicherere App-Updates. Jede Version trägt jetzt signierte Update-Informationen, und Maglev bietet ein Update nur an, wenn diese Signatur stimmt. Die heruntergeladene Datei muss genau dazu passen, bevor sie installiert wird.
- Wenn GitHubs API ratenbegrenzt ist, prüft Maglev stattdessen github.com, damit du weiterhin von Updates erfährst.
- Eine Version, die wir wegen eines Fehlers nicht mehr anbieten, wird nie wieder angeboten, selbst wenn Maglev sie schon gefunden oder heruntergeladen hat. Eine heruntergeladene Kopie wird gelöscht, und ein altes Update wird nie installiert.
- Wenn das Android deines Handys zu alt für die neueste Version ist, sagt Maglev das und bietet die neueste Version an, die darauf läuft, statt nichts.
- Bevor ein Update herunterlädt, prüft Maglev, ob genug freier Speicher dafür da ist.
- Ein Update-Download, der auf halbem Weg stoppt, etwa wenn Wi-Fi abbricht, setzt dort fort, wo er aufgehört hat, und beginnt nur neu, wenn sich die Datei auf GitHub geändert hat.
- Klarere Update-Meldungen: warum ein Update auf diesem Handy nicht installiert werden kann, wann Android es blockiert hat und wann die Update-Informationen nicht geprüft werden konnten.
- Wenn die Update-Informationen nicht geprüft werden können, hat Einstellungen → Updates „GitHub ohne die Update-Signatur prüfen“. Maglev prüft die Datei trotzdem vor der Installation, und du bestätigst die Installation.
- Untertitel: Das Blatt für ein einzelnes Video ist einfacher. Der Stift öffnet einen Bearbeitungsmodus mit eigener Suche, und Liste und Download-Leiste treten zurück, während du tippst. Das getippte Jahr, etwa „(2026)“, bleibt im Namen.
- Untertitel: Jedes Release ist eine Zeile, die jede Quelle auflistet, die es hat. Schlägt ein Download von einer Quelle fehl, versucht Maglev die nächste.
- Untertitel: Eine Zeile, deren Release-Name zu deinem Video passt, ist mit „Passt wahrscheinlich“ markiert.
- Untertitel: Während die Suche läuft, siehst du eine Statuszeile und Platzhalterzeilen, und eine leere Suche sagt „Keine Ergebnisse“, statt eine Download-Leiste zu hinterlassen, die nichts tut.
- About: Eine Zeile „Support Maglev“ listet die Wege, die App zu unterstützen. Die Website- und Debug-Protokoll-Zeilen sind ordentlicher.

#### 1.2 · Was wurde behoben
- YouTube-Videos mit synchronisiertem Ton behalten jetzt die Original-Tonspur, für Video und für Nur Audio, statt manchmal eine Synchronisation zu wählen.
- Untertitel: Zeilen für eine andere Sprache erscheinen nicht mehr wegen eines Sprach-Tags am Ende ihres Namens, und Subtitle Cats ursprüngliche englische Dateien werden gefunden.
- Untertitel: Zurück schließt zuerst die Liste „Andere“, bevor es das Blatt schließt.

### 1.1.3Versionshinweise

#### 1.1.3 · Was ist neu
- Untertitel: Das Blatt hat ein Namensfeld, sodass du ändern kannst, wonach Maglev sucht. Während die Suche läuft, zeigt eine ausgegraute Download-Leiste, wie viele Quellen gefragt wurden („n von N Quellen gefragt“), und sagt dann „Wähle einen Untertitel“.

#### 1.1.3 · Was ist geändert
- Die Untertitel-Suche ist schneller. Die Antwort einer Quelle hielt früher die ganze App auf, und jetzt antwortet jede Quelle in etwa 1,5 Sekunden.

#### 1.1.3 · Was wurde behoben
- Alle pausieren hält jetzt Downloads an, die eine VPN-Regel oder ein Zeitplan pausiert hat, und ein fertiger Torrent, der auf Seeding wartet, bleibt pausiert, statt wieder zu starten.
- Eine Hintergrundprüfung macht ein gerade getipptes Pausieren nicht mehr rückgängig.
- Schnelles Tippen auf Pausieren und Fortsetzen endet mit dem letzten Tippen.
- Manche Seiten binden einen Stream-Link an die Identität deines Browsers (seinen User-Agent) und lehnten den Download ab. Maglev holt den Stream jetzt mit demselben User-Agent, den die Seite nutzte, sodass diese herunterladen.
- Untertitel-Blatt: Download bleibt über der Tastatur, während du umbenennst, und der Stift springt nicht mehr, wenn das Namensfeld öffnet.

*- @confusedjpeg behob Alle pausieren, sodass es Torrents hält, die eine VPN-Regel oder ein Zeitplan pausiert hat (#290), verhinderte, dass ein Hintergrund-Tick ein Pausieren rückgängig macht (#291), und ließ CI zuerst die Modelle laufen (#292).*

### 1.1.2Versionshinweise

#### 1.1.2 · Was ist neu
- Suche → Sortieren und filtern hat Benutzerdefinierte Größe: Gib eine beliebige kleinste und größte Größe in KB, MB, GB oder TB ein, etwa 1,5 GB bis 4 GB oder über 700 MB. Ein Chip über den Ergebnissen zeigt den Bereich, und ein Tippen auf sein × entfernt ihn. Der Regler funktioniert weiter wie zuvor.
- Einstellungen → Beobachtungen hat „Von riskanten Quellen herunterladen“, standardmäßig aus. Wenn eine neue Kopie eines beobachteten Titels nur auf einer riskanten Quelle ist, etwa The Pirate Bay, sagt die Benachrichtigung das und bietet Öffnen statt Herunterladen. Schalte den Schalter ein, um Herunterladen zurückzubekommen, mit derselben Warnung, die Suche auf dem Hinzufügen-Bildschirm zeigt.
- Maglev prüft einmal am Tag auf App-Updates, auch während es geschlossen ist. Im Modus Mir sagen bekommst du einen Hinweis; in den Download-Modi lädt das Update nur über Wi-Fi herunter und wartet auf deinen Tipp auf Installieren. Es installiert sich nie von selbst.
- Untertitel: Während die automatische Suche noch läuft, bietet die Zeile einer Übertragung Jetzt wählen. Ergebnisse erscheinen, sobald eine Quelle antwortet, und du kannst sofort eins wählen, statt bis zu zwei Minuten auf jede Quelle zu warten.

#### 1.1.2 · Was ist geändert
- Maglev aktualisiert jetzt seine eigene Video-Unterstützung (yt-dlp): Es prüft die Checksumme der Datei, testet die neue Version vor der Nutzung und geht zur vorherigen zurück, wenn die neue nicht läuft. Automatische Updates nutzen nur Wi-Fi; Jetzt aktualisieren und Jetzt prüfen dürfen mobile Daten nutzen, weil du es ausgelöst hast.
- Die Werbeblockliste und andere Listen aktualisieren sich einmal am Tag, während Maglev geschlossen ist, über Wi-Fi. Wenn sich die Werbeblockliste nicht von GitHub herunterladen lässt, versucht Maglev es noch einmal über jsDelivr, eine öffentliche Kopie derselben Datei.
- Eine Kopie von Maglev, die jemand anderes gebaut hat (ein Fork, ein Test-Build oder ein von Hand installierter F-Droid-Build), kann sich nicht selbst aktualisieren, und sagt das jetzt auf der Updates-Seite mit einem Link zu GitHub, statt täglich das Update herunterzuladen und zu scheitern.

#### 1.1.2 · Was wurde behoben
- An Maglev aus Soul Browser gesendete Downloads öffnen wieder die Teilen-Karte, bereit zum Herunterladen. Seit 1.1 schloss sich die Karte, bevor du sie sehen konntest, und davor sagte sie „Kein Link in dem, was du geteilt hast“.
- Ein Video, das in einem von einer anderen Seite eingebetteten Player läuft, häufig auf Anime- und Streaming-Seiten, lädt jetzt aus Maglevs Browser mit dem Referrer und den Cookies herunter, die der Player nutzte. Manche dieser Seiten lehnten den Download früher mit „Die Seite hat diesen Link abgelehnt“ ab. Streams, deren Teile als Bilder getarnt sind, werden ohne die Tarnung gespeichert, sodass sie abspielen.
- Wenn das Lesen eines Videos fehlschlägt, weil Maglev noch die mitgelieferte Video-Unterstützung nutzt, sagt es das und bietet Jetzt aktualisieren an, statt nur „Konnte dieses Video nicht lesen“.
- Die Zeiten, wann Listen zuletzt aktualisiert wurden, zeigen nach einer Backup-Wiederherstellung nicht mehr „vor 57 J.“.
- Untertitel-Ergebnisse, die ankommen, während du eins wählst, werden behalten, sodass die Liste nicht mehr mit „Suche läuft“ für immer abbricht.

### 1.1.1Versionshinweise

#### 1.1.1 · Was ist neu
- Suche hat eine neue Reihenfolge Beste Übereinstimmung, jetzt der Standard. Ergebnisse, die jedes getippte Wort enthalten, kommen zuerst, dann die am meisten geteilten. Ändere sie im Sortier-Blatt.
- Einstellungen → Suchquellen hat „Erwachsenenergebnisse in Alle einschließen“, angezeigt, während Erwachsenenquellen anzeigen an ist. Es ist standardmäßig aus, sodass Erwachsenenquellen und -ergebnisse nur unter dem Chip Erwachsene erscheinen.

#### 1.1.1 · Was ist geändert
- Torrents-CSV ist jetzt standardmäßig aus, weil es unpassende Ergebnisse lieferte. Schalte es unter Einstellungen → Suchquellen wieder ein.
- Wenn deine Suchreihenfolge „Am meisten geteilt“ war, wechselt sie einmal zu Beste Übereinstimmung. Wähle „Am meisten geteilt“ erneut, und es bleibt.
- Wenn etwas nicht passt, sagt Maglev, wie viel du freigeben musst: „Gib 3 MB frei, um dies herunterzuladen.“ Es ergänzt „Deine anderen Downloads nutzen den Rest.“, wenn unfertige Downloads einen Teil des Speichers belegen. Vorher konnte die Teilen-Karte „Benötigt 123 MB, 242 MB frei“ sagen und trotzdem ablehnen.
- Jeder Bildschirm beurteilt Speicher jetzt gleich. Torrent hinzufügen, Link hinzufügen, Suche und der Assistent halten denselben Speicher für dein Handy frei wie die Teilen-Karte, sodass ein Download, den sie zulassen, nicht mehr sofort als Speicher voll pausiert.
- Bei 144p und 240p nutzen YouTube-Downloads die kleine Tonspur, sodass die Datei viel kleiner ist. 360p und höher behalten die normale Spur, und Videos mit zwei Spuren bevorzugen Stereo-Ton gegenüber 5.1.

#### 1.1.1 · Was wurde behoben
- Erwachsenenergebnisse erscheinen nicht mehr in einer normalen Suche wie „dune“, wenn Erwachsenenquellen anzeigen aus ist, selbst wenn eine Quelle sie nicht als Erwachsene markiert hat. Als Filme oder Serien markierte Filme, etwa „xXx (2002)“, werden nie verborgen.
- Ein fertiger Download, dessen Datei du in einem Dateimanager gelöscht hast, zeigt nicht mehr Öffnen. Seine Seite sagt „Datei außerhalb von Maglev gelöscht“, und die Listenzeile sagt es ebenfalls, nachdem Maglev deine Dateien das nächste Mal prüft. Er bietet Erneut herunterladen, was unter demselben Namen von vorn beginnt, und Aus Liste entfernen. Wenn du die Datei wiederherstellst, sagt die Zeile wieder Fertig.
- Ein Torrent mit fehlenden Dateien zeigt nicht mehr Öffnen, Teilen und Ordner öffnen auf seiner Seite. Die Auswahlmöglichkeiten des Banners bleiben.
- Videos, die als getrennte Bild- und Tondateien kommen, werden viel schneller zusammengefügt, und der Schritt Abschließen endet nicht mehr mit „Fertig in 1 s“.
- Das Teilen eines Links, dessen Server beschäftigt ist oder nicht antwortet, sagt nicht mehr „Dies ist eine Webseite, keine Datei“. Die Karte sagt, der Server ist beschäftigt, oder „Konnte diesen Link nicht prüfen“, und bietet Erneut versuchen.
- Ein ohne den Hinzufügen-Bildschirm hinzugefügter Magnet liest nicht mehr „0 gefunden“, bevor etwas gezählt wurde, und „Tracker antworteten 0 von N“ erscheint nicht mehr, wenn Maglev es nicht sagen kann. Peer- und Seeder-Zahlen zeigen nur Zahlen, die Maglev gemessen hat.
- Wenn eine Videoseite Maglev bittet zu warten, bevor es erneut versucht, wartet Maglev so lange, wie die Seite gebeten hat.
- Ein Download, der unter einer Sekunde dauerte, zeigt „unter 1 s“ statt einer erfundenen Zeit.
- Tipps nennen die echten Bildschirme und Buttons, und der About-Bildschirm listet keine Webseiten mehr als Download-Art. Links zu Untertitelquellen zeigen auf ihre aktuellen Seiten.

### 1.1Versionshinweise

#### 1.1 · Was ist neu
- Lange Übertragungsnamen können vollständig gelesen werden. Die Seite einer Übertragung zeigt ihren ganzen Namen unter den oberen Buttons: bis zu 3 Zeilen, dann Mehr anzeigen. Wähle eine Übertragung aus, und ihr voller Name erscheint über Pausieren, Fortsetzen und Löschen.
- Einstellungen → Darstellung → Zeilen für Übertragungsnamen: Wähle 1, 2 oder 3 Zeilen auf jeder Karte in Übertragungen oder Vollständiger Name.
- Teile einen Link zu einer Datei, die Maglev nicht am Namen erkennt, etwa eine .bin- oder .csv-Datei, und Maglev fragt zuerst den Server. Ist es eine Datei, bekommst du den Download mit ihrem Namen und ihrer Größe statt der Webseiten-Karte.

#### 1.1 · Was ist geändert
- Maglev kann jetzt auch Fehlerkorrektur-Versionen wie 1.1.1 in seinem Updater anbieten, nicht nur neue Versionen wie 1.2.
- „Fertig in“ bei einem fertigen Video-Download enthält jetzt die Zeit für das Verbinden von Video und Ton.

#### 1.1 · Was wurde behoben
- Maglev über sein Symbol zu öffnen bringt nicht mehr den Hinzufügen-Bildschirm eines früher geteilten Links zurück, den du schon hinzugefügt oder geschlossen hattest.
- Die Was ist neu-Karte öffnet nicht mehr über einem gerade geteilten Link.
- Der Startbildschirm zeigt den Maglev-Zug unter Android 12 und neuer statt eines leeren Bildschirms.
- „Das wartet auf Wi-Fi.“ auf Link hinzufügen und Torrent hinzufügen erscheint und verschwindet jetzt, während Wi-Fi abbricht und zurückkommt, wenn der Bildschirm offen ist.
- Benutzerdefiniert für ein Geschwindigkeitslimit zu wählen öffnet das Feld mit hochgeklappter Tastatur.
- Bei großen Textgrößen werden Menübeschriftungen, Filterzahlen und Torrent-Statistiken nicht mehr abgeschnitten.

### 1.0Versionshinweise

#### 1.0 · Was ist neu
- Maglev 1.0: die erste stabile Version.
- Maglev lädt jetzt fast jeden Link herunter. Teile oder füge einen YouTube-, X-, Instagram- oder anderen Videolink ein, wähle eine Qualität, und Maglev speichert das Video. Videolinks sind experimentell: Manche Seiten können fehlschlagen. Wenn eine es tut, sag es uns mit Fehler melden in Einstellungen › About. Dateien, Magnet-Links und Torrents funktionieren wie zuvor.
- Halte im Browser ein Video auf YouTube, X oder Instagram lange gedrückt und wähle Dieses Video herunterladen.
- Maglev hält seine Videoseiten-Unterstützung von selbst aktuell, einmal am Tag über Wi-Fi. Sieh unter Einstellungen → Updates → Videoseiten nach.
- Tipps unter Einstellungen → Tipps: 47 kurze Tipps nach Thema. Wische zwischen ihnen oder wähle ein Thema.
- Wische die Adressleiste des Browsers nach links oder rechts, um Tabs zu wechseln.
- Ein Tippen auf die Adresse öffnet einen Vollbild-Editor mit dieser Seite, deinen Lesezeichen und letzten Seiten. Zurück verlässt ihn.
- Seiteneinstellungen über das Schloss in der Adressleiste oder das Seitenmenü: Werbung, Pop-ups und Löschen der Seitendaten an einem Ort.
- Pop-ups: Eine Karte fragt nach, bevor eine Seite eins öffnet. Blockieren merkt sich die Seite, und jede Seite kann auf Fragen, Erlauben oder Blockieren gestellt werden. Blockierte Pop-ups listet auf, was gestoppt wurde.
- Blockiere Cookies von anderen Seiten unter Einstellungen → Browser → Datenschutz und Seitendaten, und Versuche zuerst https unter Einstellungen → Browser → Erweitert.

#### 1.0 · Was ist geändert
- Das Seitenmenü ist kürzer: Zurück, Lesezeichen, Neu laden, Teilen und Vorwärts oben, dann Auf Seite suchen, Desktop-Seite, Seiteneinstellungen, Lesezeichen, Verlauf und Browser-Einstellungen. Die Textgröße steht unter Einstellungen → Browser → Allgemein.
- Browser-Einstellungen sind in Surfen, Datenschutz und Sicherheit, Downloads, Deine Seiten und Mehr gruppiert.
- Ziehen zum Neuladen folgt deinem Finger flüssig und nutzt Maglevs Farben.
- Die Symbole der Tabs Übertragungen und Suche haben neue Animationen.

#### 1.0 · Was wurde behoben
- Maglev erscheint jetzt in Firefoxs Liste der Download-Manager.
- Links, die aus mehr Browsern geteilt werden, werden gefunden, und wenn einer nicht gelesen werden kann, bietet Maglev an, die Details für einen Fehlerbericht zu kopieren.
- Ein geteilter Link öffnet die Seite, statt gesucht zu werden.
- Videos auf dieser Seite finden öffnet zuerst die Seite, und ausgewählter Text auf dunklen Seiten ist lesbar.
- Downloads von Servern, die die ganze Datei in einer Teilantwort senden, werden jetzt fertig.
- Ein Link- oder Video-Download ohne Namen zeigt nicht mehr „Torrent“ in seiner Benachrichtigung.

### Beta

0.33 0.32 0.31 0.30 0.27 0.26 0.25 0.24 0.23 0.22 0.21 0.20

### 0.33Versionshinweise

#### 0.33 · Was wurde behoben
- Suchergebnisse verschwinden nicht mehr nach einer Suche, bei der manche Quellen nicht geantwortet haben. Die Quellenzeile unter der Ergebniszahl bleibt eine Zeile hoch, und die Ergebnisse erscheinen darunter.

### 0.32Versionshinweise

#### 0.32 · Was ist neu
- Lesezeichen im Browser. Wähle Lesezeichen hinzufügen im Seitenmenü, und ein Lesezeichen-Symbol in der Adressleiste zeigt, dass die Seite gespeichert ist. Lesezeichen stehen auf der Startseite eines neuen Tabs, oben in den Adressleisten-Vorschlägen und in Lesezeichen (Seitenmenü oder Einstellungen → Browser), wo du sie durchsuchen, umbenennen, entfernen und eines nach oben verschieben kannst. Backups enthalten sie, und Wiederherstellen fügt sie den vorhandenen auf deinem Handy hinzu.
- Ein neuer Tab öffnet eine Startseite mit deinen Lesezeichen, den Seiten, die du am meisten besuchst, und letzten Seiten.
- Halte ein Video auf einer Seite lange gedrückt, um es oder seinen Stream herunterzuladen.
- Ziehe eine Seite nach unten, um sie neu zu laden.
- Seitendaten dieser Seite löschen im Seitenmenü meldet dich von einer Seite ab und lässt die anderen in Ruhe.
- Privates Surfen unter Einstellungen → Browser. Maglev behält keinen Verlauf und öffnet deine Tabs nicht wieder. Wenn du den Browser verlässt, löscht es Cookies und zwischengespeicherte Seiten der besuchten Seiten. Website-Speicher und Drittanbieter-Cookies können bleiben.
- Dunkle Seiten unter Einstellungen → Browser dunkelt Seiten ab, die nur ein helles Aussehen haben, während dein Handy im dunklen Modus ist.
- Wähle in einer App einen Link aus und wähle Mit Maglev herunterladen im Textmenü. Du findest es vielleicht unter ⋮.
- Ein Tippen auf einen kopierten Weblink öffnet dasselbe Ein-Tipp-Download-Blatt wie das Teilen.
- Wenn Übertragungen leer ist, zeigt es, wie man mit Teilen einen Link aus einer anderen App sendet.
- Debug-Protokoll exportieren unter Einstellungen → About speichert ein Protokoll, das du einem Fehlerbericht anhängen kannst. Links, Cookies, Passwörter und Tracker-Schlüssel werden vorher entfernt.

#### 0.32 · Was ist geändert
- Ordner ändern auf den Hinzufügen-Bildschirmen ändert jetzt nur den Ordner für diesen Download. Dein Standardordner bleibt gleich.
- Torrent-Netzwerkoptionen wie Port, DHT und die Blockliste stehen unter Einstellungen → Netzwerk → Erweitert. Änderungen gelten, sobald du den Downloader über das Banner neu startest.
- Die Blocklisten-Zeile sagt, ob die Liste an, aus oder nicht lesbar ist.
- Downloads aus dem Browser senden die Cookies, den Referer und den Origin der Seite bei jeder Weiterleitung und Stream-Anfrage, sodass mehr Seiten sie annehmen.
- Geschwindigkeiten zeigen 3 Ziffern, sodass die Zahlen auf einer Karte stillstehen.
- In Suche kommt die Ergebniszahl zuerst, mit einer kurzen Zeile zu den Quellen darunter.
- Der Start der App ist schneller, und der Bildschirm blitzt nicht mehr zuerst grau auf.
- Die App ist kleiner.

#### 0.32 · Was wurde behoben
- Dieselbe Seite zweimal aus Verlauf zu öffnen öffnet sie jetzt wieder.
- Eine Seite, die einen Link ablehnt, sagt jetzt „Die Seite hat diesen Link abgelehnt“, statt dich zum Anmelden aufzufordern.
- Link-Downloads laufen weiter, nachdem du zwischen Wi-Fi und mobilen Daten wechselst.
- Wenn ein Server begrenzt, wie viele Teile er annimmt, behält der Download seinen Fortschritt und läuft mit weniger Teilen weiter.
- Ein Link-Download ohne Netz sagt Keine Internetverbindung statt Warten auf den Server.
- Nicht genug Speicher auf den Hinzufügen-Bildschirmen zeigt, wie viel du brauchst und wie viel für andere Downloads gehalten wird.
- Feeds: Folgen überspringen, die ich schon habe überspringt nicht mehr dieselbe Folgennummer einer anderen Serie. Eine Serie, die nur durch ein Jahr benannt ist, wie 1923, behält ihren Namen.
- Eine geteilte Webseite öffnet im Tab Browser, statt eine zweite Kopie der Tabs der App zu öffnen.
- Wenn das Neustarten des Downloaders nach einem Netzwerkwechsel fehlschlägt, versucht Maglev es erneut.
- Wischaktionen an Zeilen in Übertragungen erscheinen nicht mehr an den Rändern, während du nicht wischst.

### 0.31Versionshinweise

#### 0.31 · Was ist neu
- Untertitel für eine ganze Staffel. Sieh alle Listen als eine Zeile pro Folge, etwa S02E01 · Titel, mit ihrer Größe und was passiert ist. Tippe auf eine Folge, um ihren Untertitel zu wählen. Wenn Folgen eine klare beste Übereinstimmung haben, speichert Beste Übereinstimmung für 23 verwenden alle mit einem Tippen. Ein Treffer wird nur gespeichert, wenn Titel, Staffel, Folge und Sprache übereinstimmen; der Rest bleibt für dich.
- Wenn eine Untertitel- oder Torrent-Suche nichts findet, zeigt sie die Quellen, die du nicht eingeschaltet hast, mit einem Button, um sie einzuschalten.

#### 0.31 · Was ist geändert
- Ein fertiger Torrent, dessen Dateien sich auf dem Datenträger geändert haben, sagt Fertig · Dateien geändert, statt bei 99 % stehenzubleiben. Fortsetzen wird dafür nicht angeboten; Erneut prüfen ist der Ausweg.
- Wenn Maglev einen Download nicht fortsetzen kann, sagt die Meldung warum und bietet Öffnen an.
- Alle fortsetzen überspringt Downloads, die zuerst ein Erneut prüfen brauchen.
- Mengen auf schmalen Karten werden gekürzt, damit die Zeile passt.
- Ein Download, der noch startet, erklärt, worauf er wartet.

#### 0.31 · Was wurde behoben
- Unter Android 13 bis 15 schloss Zurück die App von jedem Bildschirm. Es geht jetzt wieder einen Bildschirm zurück.
- Dateien geändert kam nach Erneut prüfen immer wieder zurück. Androids Medienscanner und Player ändern das Datum einer Datei, ohne die Datei zu ändern; Maglev zählt jetzt nur eine Größenänderung, und ein bestandenes Erneut prüfen löscht die Warnung endgültig.
- Auf der Statistik-Seite sprang das Wählen eines früheren Tages nach einer Sekunde zu heute zurück, während etwas herunterlud.
- Die Pixel-Train-Stadt hebt das Gebäude des gewählten Tages hervor, nicht immer das von heute.

### 0.30Versionshinweise

#### 0.30 · Was ist neu
- Untertitel. Finde und speichere Untertitel für deine Videos aus 21 kostenlosen Quellen, ohne Konto. Es funktioniert, während ein Video noch herunterlädt: Maglev gleicht nach Namen ab und prüft dann, ob es genau passt, sobald die Datei fertig ist. Tippe auf den Stift, um den Namen zu ändern, nach dem es sucht. Der Untertitel wird neben dem Video gespeichert, damit Player ihn übernehmen. Ist schon einer da, wählst du Ersetzen oder Beide behalten. Wähle Sprachen und Quellen unter Einstellungen > Dinge finden > Untertitel.
- Untertitel direkt beim Hinzufügen holen. Nachdem du einen Film oder eine Folge aus Suche hinzugefügt hast, bietet die Hinzugefügt-Meldung Untertitel holen an. Füge mehrere schnell hinzu und sie teilen sich eine Meldung. Untertitel für 3 holen öffnet eine Liste, in der du die gewünschten anhakt, und jede Zeile zeigt Qualität und Größe, damit zwei Versionen desselben Films leicht zu unterscheiden sind. Die Hinzufügen-Bildschirme haben einen Schalter Untertitel für dieses Hinzufügen.
- Untertitel für neue Videos holen unter Einstellungen > Untertitel. Ist es an, bekommt jedes Video, das du hinzufügst, Untertitel in deinen Sprachen, während Maglev geöffnet ist, aus Suche, Links, Feeds oder einem geteilten Magnet. Ein knapper Treffer wird nie ohne dich gespeichert: Die Karte zeigt ein ?, bis du einen wählst.
- Die Seite jedes Downloads hat eine Untertitel-Zeile, die in Worten sagt, was passiert ist (gespeichert, knapper Treffer, noch keiner gefunden), mit dem einen passenden Button: Einen wählen, Namen bearbeiten, Ändern oder Abbrechen.
- Link-Downloads haben eine eigene Seite wie Torrents: Fortschritt, Geschwindigkeit, woher die Datei kam und wohin sie gespeichert wird. Wenn ein Link aufhört zu funktionieren, sagt die Seite warum. Füge einen neuen Link für dieselbe Datei ein und tippe auf Link aktualisieren, um dort fortzufahren, wo er aufgehört hat.
- Wähle, wie viel die Seite eines Downloads zeigt, unter Einstellungen > Darstellung > Download-Seite. Kompakt zeigt Geschwindigkeit und Restzeit. Detailliert ergänzt Mengen, Verbindungen und Zeiten. Vorschauen zeigen beides, bevor du wählst.
- Übertragungen sagt, warum ein Download angehalten wird (Nur Wi-Fi, Akku, Zeitplan, Speicher voll und mehr), mit einem Button für diese Einstellung.
- Wische eine Zeile in Übertragungen nach rechts, um sie zu pausieren oder fortzusetzen, oder nach links, um sie aus der Liste zu entfernen. Dateien bleiben erhalten. Schalte es unter Einstellungen > Darstellung aus.
- Jede Karte in Übertragungen kann ein Symbol für ihre Dateiart zeigen. Ein Torrent bekommt das Symbol seiner größten Datei. Schalte es unter Einstellungen > Darstellung aus.
- Suche hat einen Größenbereich-Regler, um Ergebnisse zu verbergen, die zu klein oder zu groß sind.
- Wische im Browser die Adressleiste nach links oder rechts, um Tabs zu wechseln, oder nach unten, um alle zu sehen. Schalte es unter Einstellungen > Browser aus.
- Backups können deine Statistiken enthalten. Hake beim Exportieren Statistiken einschließen an.
- Jede Einstellung kann mit der Einstellungssuche gefunden werden.
- Nach einem Update zeigt ein kurzes Fenster die wichtigste neue Funktion. Schalte es unter Einstellungen > Updates aus.

#### 0.30 · Was ist geändert
- Eine Karte sagt nicht mehr Wird heruntergeladen, wenn nichts ankommt. Bevor Daten eintreffen, sagt sie Verbindung zu Peers, mit der Anzahl, die es gefunden hat. Wenn Daten 5 Sekunden stoppen, sagt sie Warten auf Peers. Links sagen Verbindung zum Server und Warten auf den Server.
- Während Daten ankommen, zeigt eine Karte neben der Geschwindigkeit, wie viel fertig ist, etwa 320 MB von 2,1 GB · 2,1 MB/s.
- Wenn ein Download nicht vorankommt, erklärt seine Seite warum: gefundene und verbundene Peers, Tracker, die geantwortet haben, wie lange es versucht oder wann zuletzt Daten kamen, und einen Button Tracker erneut fragen.
- Die Hinzugefügt-Meldung nach einem Ein-Tipp-Hinzufügen sitzt über der Tab-Leiste, sodass die Ergebnisse, die du antippst, nicht springen. Der Hinzufügen-Button wird während des Hinzufügens zum Spinner und dann zu einem ✓.
- Jede Karte in Übertragungen hat eine Statuszeile, sodass alle Karten gleich hoch sind.
- Die Gruppe Downloads in den Einstellungen heißt jetzt Übertragungen, wie der Tab. Ihre erste Seite ist Hinzufügen und Abschließen.
- Der Browser blockiert mehr Tricks. Ein Download, den eine Seite von selbst startet, geht mit einem Hinweis in die Dateien-Schublade. Seiten können deinen Zurück-Verlauf nicht füllen, um dich bei sich zu halten. Bekannte Krypto-Mining-Skripte werden blockiert. Seiten öffnen über HTTPS, wenn die Seite es unterstützt, und fallen auf HTTP zurück, wenn die Seite nicht antwortet.
- Rückgängig nach dem Entfernen einer Zeile dauert so lange, wie Androids Barrierefreiheits-Zeitlimit verlangt, und nie weniger als 5 Sekunden.

#### 0.30 · Was wurde behoben
- In Suche zeigte ein Torrent, den du hinzugefügt und dann aus Übertragungen entfernt hast, weiter als hinzugefügt. Du kannst ihn jetzt wieder hinzufügen.
- Nach Herunterfahren oder nachdem Maglev sich selbst beendet hat, als Downloads fertig waren, schlug das Hinzufügen eines Torrents mit „Die Download-Engine läuft noch nicht“ fehl. Maglev startet die Engine jetzt wieder, wenn du etwas hinzufügst, fortsetzt oder änderst. Wenn es nicht geht, sagt es warum und bietet Engine starten an. Herunterfahren bleibt heruntergefahren, bis du etwas tust.
- Alle pausieren und Alle fortsetzen in der Benachrichtigung taten nichts, wenn Android Maglev im Hintergrund geschlossen hatte. Sie starten jetzt zuerst die Engine, und beide erscheinen, wenn eine Übertragung läuft und eine andere pausiert ist.
- Ein Tippen auf eine Seite im Browser konnte Pop-ups und Pop-unders öffnen. Ein Tippen öffnet jetzt nur für den angetippten Link ein neues Fenster.
- Der Schalter Übertragungsdetails in Einstellungen > Darstellung änderte nichts. Er heißt jetzt Download-Seite und wirkt.
- Auf der Seite eines Torrents berührte die Zeitzeile die Kästchen darüber.
- Die Seite eines fertigen Link-Downloads zeigte einen Bindestrich für Restzeit. Sie sagt jetzt Fertig.
- Maglev konnte nach Daten löschen beim Start scheitern, wenn Dateien einer früheren Installation noch im Download-Ordner waren.

*- @Rahul482694 ließ `npm test` auf einem frischen öffentlichen Checkout funktionieren: Die Prüfungen, die die privaten Designdokumente brauchen, werden jetzt sauber übersprungen, wenn diese Dokumente fehlen, sodass jeder die Tests vor dem Senden einer Änderung ausführen kann (#90).*

### 0.27Versionshinweise

#### 0.27 · Was ist neu
- Statistiken: Sieh, was du heruntergeladen hast, Tag für Tag. Öffne sie unter Einstellungen > App > Statistiken. Ein kleiner Zug fährt die Woche entlang; ziehe ihn, um einen Tag zu wählen. Verbrachte Zeit und Durchschnittsgeschwindigkeit zählen, während ein Download läuft, nicht nur wenn er fertig ist. Nichts verlässt dein Handy.
- Warten auf Peers aufgeben nach: Ein Torrent, der nie startet, weil niemand ihn teilt, gibt nach 10 Minuten auf, gibt seinen Platz in der Warteschlange frei und zeigt „Niemand teilt das noch“ mit Weiter versuchen. Maglev versucht es jede Stunde erneut. Ändere die Zeit oder wähle Nie unter Einstellungen > Geschwindigkeit und Teilen.
- Maglev erscheint als externer Download-Manager in Browsern auf Kiwi-Basis, und Downloads von ihnen behalten ihre Dateinamen.

#### 0.27 · Was ist geändert
- Nach einer Suche sagt die Ergebniszahl, wie viele Quellen nicht geantwortet haben. Tippe darauf, um zu sehen, welche und warum.

#### 0.27 · Was wurde behoben
- Teile pro Download funktionierten nur mit manchen Servern. Viele Seiten (alle mit nginx) bekamen in 0.26 eine Verbindung; sie bekommen jetzt alle Teile, die du eingestellt hast.
- Eine Seite, die wegen Wartung ausgefallen war, zeigte „Durch eine Bot-Prüfung blockiert“. Sie sagt jetzt „Wegen Wartung nicht erreichbar“.
- Ein in Torrent hinzufügen getippter Weblink verlangte, zweimal auf Info holen zu tippen.
- Unter Android bedeckte die Tastatur die Buttons in Blättern wie Neuer Feed.

### 0.26Versionshinweise

#### 0.26 · Was ist neu
- Große Link-Downloads gehen schneller: Eine Datei wird in 4 Teile aufgeteilt, die gleichzeitig herunterladen. Ändere das unter Einstellungen > Downloads > Teile pro Download (1, 2, 4 oder 8) oder für einen Download in seinem Blatt. Ein Server, der das nicht kann, bekommt wie zuvor eine Verbindung.
- Kostenlose E-Books von Project Gutenberg und kostenlose Hörbücher von LibriVox erscheinen jetzt in Suche. Sie sind einmal für alle eingeschaltet; schalte sie in Suchquellen aus. Eines davon hinzuzufügen öffnet den Link-Download-Bildschirm, da es einfache Dateien sind, keine Torrents.
- Vier weitere Suchquellen, aus, bis du sie in Suchquellen einschaltest: ShowRSS (TV-Serien), DistroWatch (Linux), ACG.RIP (Anime) und U3C3 (Erwachsene, verborgen, solange Erwachsene verbergen an ist).
- Jede Version auf GitHub hat eine SHA256SUMS-Datei, sodass du eine heruntergeladene APK mit `sha256sum -c` prüfen kannst.

#### 0.26 · Was ist geändert
- The Pirate Bay zeigt nur Uploader, die es als VIP oder vertrauenswürdig markiert. Schalte Nur vertrauenswürdige Uploader in Suchquellen aus, um die Uploads aller zu sehen.

#### 0.26 · Was wurde behoben
- Maglev stoppte mit „Der Verbindungsport wird bereits verwendet“, wenn eine andere App, etwa eine andere Torrent-App, Port 6881 nutzte. Es startet jetzt auf einem freien Port und sagt das in den Einstellungen. Dein gespeicherter Port wird nicht geändert.
- Zurück in Suche, Feeds oder Einstellungen schloss die App. Es geht jetzt zu Übertragungen, und Zurück auf einem inneren Bildschirm geht zum vorherigen.
- Ein pausiertes Video zeigte dasselbe Dreieck auf zwei Buttons. Abspielen hat jetzt sein eigenes Video-Symbol.
- Ein Tippen auf Einstellungen kurz nach dem Öffnen der App konnte sie schließen.

### 0.25Versionshinweise

#### 0.25 · Was ist neu
- Durchsuche deine Einstellungen. Tippe „wifi“, „dark“ oder „sd card“ oben in Einstellungen und tippe auf ein Ergebnis, um seine Seite zu öffnen. Kleine Tippfehler funktionieren auch.
- Eine neue Updates-Seite enthält App-Updates und die selbst aktualisierenden Listen, sodass About nur noch von Maglev handelt: der Stern, Fehler melden, die Webseite, die Lizenz (GPL-3.0) und die Versionshinweise für deine Version.
- Setze ein Geschwindigkeitslimit für einen Link-Download in seinem Blatt. Das Limit bleibt nach einem Neustart.
- Kopiere einen Link, öffne Maglev, und es bietet an, ihn herunterzuladen. Schalte dies unter Einstellungen > Downloads aus, wenn du nicht willst, dass Maglev die Zwischenablage liest.
- Füge einen nackten Info-Hash (40 oder 32 Zeichen) ein, um einen Torrent hinzuzufügen.
- Fehlgeschlagene Downloads versuchen es von selbst nach einer gewählten Verzögerung erneut, bis zu 3 Mal, oder immer wieder. Abgelaufene Links und voller Speicher werden nicht erneut versucht.
- Vor Galerie verbergen hält Foto- und Video-Apps davon ab, Maglevs Downloads zu listen.
- Vier weitere Akzentfarben: Violett, Blau, Bernstein und Minze.

#### 0.25 · Was ist geändert
- Sortieren und filtern in Suche hat beschriftete Abschnitte, einen Schalter zum Verbergen von Torrents, die niemand teilt, und eine Anzahl dessen, was gezeigt wird. Eine Sortierung zu wählen schließt es nicht mehr.
- Zeilen für Ergebnisnamen zogen von Darstellung zu Suchquellen.
- Einstellungen sind neu gruppiert in App, Allgemein, Dinge finden, Downloads sowie Netzwerk und Energie. Eine neue Seite Downloads enthält das Hinzufügen von Downloads, Wiederholen für Links und was nach dem Abschluss von Downloads geschieht. Geschwindigkeit & Warteschlange heißt jetzt Geschwindigkeit und Teilen.
- Pink ist jetzt ein Magenta-Pink, damit es nicht mit einem Fehler verwechselt werden kann.
- Im hellen Modus wird das Maglev-Logo in dunkler Tinte gezeichnet.
- Die Einstellungsliste zeigt nicht mehr ständig eine Scrollleiste.

#### 0.25 · Was wurde behoben
- Im hellen Modus war das Logo hellgrün auf hellem Hintergrund und schwer zu sehen.
- Die Einstellungszeile sagte „Suchanbieter“, während ihre Seite „Suchquellen“ sagte.

### 0.24Versionshinweise

#### 0.24 · Was ist neu
- Ein neuer Tab zeigt Zuletzt: die letzten 6 besuchten Seiten, neueste zuerst. Tippe auf eine, um sie zu öffnen, oder auf Alle anzeigen für den Verlauf-Bildschirm. Mit Verlauf speichern aus oder wenn noch nichts besucht wurde, sieht ein neuer Tab aus wie zuvor.

#### 0.24 · Was ist geändert
- ⋮ im Browser funktioniert, bevor eine Seite offen ist. In einem neuen Tab zeigt es Verlauf und Browser-Einstellungen; die Seitenpunkte (Auf Seite suchen, Textgröße, Desktop-Seite, Werbung und Pop-ups) erscheinen, sobald eine Seite lädt.
- Bibliotheken und Build-Werkzeuge aktualisiert.

#### 0.24 · Was wurde behoben
- Verlauf ließ sich nur über ⋮ öffnen, und ⋮ funktionierte in einem neuen Tab nicht, sodass du deinen Verlauf nicht erreichen konntest, bis eine Seite geladen hatte.

### 0.23Versionshinweise

#### 0.23 · Was ist neu
- Tabs im Browser. Tippe auf die Zahl neben ⋮, um deine Tabs zu sehen, zwischen ihnen zu wechseln, einen neuen zu öffnen oder sie zu schließen, mit Rückgängig. Deine Tabs kommen nach einem Neustart zurück.
- Halte einen Link oder ein Bild lange gedrückt, um es in einem neuen Tab oder Hintergrundtab zu öffnen, zu kopieren, zu teilen oder herunterzuladen. Halte einen Magnet-Link lange gedrückt, um den Torrent hinzuzufügen.
- Pop-ups und Weiterleitungen, die du nicht angetippt hast, warten jetzt auf dich, mit Öffnen, Blockieren und Auf dieser Seite immer erlauben. Einstellungen → Browser → Pop-ups und Weiterleitungen hat Fragen, Ohne Fragen blockieren und Erlauben.
- Auf Seite suchen und Textgröße, aus ⋮ im Browser.
- Der Browser führt einen Verlauf, den du durchsuchen kannst, aus ⋮ → Verlauf. Besuchte Seiten erscheinen, während du in die Adressleiste tippst. Lösche die letzte Stunde, heute, die letzten 7 Tage oder alles, oder schalte „Verlauf beim Schließen von Maglev löschen“ ein.
- Maglev aktualisiert sich selbst. Es prüft einmal am Tag, und Einstellungen → About hat Nach Updates suchen. Wähle, ob es nur Bescheid sagt, über Wi-Fi herunterlädt und vor der Installation fragt (der Standard) oder sich selbst installiert. Android bittet dich, das erste Update zu bestätigen. Installationen aus F-Droid, Obtainium oder einem anderen Store aktualisieren sich weiter über diesen Store.
- Die Werbeblockliste, die Suchquellen-Adressen und die Standard-Tracker erneuern sich einmal am Tag ohne App-Update, einschließlich selbst hinzugefügter Werbelisten. Einstellungen → About → Updates hat für jede Jetzt prüfen.
- Fehler melden unter Einstellungen → About öffnet ein GitHub-Issue mit deiner Maglev-Version, Android-Version und deinem Handy ausgefüllt.

#### 0.23 · Was ist geändert
- Die Leiste unten im Browser ist weg, sodass Seiten den ganzen Bildschirm nutzen. Dateien und die Anzahl der Downloads schweben über der Seite.
- Download-, Stream- und Stapel-Karten im Browser sind kleiner und passen zum dunklen Stil der App. Die Zahl der auf einer Seite blockierten Werbungen zog zu ⋮.
- Browserdaten löschen lässt dich Verlauf, Cookies und Seitendaten oder Cache wählen.
- Zeilen für Ergebnisnamen zogen von Suchanbieter zu Einstellungen → Darstellung.
- Ein Tab, den du nicht ansiehst, wird pausiert, sodass sein Video und sein Ton stoppen, bis du zurückkehrst.
- Links, die eine andere App öffnen (etwa einen Play-Store- oder Karten-Link), fragen zuerst nach und nur, wenn du sie angetippt hast.
- Ein freigegebenes Pop-up öffnet als neuer Tab. Manche Anmelde- und Zahlungs-Pop-ups erwarten, an die Seite zurückzumelden, die sie geöffnet hat, und werden vielleicht nicht fertig. Wenn eins hängt, nutze die eigene Anmeldeseite der Seite.
- Ab und zu fragt Maglev nach einem Download, ob du ihm auf GitHub einen Stern gibst. „Nicht jetzt“ wartet einen Monat, und „Nicht mehr fragen“ bedeutet nie.

#### 0.23 · Was wurde behoben
- Nachdem du einen Download aus dem Browser gestartet hattest, erschien der Hinweis „Zu Übertragungen hinzugefügt.“ mit Anzeigen nicht.
- Eine Seite konnte viele versteckte Fenster auf einmal öffnen und Maglev verlangsamen. Jetzt werden höchstens drei gleichzeitig behandelt.

### 0.22Versionshinweise

#### 0.22 · Was ist neu
- Tabs im Browser. Tippe auf die Zahl neben ⋮, um deine Tabs zu sehen, zwischen ihnen zu wechseln, einen neuen zu öffnen oder sie zu schließen. Das Schließen eines Tabs oder aller Tabs kann für ein paar Sekunden rückgängig gemacht werden. Deine Tabs kommen nach einem Neustart zurück.
- Halte einen Link oder ein Bild lange gedrückt, um es in einem neuen Tab oder Hintergrundtab zu öffnen, zu kopieren, zu teilen oder herunterzuladen. Halte einen Magnet-Link lange gedrückt, um den Torrent hinzuzufügen.
- Pop-ups und Weiterleitungen, die du nicht angetippt hast, warten jetzt auf dich. Eine Karte sagt, was die Seite öffnen will, mit Öffnen, Blockieren und Auf dieser Seite immer erlauben. Einstellungen → Browser → Pop-ups und Weiterleitungen hat Fragen, Ohne Fragen blockieren und Erlauben sowie eine Liste der Seiten, die du erlaubt hast.
- Auf Seite suchen, aus ⋮. Es zeigt, wie viele Treffer es gibt, mit hoch und runter, um zwischen ihnen zu wechseln.
- Textgröße für Webseiten, aus ⋮ oder Einstellungen → Browser, von 50 % bis 200 %.
- Maglev kann sich selbst aktualisieren. Es prüft einmal am Tag auf eine neue Version, und Einstellungen → About hat Nach Updates suchen. Wähle, ob Maglev nur Bescheid sagt, über Wi-Fi herunterlädt und vor der Installation fragt (der Standard) oder sich selbst installiert. Android bittet dich, das erste Update zu bestätigen. Wenn du Maglev aus F-Droid, Obtainium oder einem anderen Store installiert hast, aktualisiert dich dieser Store weiter.
- Fehler melden unter Einstellungen → About öffnet ein GitHub-Issue mit deiner Maglev-Version, Android-Version und deinem Handy bereits ausgefüllt.

#### 0.22 · Was ist geändert
- Zeilen für Ergebnisnamen zogen von Suchanbieter zu Einstellungen → Darstellung, als „Suchergebnisse: Namenszeilen“.
- Ein Tab, den du nicht ansiehst, wird pausiert, sodass seine Videos und Töne stoppen, bis du zurückkehrst.
- Mit Verlauf speichern aus werden offene Tabs ebenfalls nicht gespeichert. Mit „Verlauf beim Schließen von Maglev löschen“ an werden Tabs auch gelöscht.
- Links, die eine andere App öffnen (etwa einen Play-Store- oder Karten-Link), fragen jetzt zuerst nach und nur, wenn du sie angetippt hast.
- Ein freigegebenes Pop-up öffnet als neuer Tab. Manche Anmelde- und Zahlungs-Pop-ups erwarten, an die Seite zurückzumelden, die sie geöffnet hat, und werden so vielleicht nicht fertig. Wenn eins hängt, nutze die eigene Anmeldeseite der Seite.

#### 0.22 · Was wurde behoben
- Eine Seite konnte viele versteckte Fenster auf einmal öffnen und Maglev verlangsamen. Jetzt werden höchstens drei gleichzeitig behandelt und der Rest blockiert.

### 0.21Versionshinweise

#### 0.21 · Was ist neu
- Der Browser führt einen Verlauf der Seiten, die du öffnest. Öffne ihn aus ⋮ → Verlauf oder unter Einstellungen → Browser → Verlauf. Durchsuche ihn, tippe auf eine Seite, um sie wieder zu öffnen, oder entferne eine Seite oder jede Seite einer Website, mit Rückgängig.
- Während du in die Adressleiste tippst, erscheinen Seiten aus deinem Verlauf darunter. Tippe auf eine, um sie zu öffnen.
- Lösche den Verlauf für die letzte Stunde, heute, die letzten 7 Tage oder alle Zeiten.
- „Verlauf beim Schließen von Maglev löschen“ unter Einstellungen → Browser löscht den Verlauf, wenn du Maglev schließt, und noch einmal beim nächsten Start. Es ist standardmäßig aus.
- Schalte Verlauf speichern aus, um keine neuen Seiten mehr zu behalten, oder Aus Verlauf vorschlagen, um die Adressleisten-Vorschläge zu verbergen.
- Der Verlauf bleibt auf deinem Handy. Er wird nirgendwohin gesendet und ist nicht in Backups. Seiten älter als 90 Tage werden entfernt.

#### 0.21 · Was ist geändert
- Die Leiste unten im Browser ist weg, sodass Seiten den ganzen Bildschirm nutzen. Dateien und die Anzahl der Downloads schweben stattdessen über der Seite.
- Die Zahl der auf einer Seite blockierten Werbungen und Tracker steht jetzt im ⋮-Menü unter der Werbeoption.
- Das Herunterladen einer Datei oder eines Streams aus dem Browser öffnet eine kleinere Karte über der Seite statt eines Blatts über den ganzen Bildschirm.
- Hinweise wie „Zu Übertragungen hinzugefügt.“ nutzen denselben dunklen Kartenstil wie der Rest der App.
- Browserdaten löschen lässt dich wählen, was gelöscht wird: Verlauf, Cookies und Seitendaten oder Cache.

#### 0.21 · Was wurde behoben
- Nachdem du einen Download aus dem Browser gestartet hattest, erschien der Hinweis „Zu Übertragungen hinzugefügt.“ mit Anzeigen nicht.

### 0.20Versionshinweise

#### 0.20 · Was ist neu
- Suchergebnisse zeigen den vollen Torrent-Namen über zwei Zeilen, sodass du Auflösung, Codec und Release-Gruppe lesen kannst, bevor du einen hinzufügst. Wähle 1, 2 oder 3 Zeilen oder den vollen Namen unter Einstellungen → Suchquellen → Zeilen für Ergebnisnamen.
- Im Browser zeigt jede Datei, die Maglev findet, ihre Größe. Streams zeigen eine Schätzung mit „~“ markiert, und „ein Bindestrich“ bedeutet, dass die Seite es nicht sagt.
- Die Dateiliste des Browsers öffnet unter Video, wenn die Seite eins hat, nennt die Seite, von der jede Datei kam, und verbirgt winzige Dateien (tippe auf „verborgen“, um sie zu sehen).
- Entferne eine Datei oder leere die Liste, mit Rückgängig. „Erneut suchen“ bringt alles auf der Seite zurück.
- Halte eine Datei lange gedrückt, um mehrere zu wählen und sie zusammen herunterzuladen.
- Dateien, die du schon hast, zeigen „In Übertragungen“, und der Browser zeigt, wie viele herunterladen.
- Speichere einen Download in einen Unterordner, ohne zu ändern, wohin die anderen gehen.

#### 0.20 · Was ist geändert
- Die Gesamtgeschwindigkeitsleiste und der Button Alle pausieren über deinen Übertragungen sind standardmäßig verborgen. Schalte sie unter Einstellungen → Darstellung → Geschwindigkeitssummen wieder ein. Alle pausieren ist weiterhin in der Benachrichtigung.
- Die Dateiliste des Browsers zeigt jetzt nur die Dateien auf der Seite, die du gerade ansiehst. Früher behielt sie Dateien von jeder Seite, die du geöffnet hattest.
- Maglev fragt Android nicht mehr nach den Berechtigungen „über anderen Apps zeichnen“ oder Fingerabdruck. Es nutzte sie nie.

### Early builds

0.19 0.17 0.16 0.15 0.14 0.13 0.12 0.11 0.10 0.9 0.8 0.6 0.5 0.1

### 0.19Versionshinweise

#### 0.19 · Was ist neu
- Teile einen Magnet, eine .torrent-Datei oder einen Dateilink aus jeder App an Maglev. Eine kleine Karte zeigt, was es ist, und fügt es mit einem Tippen hinzu, ohne Maglev zu öffnen.
- Schalte „Ohne Fragen hinzufügen“ unter Einstellungen → Downloads ein, um die Karte zu überspringen. Eine Webseite fragt trotzdem, und öffnet Maglevs Browser, um Videos darauf zu finden.
- Öffne .torrent-Dateien aus einem Dateimanager mit Maglev.
- Auf einen Titel aufpassen: Maglev prüft alle 1, 6 oder 24 Stunden (nur Wi-Fi, außer du erlaubst mobile Daten) und sagt dir, wenn etwas Neues auftaucht. Starte eins aus Suche oder frag den Assistenten.
- Backup und Wiederherstellung in den Einstellungen: deine Einstellungen, Suchquellen, Torrents und Downloads in einer Datei. API-Schlüssel sind nie enthalten.
- Spiele ein Video ab, während es herunterlädt, von seiner Karte oder seinem Bildschirm.
- Maglev pausiert Downloads, bevor dem Handy der Speicher ausgeht (es hält 500 MB bis 1 GB frei), und setzt sie fort, wenn Speicher zurückkommt. Speicher freigeben listet fertige Downloads, die du löschen kannst.
- Assistent-Chats werden gespeichert und kommen nach einem Neustart zurück. Eine durch den Neustart abgeschnittene Antwort bietet Erneut versuchen.

#### 0.19 · Was ist geändert
- Wenn auf einem Bildschirm etwas schiefgeht, zeigt Maglev einen Fehlerbildschirm mit Neu laden, statt sich zu schließen. About → Absturzbericht kopieren kopiert, was passiert ist, nur auf deinem Handy aufbewahrt.
- „Speicher voll“ sieht bei Torrents und Link-Downloads gleich aus, mit einem Button Speicher freigeben.
- Die Größe eines Torrents zählt nur die Dateien, die du behältst, bis aufs Byte.
- Das Löschen eines Torrents und seiner Dateien zeigt die wirklich freigegebene Menge, einschließlich übersprungener Dateien.

#### 0.19 · Was wurde behoben
- Ein Link, der an Maglev geteilt wurde, während es geschlossen war, geht nicht mehr verloren.
- Ein fertiger Torrent zeigt nach einem Maglev-Neustart nicht mehr „Dateien geändert“.
- Die Leiste Pausieren, Fortsetzen und Löschen in Übertragungen hat keinen zusätzlichen Platz mehr darunter.
- Abspielen bei einem wegen Speicher pausierten Download sagt, Speicher freizugeben, nicht ihn fortzusetzen.

### 0.17Versionshinweise

#### 0.17 · Was ist neu
- Der Assistent zeigt eine kleine Zeile „Denkt nach…“, während er arbeitet, sodass du siehst, dass er nicht hängt.
- Ein Punkt am Tab Assistant sagt dir, dass eine Antwort fertig wurde, während du woanders warst.

#### 0.17 · Was ist geändert
- Der Assistent arbeitet weiter, wenn du Tabs wechselst oder die App verlässt.
- Die Schritte-Liste öffnet sich von selbst, während ein Schritt läuft, und zeigt Live-Fortschritt, etwa „Knaben hat geantwortet · 12 von 28 Quellen“.
- Jeder abgeschlossene Schritt behält sein Detail, etwa wie viele Ergebnisse zurückkamen.
- Der Assistent sucht nur nach dem Titel. Wörter wie „best“, „movie“ oder „torrents“ sind nicht mehr Teil der Suche.

#### 0.17 · Was wurde behoben
- Stoppen wirkt sofort, auch während der Assistent noch verbindet.
- Die Frage nach „prime time“ findet jetzt Primetime und zeigt nicht mehr andere Filme, die eines seiner Wörter teilen.

### 0.16Versionshinweise

#### 0.16 · Was ist neu
- Filtere die Liste in Einstellungen → Suchquellen nach Kategorie, etwa Filme, Anime oder Bücher.
- Das Symbol des Tabs Browser hat jetzt seine eigene kleine Animation, wie die anderen Tabs.

#### 0.16 · Was ist geändert
- About ist jetzt die erste Zeile unter App in den Einstellungen.
- Einstellungen zeigen ihre Scrollleiste, einen stärkeren Verlauf unten und einen Hinweis „Mehr darunter“, der bleibt, bis du einmal ans Ende gescrollt hast.
- Das Schließen eines Blatts, etwa Sortieren und filtern oder das Hinzufügen-Menü, setzt TalkBack auf den Button zurück, der es geöffnet hat.
- TalkBack sagt, was passiert ist: „Suche in 28 Quellen“, die Zahl der Ergebnisse am Ende einer Suche, „Hinzugefügt“, „Entfernt“ für eine letzte Suche und wohin ein Tab nach dem Umsortieren gezogen wurde.
- Der Suchfortschritt wird nicht mehr bei jeder Änderung der Zahl vorgelesen.
- Kategorien, Sortierung und Quellenauswahl werden als eine Einzelauswahl-Gruppe gelesen.
- Die Liste letzter Suchen und die Zeile zur schnellen Prüfung blenden sanft ein, statt aufzuspringen.
- Zahlen, die sich ändern, etwa die Suchzahl und das Upload-Alter, verschieben sich beim Aktualisieren nicht mehr.

#### 0.16 · Was wurde behoben
- Im hellen Design ist der Text auf dem GitHub-Stern-Ticket leichter zu lesen.
- Die Peer- und Tracker-Listen in den Details eines Torrents behalten beim Aktualisieren die Position von TalkBack.

### 0.15Versionshinweise

#### 0.15 · Was ist neu
- Jedes Suchergebnis zeigt mit einem Symbol, welche Art Datei es ist (Video, Musik, Buch, App, Spiel), und sagt, wie lange es her ist, dass sie hochgeladen wurde.
- Tippe auf das Suchfeld, um deine letzten Suchen zu sehen.
- Wenn eine Quelle eine schnelle Prüfung braucht, zeigt Suche eine Zeile mit einem Button Beheben, und Einstellungen → Suchquellen listet diese Quellen oben mit einem anzutippenden ?.
- Halte einen Tab gedrückt und ziehe ihn, um deine Tabs unter Einstellungen → Darstellung → Tabs neu anzuordnen.
- Ein Stern-Ticket in Einstellungen → About öffnet Maglev auf GitHub.

#### 0.15 · Was ist geändert
- Suche ist ruhiger: Vor der Suche zeigt sie nur das Feld und Kategorien, und Ergebnisse starten direkt unter einer Zeile mit Zahl und Sortierung. Um Ergebnisse einer einzelnen Quelle zu sehen, nutze Sortieren und filtern.
- Während der Suche zeigen eine Zeile und ein dünner Balken, wie viele Quellen geantwortet haben.
- Der Browser-Button in Suche ist kleiner und verschwindet, wenn Browser einen eigenen Tab hat.
- Der leere Übertragungen-Bildschirm führt mit Link hinzufügen, mit Suche und Browser darunter.
- Einstellungen zeigen beim ersten Mal einen Hinweis, dass weiter unten mehr Einstellungen sind.

#### 0.15 · Was wurde behoben
- Dunkle App-Symbol-Vorschauen wie Mono verschmelzen nicht mehr mit dem Hintergrund.

### 0.14Versionshinweise

#### 0.14 · Was ist neu
- Wähle dein App-Symbol aus 20 Designs unter Einstellungen → Darstellung → App-Symbol.
- Zeige, verberge und ordne die Tabs unter Einstellungen → Darstellung → Tabs neu. Der Browser kann jetzt einen eigenen Tab haben.
- Der Tab Feeds zeigt, wie viele neue Einträge warten.
- Tippe auf ein Suchergebnis, um seine Details zu sehen, bevor du es hinzufügst.
- „Jetzt auf mobilen Daten herunterladen“ startet einen Download, während Nur Wi-Fi an ist, und „Trotzdem fortsetzen“ startet einen neu, den deine Regeln pausiert haben.

#### 0.14 · Was ist geändert
- Einstellungen sind in App, Dinge finden, Downloads und Verbindung gruppiert. Oberfläche heißt jetzt Darstellung, Bandbreite und Torrents & Warteschlange sind eine Seite namens Geschwindigkeit & Warteschlange, und Benachrichtigungen haben eine eigene Seite.
- Fertige Torrents hören auf mobilen Daten auf zu teilen. Schalte Einstellungen → Netzwerk → Auf mobilen Daten teilen ein, um weiterzuteilen.
- Übertragungen ist eine sortierte Liste. Fertige Torrents, die noch teilen, zeigen „Fertig · Seeding“, und Fertiggestellt leeren ist im Sortiermenü.
- Meldungen wie „Hinzugefügt“ erscheinen jetzt auf jedem Bildschirm, nicht nur in Übertragungen.
- Das Speichern einer Datei aus dem Browser zeigt, in welchen Ordner sie geht, und sagt dir, wenn du auf mobilen Daten bist.
- Einstellungen nutzen einfachere Wörter.

#### 0.14 · Was wurde behoben
- Das Schließen der Qualitätsauswahl löscht nicht mehr den Link, den du hinzufügst.
- In Feeds als neu markierte Einträge bleiben markiert, bis du sie gesehen hast, und Feeds aktualisiert sich, wenn du den Tab öffnest.

### 0.13Versionshinweise

#### 0.13 · Was ist neu
- Der +-Button öffnet ein Menü: Link einfügen oder tippen, .torrent-Datei öffnen, suchen oder den Browser öffnen.
- Der Hinzufügen-Bildschirm nimmt normale Weblinks ebenso wie Torrents an. Du kannst einen Link umbenennen und wählen, wohin er speichert, bevor du ihn hinzufügst.
- Jeder Download zeigt seine Größe und seinen Fortschritt, etwa „412 MB von 1,2 GB · 34 %“.
- Ordner öffnen ist bei jedem Download in Übertragungen, und fertige Link-Downloads können wie Torrents geöffnet und geteilt werden.
- Auf mobilen Daten sagt dir der Hinzufügen-Bildschirm die Größe, bevor du startest.
- Wähle einen Schriftstil in den Einstellungen: Clean, Retro oder Mono.
- Neue Willkommensbildschirme mit einer kleinen Zug-Animation.

#### 0.13 · Was ist geändert
- Größen lesen „412 MB“ statt „412.0 MB“.
- Die Geschwindigkeit oben in Übertragungen enthält jetzt Link-Downloads.

#### 0.13 · Was wurde behoben
- Nach einer frischen Installation oder dem Löschen des App-Speichers konnte Maglev den Browser statt der Willkommensbildschirme öffnen.
- Die Download-Benachrichtigung verschwindet nicht mehr, wenn nur Link-Downloads laufen.
- Link einfügen funktioniert auf dem leeren Übertragungen-Bildschirm.

### 0.12Versionshinweise

#### 0.12 · Was ist neu
- Ein Browser-Bildschirm mit Adressleiste, Zurück und Neu laden. Seine Dateien-Schublade listet die Videos, Audios, Bilder und Dokumente einer Seite, damit du eins herunterladen kannst.
- Werbeblockierung im Browser, mit einem Schalter für Werbung auf einer Seite und einem Update-Button unter Einstellungen → Browser.
- Speichere HLS- und DASH-Streams als eine Datei, nachdem du Qualität und Audio gewählt hast.
- Folge einer Serie aus Suche, und ihre neuen Folgen erscheinen in Feeds.
- Öffnen, Teilen und Ordner öffnen auf dem Detailbildschirm eines fertigen Downloads.

#### 0.12 · Was ist geändert
- Jedes Tab-Symbol spielt eine kleine Pixelbewegung ab, wenn du es wählst.
- Tippen antwortet sofort, und Pausieren, Fortsetzen und Entfernen ändern die Zeile unmittelbar.
- Übertragungen und Suche scrollen flüssiger.
- Übertragungen aktualisiert sich nicht mehr ständig, wenn sich nichts bewegt.
- Der Assistent kann Ergebnisse nach Tonsprache und Untertiteln sortieren.

#### 0.12 · Was wurde behoben
- Eine wiederverwendete Zeile in Übertragungen zeigt nicht mehr die Restzeit eines anderen Torrents.

### 0.11Versionshinweise

#### 0.11 · Was ist neu
- Der Assistent kann neue oder beliebte Torrents nach Art und Zeitraum durchsuchen.
- Der Assistent kann dir eine Frage stellen, bevor er handelt.
- Ein Blatt „Was der Assistent kann“ listet seine Fähigkeiten.
- Links in Assistent-Antworten öffnen Übertragungen mit seinem Filter oder Suche mit seiner Anfrage.
- Wähle ein bestimmtes kostenloses OpenRouter-Modell für den Assistenten.

#### 0.11 · Was ist geändert
- Der Assistent-Chat zeigt jeden Schritt, den er tut.
- Der Assistent antwortet kürzer und sagt nichts ist erledigt, bis du es bestätigst.
- Der Assistent sagt, wenn OpenRouters kostenloses Tageslimit erreicht ist.

#### 0.11 · Was wurde behoben
- Das Textfeld des Assistenten bleibt über der Tastatur.
- Eine Suche nach einem Titel, den du schon hast, verweist auf diesen Download, statt ihn erneut hinzuzufügen.
- Der Assistent ignoriert Suchergebnisse, deren Namen versuchen, ihm Anweisungen zu geben.

### 0.10Versionshinweise

#### 0.10 · Was ist neu
- Lade jeden Weblink herunter, nicht nur Torrents, mit Pause, Fortsetzen und Wiederholen.
- Öffne einen fertigen Link-Download aus seiner Zeile in Übertragungen.
- Link-Downloads haben einen eigenen Filter in Übertragungen.
- Erlaube diesem Gerät, von Links auf deinen eigenen lokalen Netzwerkservern herunterzuladen.

#### 0.10 · Was ist geändert
- Aus anderen Apps geteilte Links warten auf einen Tippen, bevor sie hinzugefügt werden.
- Der Assistent nutzt standardmäßig OpenRouters kostenlose Modelle, und du kannst ein anderes Modell wählen.
- Der Assistent funktioniert besser mit TalkBack und großer Schrift.

#### 0.10 · Was wurde behoben
- Das Kopieren eines Downloads überschreibt nie eine Datei, die schon da ist.
- Alle pausieren pausiert jetzt auch Downloads, die deine Regeln pausiert hatten.
- Ein durch deine Netzwerkeinstellungen blockierter Link bietet einen Button Einstellungen öffnen.

### 0.9Versionshinweise

#### 0.9 · Was ist neu
- Tippe auf das Maglev-Zeichen in der Kopfzeile oder auf dem About-Bildschirm, um den Zug über den Bildschirm und zurück zu schicken, mit leichtem haptischem Feedback.

#### 0.9 · Was ist geändert
- Die Zug-Animation ist schlanker und passt besser zu kleinen Größen.

### 0.8Versionshinweise

#### 0.8 · Was ist neu
- Ein Tab Assistant, der Torrents für dich finden und hinzufügen kann. Er ist standardmäßig aus, schalte ihn also in den Einstellungen ein. Verbinde ihn mit OpenRouter-Anmeldung oder deinem eigenen Schlüssel.
- Ein neues Maglev-Zug-Logo im App-Symbol und in der App, mit dem Zug, der in der Kopfzeile von Übertragungen und während des Onboardings fährt.
- Suche hat mehr Quellen, darunter Anime-, Spiele-, Buch- und Regionalseiten.

#### 0.8 · Was ist geändert
- Die Anbieter-Einstellungen in Suche sitzen über den Listen, die sie ändern.
- Das Einstellungen-Symbol ist ein Pixel-Zahnrad.
- Die Tab-Leiste zeigt kein Ripple mehr, wenn du auf einen Tab tippst.

#### 0.8 · Was wurde behoben
- Nachdem du eine Datei in der App entfernst, erscheint der Hinweis Dateien geändert nicht mehr versehentlich.
- Symbol-Buttons zeigen beim Drücken kein quadratisches Kästchen mehr.
- Die Dateiauswahlleiste auf dem Detailbildschirm eines Torrents bricht auf zwei Zeilen um, sodass ihre Beschriftungen passen.

### 0.6Versionshinweise

#### 0.6 · Was ist neu
- Füge Tracker zu einem Torrent hinzu oder entferne sie, während er läuft.
- Speichere die .torrent-Datei eines Torrents oder teile sie.
- Datei entfernen löscht die Daten dieser Datei und lässt den Rest des Torrents weiter herunterladen.
- Torrents, die Webserver listen, können auch von diesen Servern herunterladen.
- Suche enthält EZTV für TV-Serien sowie SubsPlease und AnimeTosho für Anime.

#### 0.6 · Was ist geändert
- Private Torrents behalten ihre Tracker.

### 0.5Versionshinweise

#### 0.5 · Was ist neu
- Suche Torrents im Tab Suche, mit Kategorien, Sortierung und einer Live-Liste der Quellen.
- Ergebnisse von Quellen, die oft unsicher sind, tragen eine Warnung, und du bestätigst, bevor du eins hinzufügst.
- Setze ein Geschwindigkeitslimit für einen Torrent und verschiebe die Dateien eines Torrents in einen anderen Ordner.
- Automatisches Herunterladen neuer Einträge aus Feeds, die zu deinen Regeln passen.
- Ein fertiger Download sendet einen Hinweis, der den Torrent öffnet.
- Wähle, welche Dateien du in einem Torrent herunterlädst, mit einer Priorität für jede.
- Ein Magnet-Link zeigt die Peers, die beim Laden gefunden werden, und du kannst jetzt starten oder Dateien wählen.
- Freier Speicher wird vor dem Start eines Downloads geprüft.
- Unter Android 16 und neuer zeigt sich der Download-Fortschritt als Live-Update in der Benachrichtigung.

#### 0.5 · Was ist geändert
- Das App-Symbol ist neu, und alle Symbole nutzen einen Pixelstil.
- Pausieren und Fortsetzen reagieren sofort, und Geschwindigkeiten werden geglättet.
- Jede Datei in einem Torrent zeigt ihren eigenen Zustand.

#### 0.5 · Was wurde behoben
- Sehr langsame Geschwindigkeiten zeigen nicht mehr „undefined/s“.
- Die 0 (kein Limit) eines Zeitplans überschreibt kein echtes Limit mehr.
- Geschwindigkeitslimits halten genauer, ohne eine volle Sekunde zusätzlichen Ausbruchs.
- Suchtitel zeigen Zeichen wie & als normalen Text.

### 0.1Versionshinweise

#### 0.1 · Was ist neu
- Füge einen Torrent aus einem Magnet-Link oder einer .torrent-Datei hinzu und wähle, welche Dateien du herunterlädst.
- Der Übertragungen-Bildschirm zeigt Fortschritt und Geschwindigkeit jedes Downloads, mit Pausieren, Fortsetzen und Entfernen.
- Durchsuche deine Downloads auf dem Übertragungen-Bildschirm.
- Wähle den Ordner, in dem Downloads gespeichert werden.
- Verwalte die Warteschlange wartender Downloads.
- Sieh, wie viel freier Speicher auf dem Gerät übrig ist.
- Leichtes haptisches Feedback beim Tippen.
