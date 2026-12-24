# Maglev auf Android installieren

_Installiere Maglev auf Android 7.0 oder neuer in unter einer Minute, wähle die APK für deine Geräte-Architektur, prüfe den Signaturschlüssel und bleib aktuell._

**Kurze Antwort:** Lade Maglev-v1.7-universal.apk herunter (läuft auf jedem Handy mit Android 7.0 oder neuer), öffne die Datei und tippe auf **Installieren**. Kostenlos, Open Source und ohne Konto.

## Installation in 4 Schritten

1. Öffne die [Download-Seite von Maglev](https://harshdayal.dev/maglev#install) oder das [neueste Release auf GitHub](https://github.com/Kaos599/Maglev/releases/latest).
2. Lade die empfohlene APK für dein Handy herunter (die meisten Handys nutzen `arm64-v8a`; wenn du unsicher bist, wähle `universal`).
3. Öffne die heruntergeladene Datei und tippe auf **Installieren**. Wenn Android fragt, erlaube deinem Browser oder Dateimanager, Apps aus dieser Quelle zu installieren.
4. Öffne **Maglev** und folge den Bildschirmen beim ersten Start, um Benachrichtigungen zu erlauben und deinen Download-Ordner zu wählen.

## Vertraue nur offiziellen Quellen

Installiere Maglev nur von [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) oder [harshdayal.dev/maglev](https://harshdayal.dev/maglev).

Maglev ist eine Android-App für Handys, Tablets, Chromebooks und Emulatoren, ab Android 7.0. Die Android-App ist das einzige offizielle Maglev.

## Updates

Öffne in Maglev **Einstellungen → Updates → Nach Updates suchen**, um neue Versionen zu installieren. Die Video-Unterstützung (yt-dlp) aktualisiert sich getrennt über Wi-Fi unter **Einstellungen → Videoseiten**.

## Erweiterte Optionen

  ### Welche APK-Datei soll ich wählen? (kleinere Downloads)

Jedes Release auf GitHub enthält vier Dateien. Aktuelle Version: **1.7**.

        Datei
        Dafür wählen

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Automatische Updates mit Obtainium

Wenn du Obtainium nutzt, füge diese Repository-URL hinzu, um Releases automatisch zu verfolgen:

  ```
https://github.com/Kaos599/Maglev
```

  ### Prüfe, ob die Datei echt ist (SHA-256-Fingerabdruck)

Jede offizielle Maglev-APK ist mit demselben Zertifikat signiert. Ihr SHA-256-Fingerabdruck lautet:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

Du kannst den Datei-Hash auch mit SHA256SUMS auf der GitHub-Release-Seite vergleichen oder apksigner verify --print-certs &lt;file.apk&gt; ausführen.
