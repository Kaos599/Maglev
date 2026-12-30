# Maglev-Einstellungsreferenz

_Vollständiger Index aller 39 Einstellungsbildschirme und 245 Optionen in Maglev für Android, mit verständlichen Erklärungen und Standardwerten._

Nutze das Suchfeld oben im Tab **Settings** in Maglev, um direkt zu einer Option zu springen und sie hervorzuheben. Diese Seite listet alle 245 Optionen auf 39 Bildschirmen.

## About

| Option | Section | Notes |
|---|---|---|
| Help and guides | General | Öffnet die Maglev-Benutzeranleitung in deinem Browser. |
| Report a bug | General | Öffnet GitHubs Fehlerformular mit App-Version und Handydaten ausgefüllt. Füge nach Möglichkeit das Debug-Protokoll oder den Absturzbericht hinzu. |
| Export debug log | General | Erstellt ein Debug-Protokoll und öffnet das Teilen-Blatt, nach einer Warnung, dass es Dateinamen und Webseitenadressen enthalten kann. Nutze es, wenn du einen Fehler meldest, und teile es nur mit jemandem, dem du vertraust. |
| Built by Kaos | General | Nennt den Entwickler Kaos und öffnet den Maglev-Quellcode auf GitHub. |
| Reddit community | General | Öffnet r/MaglevDownloader, die Maglev-Community auf Reddit. |
| Support Maglev | General | Öffnet die Wege, Maglev zu unterstützen: GitHub Sponsors, Ko-fi und UPI. Nutze es, wenn du helfen willst, Maglev kostenlos und werbefrei zu halten. |
| Clear crash log | General | Löscht das gespeicherte Absturzprotokoll von diesem Handy. Es erscheint nur, wenn ein Absturzprotokoll vorhanden ist. |
| Website | General | Öffnet die Maglev-Webseite in deinem Browser. Es erscheint nur, wenn der Build eine Webseitenadresse enthält. |
| Privacy policy | General | Öffnet die Datenschutzerklärung in deinem Browser. Es erscheint nur, wenn der Build eine Adresse für die Datenschutzerklärung enthält. |
| Open-source license | General | Zeigt GPL-3.0 und öffnet die Lizenzen-Seite. |
| Source code on GitHub | General | Öffnet den Maglev-Quellcode auf GitHub. |
| Copy crash report | General | Kopiert den Absturzbericht, damit du ihn in einen Fehlerbericht einfügen kannst. Es erscheint nur, wenn ein Absturzprotokoll vorhanden ist. |
| Clear slow start notes | General | Entfernt die aufgezeichneten Notizen zu langsamen Starts. |
| Copy slow start report | General | Kopiert den Bericht zu langsamen Starts in die Zwischenablage, bereit zum Einfügen in einen Fehlerbericht. |

## Adding and finishing

| Option | Section | Notes |
|---|---|---|
| Close when done | When downloads finish | Schließt Maglev, nachdem der letzte Download fertig ist. Standard: Off. |
| Resume after restart | When downloads finish | Setzt Downloads nach einem Neustart des Handys oder einem Maglev-Update fort. Standard: On. |
| Start shared links right away | Adding downloads | Startet geteilte Magnets, Torrent-Dateien und Dateilinks sofort mit allen ihren Dateien, ohne Karte. Standard: Off. Eine Torrent-Datei aus einem Dateimanager fragt trotzdem nach den Dateien, und Webseiten zeigen weiterhin die Karte. |
| Ask about copied links | Adding downloads | Fragt, ob du einen Link in deiner Zwischenablage herunterladen willst, wenn du Maglev öffnest. Standard: On. Android zeigt einen Hinweis, wenn Maglev die Zwischenablage liest. |
| Parts per download | Link downloads | Bei einer Neuinstallation wählt Auto die Zahl der Verbindungen. Manuell sind bis zu 32 Teile möglich. Nach einem Update gilt die bisherige Auswahl bis maximal 32, ohne gespeicherte Auswahl weiterhin 8. |
| Video stream parts at once | Link downloads | Legt fest, wie viele Stücke eines Videostreams gleichzeitig geholt werden. Standard: 6. Mehr kann bei einer schnellen Verbindung schneller sein und braucht mehr Speicher. |
| Retry failed downloads | Link downloads | Legt die Wartezeit fest, bevor ein fehlgeschlagener Link-Download es von selbst erneut versucht, von 1 bis 1440 Minuten oder Off. Standard: 5 Min. Nur Downloads, die an einer schlechten Verbindung oder einem überlasteten Server fehlgeschlagen sind, versuchen es erneut. |
| Retry with no limit | Link downloads | Versucht einen fehlgeschlagenen Download mit derselben Wartezeit immer wieder, statt nach drei Versuchen aufzuhören. Standard: Off. Wird nur angezeigt, wenn Retry failed downloads nicht auf Off steht. |

## Advanced network

| Option | Section | Notes |
|---|---|---|
| Incoming port | Connection | Der Port, auf dem Maglev auf eingehende Peer-Verbindungen hört, von 1024 bis 65535. Standard: 6881. |
| UPnP | Connection | Bittet deinen Router, den eingehenden Port automatisch zu öffnen. Standard: On. |
| DHT | Connection | Findet Peers ohne Tracker über die verteilte Hash-Tabelle. Standard: On. |
| Local peer discovery | Connection | Findet Peers für denselben Torrent in deinem lokalen Netzwerk. Standard: On. |
| SOCKS5 proxy | Proxy | Leitet Peer- und Webverkehr durch einen SOCKS5-Proxy. Standard: Off. |
| Host | Proxy | Die Adresse des SOCKS5-Proxys. Standard: 127.0.0.1. |
| Port | Proxy | Der Port, auf dem der SOCKS5-Proxy lauscht. Standard: 1080. |
| Username | Proxy | Der Benutzername für einen Proxy mit Anmeldung. Standard: None. |
| Password | Proxy | Das Passwort für einen Proxy mit Anmeldung. Standard: None. |
| Encrypt peer connections | Encryption | Wählt, ob Peer-Verbindungen verschlüsselt werden, wenn möglich, immer oder nie. Standard: When possible. |
| Block bad addresses | IP blocklist | Blockiert Peers, deren Adressen auf der von dir gewählten Blocklistendatei stehen. Standard: Off. |

## Appearance

| Option | Section | Notes |
|---|---|---|
| Mode | General | Legt das Aussehen der App fest: OLED, Dim, Light oder System. Standard: OLED. Wähle System, um der dunklen oder hellen Einstellung deines Handys zu folgen. |
| Accent | General | Wählt die Hervorhebungsfarbe für Buttons, aktive Zustände und Fortschritt. Standard: Lime. |
| Font | General | Wählt den Schriftstil für die Oberfläche: Clean, Retro oder Mono. Standard: Clean. Er gilt, sobald du ihn wählst. |
| Download page look | General | Wählt, wie viel jeder Download auf der Download-Seite zeigt: Compact oder Detailed. Standard: Compact. Detailed ergänzt Mengen, Verbindungen und Zeiten. |
| Transfer name lines | General | Legt fest, wie viele Zeilen ein langer Übertragungsname auf seiner Karte nutzen darf, oder Full name, um ihn ganz zu zeigen. Standard: 2. |
| File name lines | General | Legt fest, wie viele Zeilen ein langer Datei- oder Ordnername in der Dateiliste eines Torrents nutzen darf, oder Full name, um ihn ganz zu zeigen. Standard: 2. |
| Speed totals | General | Zeigt die Gesamt-Download- und -Upload-Geschwindigkeit über deinen Übertragungen, mit Pause all. Standard: Off. |
| Tabs | General | Wählt, welche Tabs in der Leiste erscheinen und ihre Reihenfolge; Transfers und Settings werden immer gezeigt. Standard: Feeds ist verborgen. Der Tab Assistant erscheint nur, während der Assistant in den Einstellungen an ist. |
| Reorder tabs | General | Öffnet ein Blatt, in dem du Tabs nach oben oder unten verschiebst, um ihre Reihenfolge zu ändern. |
| App icon | General | Wählt das Launcher-Symbol, das Maglev auf deinem Startbildschirm nutzt. Standard: Teal. Nur Android; die Änderung erscheint, nachdem du Maglev verlässt. |
| Swipe to pause or remove | General | Erlaubt dir, einen Download nach rechts zu wischen, um ihn zu pausieren oder fortzusetzen, oder nach links, um ihn aus der Liste zu entfernen. Standard: On. Das Entfernen eines Downloads aus der Liste behält seine Dateien. |
| Vibration | General | Schaltet kurzes Brummen beim Tippen, beim Starten und beim Beenden von Downloads ein oder aus. Standard: On. Die Vibrationsbenachrichtigung wird stattdessen in den Android-Einstellungen festgelegt. |
| Show file type icons in Transfers | General | Zeigt ein Symbol für die Art der Datei bei jedem Download in Transfers. Standard: On. |

## Assistant

| Option | Section | Notes |
|---|---|---|
| Assistant | General | Fügt den Tab Assistant hinzu; ist er aus, ist der Tab verborgen und nichts wird irgendwohin gesendet. Standard: Off. |
| Tokens used | General | Die Tokens, die der Assistant auf diesem Handy gesendet und empfangen hat, mit Eingabe und Ausgabe in der zweiten Zeile. Es erscheint nur nach der ersten Nutzung. |
| Show the usage notice again | General | Bringt den Nutzungshinweis zurück, wenn du den Tab Assistant das nächste Mal öffnest. Es erscheint nur, nachdem du den Hinweis einmal akzeptiert hast. |
| Address | Provider | Die Adresse des Computers, auf dem dein eigener OpenAI-kompatibler Server läuft, etwa Ollama. Es erscheint für den Anbieter Custom, wo http auf einer privaten Adresse erlaubt ist. |
| Use another provider or paste a key | Provider | Öffnet das Anbieterformular, um einen Anbieter zu wählen, seinen API-Schlüssel einzufügen, ein Modell zu wählen und es zu testen. Der Schlüssel wird im sicheren Speicher aufbewahrt. |

## Auto-download

| Option | Section | Notes |
|---|---|---|
| Download new items automatically | General | Prüft deine Feeds im Hintergrund und fügt passende Torrents hinzu. Standard: Off. |
| Check every | General | Wie oft die Hintergrundprüfung läuft, während das automatische Herunterladen an ist. Standard: 30 Min. |
| Add rule | Rules | Öffnet den Regel-Editor, um zu wählen, welche neuen Feed-Einträge heruntergeladen werden und aus welchen Feeds. |
| Check now | Status | Führt sofort eine Feed-Prüfung aus, statt auf die nächste zu warten; der Status oben zeigt, was sie gefunden hat. |
| Open Feeds | Rules | Öffnet den Tab Feeds, wo du Feeds folgst; er ersetzt Add rule, bis du einem Feed folgst. |
| Skip episodes I already have | Rules | Fügt jede Folge einmal hinzu, auch wenn andere Qualitäten davon erscheinen; aus fügt jeden passenden Eintrag hinzu. Standard: On. |
| Start paused | Rules | Hinzugefügte Torrents warten, bis du sie fortsetzt. Standard: Off. |
| Rule is on | Rules | Ob diese Regel läuft; aus behält sie in der Liste, aber sie fügt nichts hinzu. Standard: On. |

## Backup and restore

| Option | Section | Notes |
|---|---|---|
| Export backup | General | Speichert deine Einstellungen, Lesezeichen, Listen, Torrents und Downloads in einer Backup-Datei, ohne Passwörter, API-Schlüssel oder Tokens. Mach es vor einem Handywechsel oder nachdem du alles so eingerichtet hast, wie du es magst. |
| Restore from backup | General | Öffnet eine Backup-Datei und zeigt, was sie enthält, damit du wählen kannst, was du wiederherstellst. |
| Settings | What to restore | Stellt deine Einstellungen, Browser-Einstellungen, Lesezeichen sowie deine Update- und Listenauswahlen wieder her. Es ersetzt die Einstellungen auf diesem Handy, nachdem du bestätigt hast. |
| Search sources | What to restore | Stellt deine Suchquellen und die eingeschalteten wieder her. |
| Feeds, rules and watched titles | What to restore | Stellt deine Feeds, ihre Auto-Download-Regeln und die Titel wieder her, die du beobachtest. |
| Schedule | What to restore | Stellt deine geplanten Downloads und ihre Regeln wieder her. |
| Assistant | What to restore | Stellt deine Assistent-Einstellungen wieder her. |
| Torrents | What to restore | Fügt die Torrents aus dem Backup erneut hinzu, pausiert. Dateien sind nicht im Backup, daher prüft Maglev zuerst den gespeicherten Ordner. |
| Downloads | What to restore | Fügt die Downloads aus dem Backup erneut hinzu, pausiert. Dateien sind nicht im Backup, daher prüft Maglev zuerst den gespeicherten Ordner. |
| Include stats | General | Fügt deine Download-Statistiken zum Backup hinzu, einschließlich der Namen dessen, was du heruntergeladen hast, und der Seiten, von denen es kam. Standard: Off. |
| Stats | What to restore | Stellt die in der Backup-Datei gespeicherten Statistiken wieder her. Es erscheint nur, wenn die Datei Statistiken enthält. |

## Browser

| Option | Section | Notes |
|---|---|---|
| Bookmarks | Your pages | Öffnet deine gespeicherten Seiten, wo du sie durchsuchen, umbenennen oder entfernen kannst. |
| Import bookmarks | Your pages | Fügt Lesezeichen aus einer HTML-Datei oder einem Safari-ZIP hinzu. |
| Export bookmarks | Your pages | Speichert deine Lesezeichen als HTML-Datei, die andere Browser importieren können. |
| History | Your pages | Öffnet die besuchten Seiten, nach Tag gruppiert. |
| General | Browsing | Öffnet die allgemeinen Browser-Einstellungen: Suchmaschine, Textgröße, Seiten, Links und Tabs. |
| Start page | Browsing | Öffnet die Startseiten-Einstellungen für häufig besuchte Seiten und Lesezeichen. |
| Privacy and site data | Privacy and safety | Öffnet Einstellungen für privates Surfen, Verlauf, Cookies und das Löschen von Daten. |
| Ads and pop-ups | Privacy and safety | Öffnet Werbeblockierung, Filterlisten, erlaubte Seiten und Pop-up-Einstellungen. |
| Found files and security | More | Öffnet die Schalter für gefundene Dateien und Sicherheit. |

## Browser · Ads and pop-ups

| Option | Section | Notes |
|---|---|---|
| Ad blocking | Ads | Blockiert Werbung und Tracker auf den Seiten, die du öffnest. Standard: On. Schalte es nur aus, wenn eine Seite mit eingeschalteter Blockierung nicht funktioniert. |
| Allowed sites | Ads | Seiten, auf denen die Blockierung aus ist, sodass ihre Werbung und Tracker geladen werden. Entferne eine Seite hier, um sie wieder zu blockieren. |
| Ask me | Pop-ups and redirects | Fragt mit einer Karte nach, bevor ein Pop-up öffnet; das ist der Standard. |
| Always block | Pop-ups and redirects | Blockiert Pop-ups und Weiterleitungen ohne zu fragen. |
| Always allow | Pop-ups and redirects | Lässt Pop-ups ohne zu fragen in einem neuen Tab öffnen. |
| Sites with their own setting | Pop-ups and redirects | Jede Seite, für die du Pop-up- oder Weiterleitungsregeln nur für diese Seite festgelegt hast. |
| Filter lists | Ads | Öffnet die Listen, die entscheiden, was blockiert wird, mit einem Schalter für jede. Öffne es, um eine Liste ein- oder auszuschalten oder sie zu aktualisieren. |
| Blocked pop-ups | Pop-ups and redirects | Listet die für jede Seite blockierten Pop-ups, wo du sie freigeben oder stattdessen erlauben kannst. |

## Browser · Allowed sites

| Option | Section | Notes |
|---|---|---|
| Search sites | General | Filtert die erlaubten Seiten, während du einen Teil einer Adresse tippst. |
| Blocking on this site | General | Die Seiten, auf denen Blocking on this site aus ist, sodass ihre Werbung geladen wird. Schalte es für eine Seite im ⋮-Menü der Seite aus, und entferne sie hier, um sie wieder zu blockieren. |

## Browser · Blocked pop-ups

| Option | Section | Notes |
|---|---|---|
| Search sites | General | Filtert die Liste blockierter Pop-ups nach Seite oder nach der Adresse eines blockierten Links. |

## Browser · Filter lists

| Option | Section | Notes |
|---|---|---|
| EasyList | Built in | Blockiert Werbung auf den meisten Webseiten. Standard: On. |
| uBlock Origin filters | Built in | Blockiert mehr Werbung und Pop-ups, die EasyList verpasst. Standard: On. |
| EasyPrivacy | Built in | Blockiert Tracker, die dir von Seite zu Seite folgen. Standard: On. |
| uBlock Origin privacy | Built in | Blockiert mehr Tracker, einschließlich Tracking in Links. Standard: On. |
| uBlock Origin badware | Built in | Blockiert Seiten, die für Betrug und Schadsoftware bekannt sind. Standard: On. |
| uBlock Origin unbreak | Built in | Lässt durch, was Seiten brauchen, damit sie weiter funktionieren. Standard: On. |
| uBlock Origin quick fixes | Built in | Wendet Sofort-Fixes für Seiten an, die andere Listen kaputt machen. Standard: On. |
| Adblock Warning Removal List | Built in | Entfernt die „Schalte deinen Werbeblocker aus“-Wände, die manche Seiten zeigen. Standard: On. |
| Maglev fixes | Built in | Fängt Anmelde-Pop-ups und „In App öffnen“-Banner ab, die andere Listen verpassen. Standard: On. |
| HaGeZi Pro: trackers and telemetry | Built in | Blockiert Tracking-, Telemetrie- und Werbeserver, die DNS-Blocker abfangen. Standard: Off. Schalte es ein, wenn du zusätzlich zu den eingebauten Listen mehr Abdeckung willst. |
| StevenBlack hosts | Built in | Fügt eine große Hosts-Liste von Werbe- und Schadsoftwareadressen hinzu. Standard: Off. Schalte es ein, wenn du zusätzlich zu den eingebauten Listen mehr Abdeckung willst. |
| Malware | Malware | Die Gruppe Malware der uBlock-Origin-Listen für Seiten, die Betrug, Phishing und schädliche Downloads verbreiten. |
| Multipurpose | Multipurpose | Die Gruppe Multipurpose allgemeiner Hosts-Listen, die Werbe- und Trackingserver blockieren. |
| Annoyances | Annoyances | Die Gruppe Annoyances mit Listen, die Cookie-Hinweise, soziale Widgets und Pop-up-Overlays verbergen. |
| Regions | Regions | Zeigt die Listen für Sprachen und Länder und wie viele davon an sind. |
| Add list address | Built in | Fügt deine eigene Hosts- oder Filterliste über eine https-Adresse hinzu. Nutze es für eine Liste, die dir eine Seite oder ein Freund als Link gibt. |
| Update now | General | Lädt die neueste Version jeder eingeschalteten Liste herunter. Tippe es an, wenn eine Liste veraltet wirkt oder die Blockierung etwas verpasst. |

## Browser · Found files and security

| Option | Section | Notes |
|---|---|---|
| Hide small files in Find videos | Found files | Verbirgt Video und Audio unter 1 MB und Bilder unter 50 KB in der Liste gefundener Dateien. Standard: On. |
| Name found files after the page | Found files | Benennt eine gefundene Datei nach der Seite, wenn die Seite ihr einen nichtssagenden Namen gibt. Standard: On. |
| Show Found button | Found files | Zeigt einen Found-Button über Webseiten. Halte ihn gedrückt und ziehe ihn, um ihn zu verschieben; Found ist auch immer im ⋮-Menü der Seite. Standard: On. |
| Use https when possible | Security | Versucht die sichere https-Adresse einer Seite vor der einfachen http-Adresse. Standard: On. |

## Browser · General

| Option | Section | Notes |
|---|---|---|
| DuckDuckGo | Search engine | Die Standard-Suchmaschine: Sucht mit DuckDuckGo, wenn du Wörter statt einer Adresse tippst. |
| Add search engine | Search engine | Fügt deine eigene Suchmaschine hinzu, bis zu acht, mit %s an der Stelle der Suchwörter. Nutze es für eine Maschine wie SearXNG oder Kagi, die nicht in der Liste ist. |
| Google | Search engine | Sucht mit Google, wenn du Wörter statt einer Adresse tippst. |
| Bing | Search engine | Sucht mit Bing, wenn du Wörter statt einer Adresse tippst. |
| Brave | Search engine | Sucht mit Brave, wenn du Wörter statt einer Adresse tippst. |
| Open links from other apps | Links from other apps | Macht Maglev zu deinem Standardbrowser für Links, die andere Apps öffnen. Standard: On. Schalte es aus, damit Android einen anderen Browser nutzt oder dich jedes Mal fragt. |
| Desktop site by default | Pages | Bittet Seiten standardmäßig um ihre Desktop-Version. Standard: Off. |
| Text size | Text size | Legt die Textgröße für Seiten fest, von 50% bis 200%. Standard: 100%. Erhöhe sie, wenn Text auf kleinen Seiten schwer zu lesen ist. |
| Open links in this group | Tabs | Packt einen Link, den ein Tab öffnet, in die Tab-Gruppe dieses Tabs. Standard: Off. Schalte es ein, wenn du deine Tabs in Gruppen hältst. |
| Dark pages | Pages | Dunkelt Seiten ab, die nur ein helles Aussehen haben, während Maglev dunkel ist. Standard: On. |

## Browser · Privacy and site data

| Option | Section | Notes |
|---|---|---|
| Clear browsing data | Cookies and site data | Löscht Verlauf, Cookies, Seitendaten und zwischengespeicherte Seiten, jeweils mit eigener Checkbox. Nutze es, wenn du dich von Seiten abmelden oder Speicher freigeben willst. |
| Private browsing | History | Behält keinen Verlauf und keine offenen Tabs und löscht Cookies und zwischengespeicherte Seiten, wenn du den Browser verlässt. Standard: Off. Schalte es für Surfen ein, das du nicht gespeichert haben willst. |
| Keep pop-up and ad choices from private tabs | History | Behält die Pop-up- und Werbeauswahlen aus privaten Tabs, nachdem privates Surfen endet. Standard: Off. Schalte es ein, wenn diese Auswahlen bleiben sollen. |
| Save history | History | Behält die Seiten, die du auf diesem Handy öffnest. Standard: On. |
| Suggest from history | History | Zeigt passende Seiten unter der Adressleiste, während du tippst. Standard: On. |
| Clear history when Maglev closes | History | Löscht den Verlauf, wenn Maglev schließt, und noch einmal beim nächsten Start. Standard: Off. |
| Clear history | History | Entfernt gespeicherten Verlauf für einen Zeitraum, den du wählst, von der letzten Stunde bis zu allen Zeiten. |
| Block cookies from other sites | Cookies and site data | Lehnt Cookies ab, die von anderen Seiten als der in der Adressleiste gesetzt werden. Standard: On. |
| Ask sites not to sell or share my data | Cookies and site data | Sendet das Global-Privacy-Control-Signal, das Seiten bittet, deine Daten nicht zu verkaufen oder zu teilen. Standard: On. |

## Browser · Sites with their own setting

| Option | Section | Notes |
|---|---|---|
| Block automatic redirects | General | Stoppt, dass diese Seite dich von selbst auf eine andere Seite leitet. Standard: Off. Schalte es für eine Seite ein, die dich immer wieder irgendwohin weiterleitet. |
| Add destination | General | Fügt eine Adresse hinzu, auf die diese Seite dich weiterleiten darf, auch von selbst. |
| Pop-ups | General | Wählt die Pop-ups dieser Seite: Browser-Standard, immer erlauben oder immer blockieren. Standard: Use browser default. |
| Add site | General | Öffnet die eigenen Einstellungen einer Seite, nachdem du ihre Adresse getippt hast. Nutze es, wenn eine Seite eigene Pop-up- oder Weiterleitungsregeln braucht. |
| Search sites | General | Filtert die Seitenliste, während du einen Teil einer Adresse tippst. |

## Browser · Start page

| Option | Section | Notes |
|---|---|---|
| Show often visited sites | On a blank tab | Zeigt die Seiten, die du am häufigsten öffnest, aus deinem Verlauf, in einem leeren Tab. Standard: On. |
| Show bookmarks | On a blank tab | Zeigt deine Lesezeichen als Kacheln in einem leeren Tab. Standard: On. |

## Debrid services

| Option | Section | Notes |
|---|---|---|
| Debrid services | General | Verbindet einen kostenpflichtigen Debrid-Dienst, der Torrents auf seinen Servern herunterlädt und dir die Dateien über einen Direktlink schickt. Maglev funktioniert ohne ihn genauso. |
| Use debrid | General | Zeigt eine Auswahl Direct oder Debrid, wenn du einen Torrent hinzufügst. Standard: Off. |
| TorBox | Services | Öffnet TorBoxs Blatt, um sich mit einem Code anzumelden oder einen API-Schlüssel einzufügen und zu trennen. Ein Free-Tarif kann nicht aus Apps genutzt werden, daher braucht es einen kostenpflichtigen Tarif. |
| AllDebrid | Services | Öffnet AllDebrids Blatt, um sich mit einer PIN anzumelden oder einen API-Schlüssel einzufügen und zu trennen. Es ist experimentell und braucht einen kostenpflichtigen Tarif. |
| Real-Debrid | Services | Öffnet Real-Debrids Blatt, um sich mit einem Code anzumelden oder ein API-Token einzufügen und zu trennen. Es ist experimentell und braucht einen kostenpflichtigen Tarif. |
| Offcloud | Services | Öffnet Offclouds Blatt, um einen API-Schlüssel einzufügen und zu trennen. Es ist experimentell und braucht einen kostenpflichtigen Tarif. |
| Default for new torrents | Adding torrents | Legt fest, womit Add torrent beginnt, Direct oder ein verbundener Dienst. Standard: Direct. |
| If the service doesn't have it | Adding torrents | Wählt, was passiert, wenn der Dienst einen Torrent nicht zwischengespeichert hat: fragen, dort holen oder direkt herunterladen. Standard: Ask. |
| Remove from the service after download | Adding torrents | Entfernt den Torrent aus deinem Debrid-Konto, sobald die Dateien auf deinem Handy sind, was Speicherplatz freigibt. Standard: On. |

## Languages

| Option | Section | Notes |
|---|---|---|
| Your languages | Your languages | Die Sprachen, die Maglev versucht, von der ersten zur letzten, mit Pfeilen zum Umsortieren und einem Schließen-Button zum Entfernen jeder einzelnen. Standard: Leer, der Einstellung deines Handys folgend. |
| All languages | All languages | Durchsuche jede Sprache und tippe auf eine, um sie zu deiner Liste hinzuzufügen. |

## Licenses

| Option | Section | Notes |
|---|---|---|
| Read the license | General | Öffnet den vollständigen Text der GNU General Public License v3.0, der Lizenz, die Maglev nutzt, auf GitHub. |
| Built with | General | Die Open-Source-Projekte, mit denen Maglev gebaut ist, jeweils mit ihrer Lizenz; tippe auf eines, um seine Seite zu öffnen. |

## Network

| Option | Section | Notes |
|---|---|---|
| Wi-Fi only | General | Pausiert Downloads, während du auf mobilen Daten bist. Standard: Off. |
| Share on mobile data | General | Lässt fertige Torrents auf mobilen Daten weiter hochladen; ist es aus, wartet das Teilen auf Wi-Fi. Standard: Off. |
| Only download over a VPN | General | Pausiert Downloads, während kein VPN verbunden ist. Standard: Off. |
| Advanced | General | Öffnet die erweiterten Netzwerkeinstellungen für Port, Peer-Erkennung, Proxy, Verschlüsselung und die IP-Blockliste. |

## Notifications

| Option | Section | Notes |
|---|---|---|
| Finished-download alerts | General | Öffnet Androids Einstellungen für Hinweise bei fertigem Download, wo du Ton und Banner wählst. |
| Live progress in status bar | General | Zeigt Download-Fortschritt oben auf deinem Bildschirm ab Android 16. Die Zeile öffnet Androids Einstellungen für Live-Updates für Maglev. |
| How downloads look in notifications | General | Wählt, ob Downloads eine Sammelbenachrichtigung teilen oder jede eine eigene bekommt, bis zu fünf. Standard: One summary. |
| Own notification for big downloads | General | Gibt Downloads über 1 GB eine eigene Benachrichtigung, während die Zusammenfassung genutzt wird. Standard: Off. Wird nur angezeigt, wenn Downloads eine Zusammenfassung nutzen. |

## OpenSubtitles

| Option | Section | Notes |
|---|---|---|
| Use OpenSubtitles | General | Durchsucht OpenSubtitles nach Datei-Fingerabdruck und Titel. Standard: Off, bis du einen API-Schlüssel hinzufügst. |
| Use for automatic subtitles | Today's allowance | Lässt automatische Untertitel-Suchen für neue Videos deine OpenSubtitles-Downloads nutzen, bis zu deinem Tageslimit. Standard: Off. |

## Power

| Option | Section | Notes |
|---|---|---|
| Charging only | General | Lädt nur herunter, während das Handy am Strom hängt. Standard: Off. |
| Pause below | General | Pausiert Downloads, wenn der Akku unter diesen Wert fällt. Standard: 20%. Stelle es auf Off, damit Downloads bei jedem Akkustand laufen. |

## Release notes

| Option | Section | Notes |
|---|---|---|
| Release notes | General | Die Versionshinweise für die auf deinem Handy installierte Version, eine Karte pro Überschrift. Öffne sie nach einem Update, um zu sehen, was sich geändert hat. |

## Scheduling

| Option | Section | Notes |
|---|---|---|
| Use a schedule | General | Schaltet den Zeitplan ein, sodass deine Regeln Downloads zu festen Zeiten pausieren oder verlangsamen. Standard: Off. Die Zeile darunter zeigt die aktive Regel oder wann die nächste Änderung geschieht. |
| Only download at night | General | Fügt eine Regel hinzu, die Downloads von 07:00 bis 01:00 pausiert, sodass sie nur zwischen 01:00 und 07:00 laufen. Der Button verschwindet, sobald diese Regel existiert. |
| Add rule | Rules | Öffnet eine neue Regel, in der du Tage, Zeiten und ob sie Downloads pausiert oder ihre Geschwindigkeit begrenzt wählst. Das Blatt öffnet mit Pause von 09:00 bis 17:00 an jedem Tag; ändere vor dem Speichern, was du willst. |

## Search sources

| Option | Section | Notes |
|---|---|---|
| Show adult sources | What sources to show | Listet Erwachsenenquellen unter Off, damit du sie einschalten kannst; Ausschalten schaltet alle aus und entfernt die Kategorie Adult. Standard: Off. |
| Include adult results in All | What sources to show | Mischt bei eingeschalteten Erwachsenenquellen ihre Ergebnisse auch in All; aus behält sie nur unter dem Chip Adult. Standard: Off. |
| Warn about risky sources | What sources to show | Markiert Ergebnisse von Quellen, die für gefälschte oder schädliche Uploads bekannt sind. Standard: On. |
| Clear robot-check passes | What sources to show | Vergisst die gespeicherten Roboter-Prüfungserfolge für jede Seite, sodass du erneut gefragt wirst. Es erscheint nur, nachdem du eine bestanden hast. |
| Wait for slow sources | How search behaves | Wie lange Maglev auf eine langsame Quelle wartet, bevor er sie für diese Suche aufgibt. Standard: 8 s. |
| Results per source | How search behaves | Die meisten Ergebnisse, die von jeder Quelle in einer Suche genommen werden. Standard: 50. |
| Trusted uploaders only | How search behaves | Verbirgt Pirate-Bay-Uploads gewöhnlicher Mitglieder. Standard: On. |
| Hide dead torrents | How search behaves | Lässt Ergebnisse weg, die niemand teilt. Standard: On. |
| Show sources for | Show sources for | Filtert die On- und Off-Listen auf die Quellen für eine Art Inhalt, etwa Movies oder TV. Standard: All. |
| Result name lines | Results | Wie viele Zeilen ein langer Ergebnisname in Search nutzen darf; Full name zeigt ihn ganz. Standard: 2 Zeilen. |
| Connect Jackett or Prowlarr | Your own indexer | Fügt einen Jackett- oder Prowlarr-Server, den du schon betreibst, als Torznab-Quelle hinzu, sodass du die von ihm unterstützten Tracker durchsuchen kannst, private eingeschlossen. |

## Settings

| Option | Section | Notes |
|---|---|---|
| Stop Maglev | General | Stoppt jeden Download und schließt Maglev, nachdem du bestätigt hast. Downloads bleiben gestoppt, bis du Maglev wieder öffnest. |

## Sites that use your account

| Option | Section | Notes |
|---|---|---|
| Add a site | General | Fügt eine Seite hinzu, deren Anmeldung Maglev für Downloads nutzen kann; gib eine Adresse wie youtube.com ein. |
| Use a cookies file | General | Klappt den Cookies-Datei-Import aus: Exportiere cookies.txt auf einem Computer, schicke sie auf dein Handy und importiere sie hier für Seiten, die sich im Browser von Maglev nicht anmelden lassen. Die Datei wird auf diesem Handy verschlüsselt aufbewahrt und nie gesichert. |

## Speed and sharing

| Option | Section | Notes |
|---|---|---|
| Boost mode | Boost | Nutzt Wi-Fi und mobile Daten zusammen, um Downloads zu beschleunigen. Standard: Off. Es braucht mehr Akku und mobile Daten und stoppt bei deinem Limit, beim Roaming oder wenn ein VPN an ist. |
| Mobile data limit | Boost mode | Legt fest, wie viele mobile Daten Boost mode nutzen darf, bevor er stoppt. Standard: 1 GB. Wähle zwischen 50 MB und 1 TB oder schalte das Limit auf No limit. |
| Count data used | Boost mode | Wählt, ob das Limit für mobile Daten pro Tag oder pro Monat zählt. Standard: Per day. Wird nur angezeigt, wenn ein Limit gesetzt ist. |
| Month starts on | Boost mode | Legt den Tag des Monats fest, an dem dein Tarif verlängert wird, damit die monatliche Zählung an diesem Tag zurückgesetzt wird. Standard: 1. Wird nur angezeigt, wenn das Limit pro Monat zählt. |
| Only while charging | Boost mode | Pausiert Boost mode, während das Handy nicht lädt. Standard: Off. |
| Download limit | Speed | Begrenzt die Download-Geschwindigkeit oder lässt sie auf No limit. Standard: No limit. |
| Upload limit | Speed | Begrenzt die Upload-Geschwindigkeit für das Teilen oder lässt sie auf No limit. Standard: No limit. |
| Connections per torrent | Speed | Legt fest, wie viele Peer-Verbindungen ein Torrent nutzen darf. Standard: 60. Gib eine ganze Zahl von 10 bis 500 ein. |
| Active downloads | Queue | Legt fest, wie viele Torrents gleichzeitig herunterladen; zusätzliche Torrents warten in der Warteschlange. Standard: 3. Gib eine Zahl von 1 bis 100 ein. |
| Stop a stuck torrent after | Queue | Stoppt einen Torrent, der nach dieser Zeit niemanden findet, und gibt seinen Platz in der Warteschlange frei. Standard: 10 Min. Wähle Never, um ohne Zeitlimit zu warten. |
| Sharing at once | Queue | Legt fest, wie viele fertige Torrents gleichzeitig teilen. Standard: 3. Gib eine Zahl von 1 bis 100 ein. |
| Stop when done | Queue | Stoppt einen fertigen Torrent, statt ihn zu teilen. Standard: Off. Die beiden Grenzen darunter gelten weiter für Torrents, die in ihren eigenen Optionen auf Weiteteilen gestellt sind. |
| Share until I have uploaded this many times the size | Queue | Beendet das Teilen, nachdem du das Vielfache der Torrent-Größe hochgeladen hast. Standard: ×1.5. Unlimited schaltet das Verhältnislimit aus, und 1 bedeutet eine volle Kopie. |
| Share for at most | Queue | Beendet das Teilen eines Torrents nach dieser Zeit. Standard: 6 Stunden. Unlimited schaltet das Zeitlimit aus. |

## Stats

| Option | Section | Notes |
|---|---|---|
| Stats | App | Öffnet Stats: was du nach Woche, Monat, Jahr oder insgesamt heruntergeladen hast, über Overview, Cargo, Saved, Speed, Blocker und Records. |
| Forget Stats history | App | Entfernt jeden aufgezeichneten Download, Tag und Monat aus Stats; deine heruntergeladenen Dateien bleiben. Es kann nicht rückgängig gemacht werden. |
| Year in review | App | Die Karte Year in review, angeboten vom 1. Dezember bis 31. Januar, wo du wählst, was sie zeigt, und sie teilst. Sie braucht mindestens einen fertigen Download in diesem Jahr. |
| Share year card | App | Teilt die Jahreskarte als Bild über Androids Teilen-Blatt, nachdem du gewählt hast, was sie zeigt. |
| Keep stats | App | Zählt neue Downloads in Stats auf diesem Handy weiter; aus stoppt das neue Zählen, und was behalten wurde, bleibt, bis du es vergisst. Standard: On. |

## Storage

| Option | Section | Notes |
|---|---|---|
| Download folder | General | Zeigt, wo fertige Downloads gespeichert werden. Standard: Download/Maglev. |
| Change folder | General | Öffnet Androids Ordnerauswahl, um einen anderen Download-Ordner zu wählen. Neue Downloads gehen dorthin; bereits gespeicherte Dateien bleiben, wo sie sind. |
| Use default folder | General | Wechselt zurück zum Standard-Download-Ordner. Es erscheint nur, wenn du einen eigenen Ordner gewählt hast. |
| Sort by type | General | Legt neue Downloads in einen Ordner für ihre Art, etwa Videos oder Musik. Standard: On. |
| Type folders | Type folders | Lässt dich den Ordner umbenennen, in den jede Art speichert: Videos, Music, Documents, Archives, Apps, Images und Other. Die Zeilen sind deaktiviert, solange Sort by type aus ist. |
| Saved folders | General | Die Ordner, die du für einen Download gewählt hast, bereit auf der Karte Save to. Das Entfernen eines Ordners lässt seine Dateien, wo sie sind. Um einen neu zu wählen oder die Liste zu leeren. |
| Hide from gallery | General | Hält Maglevs Downloads aus den Foto- und Video-Apps des Handys heraus. Standard: Off. |

## Storage · Saved folders

| Option | Section | Notes |
|---|---|---|
| Clear all | General | Leert die Liste gespeicherter Ordner, nachdem du bestätigt hast. Deine Dateien bleiben, wo sie sind. |

## Subtitle sources

| Option | Section | Notes |
|---|---|---|
| Subtitle sources | General | Jede Untertitelquelle mit ihrem Schalter, den Sprachen, die sie findet, und einem Hinweis, wenn Maglev sie ausgeschaltet hat. |

## Subtitles

| Option | Section | Notes |
|---|---|---|
| Subtitles | General | Zeigt Find subtitles bei Videos; aus dimmt jede Option darunter und stoppt Suchanfragen. Standard: On. |
| Get subtitles for new videos | General | Holt Untertitel für neue Videos in deinen Sprachen, während Maglev geöffnet ist; das Einschalten fragt zuerst, weil Videonamen an deine Quellen gehen. Standard: Off. |
| Languages | Looking for | Die Sprachen, die Maglev der Reihe nach sucht, auf dem Bildschirm Languages. Standard: Leer, der Einstellung deines Handys folgend. |
| Hearing impaired | Looking for | Wählt, was mit Untertiteln geschieht, die Geräusche beschreiben: sie neben den anderen zeigen, bevorzugen oder vermeiden. Standard: Show both. |
| Subtitle sources | Where from | Öffnet die Liste der Untertitelquellen, wo jede ein- oder ausgeschaltet werden kann. |
| OpenSubtitles | Where from | Öffnet OpenSubtitles, wo du einen API-Schlüssel hinzufügst und dich anmelden kannst, um dein tägliches Download-Limit zu erhöhen. |
| Subtitle privacy | General | Ein Hinweis, dass eine Untertitel-Suche den Dateinamen des Videos und einen Fingerabdruck der Datei an die genutzten Quellen sendet und nichts gesendet wird, bevor du auf Find subtitles tippst. |

## Tips

| Option | Section | Notes |
|---|---|---|
| Tips | App | Öffnet das Tips-Deck: kurze Anleitungskarten nach Thema, eine nach der anderen, und es merkt sich, wo du aufgehört hast. |

## Updates

| Option | Section | Notes |
|---|---|---|
| App version | App | Zeigt die Version von Maglev auf diesem Handy, mit dem Abzeichen Update available, wenn eine neuere bekannt ist. |
| Check for updates | App | Prüft GitHub jetzt auf eine neuere Version und zeigt das Ergebnis unter der Zeile. Nutze es, wenn du nicht auf die tägliche Prüfung warten willst. |
| When an update is found | App | Wählt, was passiert, wenn eine neue Version gefunden wird: dir sagen, sie über Wi-Fi herunterladen und fragen oder sie automatisch installieren. Standard: Download on Wi-Fi, then ask. |
| Check for updates another way | App | Prüft GitHubs Versionsliste direkt, wenn die normale signierte Prüfung fehlschlägt. Nutze es nur, wenn die übliche Prüfung fehlschlägt; Maglev fragt zuerst und merkt sich nichts, was er findet. |
| Check automatically | App | Fragt GitHub einmal am Tag nach der neuesten Version. Standard: On. |
| Update lists automatically | Lists | Aktualisiert die Filterlisten, Suchquellen und Tracker einmal am Tag. Standard: On. |
| Filter lists | Lists | Zeigt, wann die Werbe- und Tracker-Filterliste zuletzt aktualisiert wurde, mit einem Button Check now. Tippe Check now, wenn Werbung durchkommt oder eine Seite kaputt aussieht. |
| Search sources and trackers | Lists | Zeigt, wann die Suchquellen- und Trackerliste zuletzt aktualisiert wurde, mit einem Button Check now. Tippe Check now, wenn Suchen Quellen verpassen oder ein Torrent keine Peers findet. |
| Show new features after updates | App | Zeigt nach einem Update eine kurze Karte über eine neue Funktion. Standard: On. |

## Video sites

| Option | Section | Notes |
|---|---|---|
| Update automatically | Video support | Aktualisiert den Videoseiten-Leser im Hintergrund einmal am Tag über Wi-Fi. Standard: On. Manche Seiten funktionieren nicht mehr, wenn der Leser alt ist. |
| Update on mobile data | Video support | Lässt das tägliche Leser-Update mobile Daten ebenso wie Wi-Fi nutzen. Standard: Off. Lass es aus, um Updates bei Wi-Fi zu halten. |
| Video reader | Video support | Zeigt Version und letzte Prüfung des Lesers, mit Check now zum Aktualisieren. Die Zeile darunter sagt, warum die letzte Prüfung nicht aktualisiert hat. |
| When you share a link | General | Wählt, was das Teilen eines Videolinks tut: die Karte zeigen oder sofort herunterladen. Standard: Show the card. Mit Ask each time für die Videoqualität öffnen Videolinks weiterhin die Karte. |
| Save as | General | Wählt, ob Videolinks als Video oder Audio gespeichert werden. Standard: Video. Links von Musikseiten beginnen immer auf Audio. |
| Audio quality | General | Legt die höchste Audio-Bitrate fest, die Maglev nimmt; Best und Smallest liegen an den Enden. Standard: Best. |
| Audio format | General | Legt fest, wie Audio-Dateien geschrieben werden: Best quality, Original, Opus, M4A oder MP3. Standard: Best quality. |
| MP3 bitrate | General | Legt die Bitrate für MP3-Speicherungen fest oder Variable, um sich dem Ton anzupassen. Standard: Variable. Wird nur angezeigt, wenn das Audioformat MP3 ist. |
| Lyrics | General | Speichert Songtexte neben der Audiodatei und in ihr, wenn sie gefunden werden können. Standard: On. Wenn die Seite keine hat, gehen Name, Interpret, Album und Länge des Songs an LRCLIB, nie für private Videos. |
| Video quality | General | Legt die größte Video-Höhe fest, die Maglev nimmt, oder Ask each time. Standard: 1080p. Maglev nimmt diese Höhe oder die nächstniedrigere darunter; HDR-Versionen werden nie automatisch gewählt. |
| Sound language | General | Wählt die Tonspur für Videos mit mehreren: Original oder die Sprache deines Handys. Standard: Original. Gibt es keine Spur in deiner Sprache, bekommst du das Original. |
| Save extras in the video | General | Packt Titel, Kanal, Datum, Cover, Kapitel und gewählte Untertitel in gespeicherte Videos. Standard: On. Untertitel werden trotzdem auch als eigene Datei gespeichert. |
| Playlists get their own folder | General | Speichert eine Playlist oder ein Album in einem nach ihm benannten Ordner. Standard: On. |
| Number files in playlist order | General | Beginnt jede Datei mit ihrem Platz in der Playlist, etwa 01 - Title. Standard: On. |
| Sites that use your account | General | Öffnet die Seiten, bei denen du angemeldet bist, damit Maglev dein Konto für Videos nutzen kann, die eins brauchen. |
| Video sites | General | Die Voreinstellungen für Links von Video- und Musikseiten, vom Teilen und der Qualität bis zu Playlists und dem Leser. |

## Watches

| Option | Section | Notes |
|---|---|---|
| Download from risky sources | General | Lässt die Benachrichtigung einer Beobachtung Download für eine neue Kopie anbieten, die nur riskante Quellen listen. Aus öffnet stattdessen Search, wo die Kopie ihre Warnung trägt, und der Schalter bleibt deaktiviert, solange Warn about risky sources nicht an ist. |
| Use mobile data | General | Lässt diese Beobachtung über mobile Daten prüfen; aus bedeutet nur Wi-Fi. Standard: Off. |
| Check every | General | Wie oft diese Beobachtung auf neue Kopien des Titels geprüft wird. Standard: 6 Stunden. |
| Watches | General | Deine Beobachtungen, jede mit ihren Filtern, letzter Prüfung und letzter neuer Kopie sowie Pause und Delete. Suche nach einem Titel und tippe auf Watch, um eine hinzuzufügen. |
