---
title: "Den eingebauten Browser von Maglev nutzen"
description: "Nutze den eingebauten Browser von Maglev: Seiten öffnen, Videos, Audio und Dateien erkennen und Tabs, Lesezeichen und Verlauf verwalten."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Öffne die Seite im Tab <strong>Browser</strong>, spiele das Video ab und wähle es dann unter <strong>Videos finden</strong>. Werbung wird standardmäßig blockiert.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="Der Tab Browser bei einer neuen Installation: die Adressleiste, ein Tab und die Startseite mit Noch keine Lesezeichen." width="540" height="1200" loading="lazy" />
</figure>

Der Tab **Browser** von Maglev ist ein Browser rund ums Herunterladen: Er blockiert standardmäßig Werbung und Tracker und beobachtet Seiten nach Videos, Streams und Dateien, die du speichern kannst.

## Öffnen und navigieren

Tippe eine Adresse oder Suchbegriffe in die Leiste, oder tippe darauf, um eine Lesezeichen- oder zuletzt besuchte Seite zu wählen. Er versucht zuerst HTTPS und fällt nur dann auf HTTP zurück, wenn die Seite nicht antwortet.

- Wische die Adressleiste nach links oder rechts, um Tabs zu wechseln, oder nach unten, um alle zu sehen.
- Ziehe eine Seite nach unten, um sie neu zu laden.
- Tabs lassen sich gruppieren, und eine Gruppe klappt zu einer Zeile zusammen.
- **Auf Seite suchen**, **Desktop-Seite** und Textgröße findest du im Seitenmenü und in den Browser-Einstellungen.
- **Dunkle Seiten** dunkelt Seiten ab, die nur ein helles Design haben.
- Stelle unter **Einstellungen → Browser → Allgemein** deine eigene Suchmaschine ein, etwa SearXNG oder Kagi.

## Videos und Dateien von einer Seite speichern

Spiele ein Video auf einer Seite ab, öffne dann **Videos finden** und tippe auf das Video, um eine Qualität zu wählen oder es herunterzuladen. Eine Seite, die das Video in kleinen Stream-Teilen sendet, wird am Ende zu einer abspielbaren Datei zusammengefügt. DRM-geschützte Streams können nicht gespeichert werden.

Halte ein Video oder einen Link auch lange gedrückt für ein direktes Menü. Dateien, die eine Seite anbietet, landen in der Ablage gefundener Dateien, wo du sie einzeln oder gesammelt hinzufügen kannst. Downloads behalten die Cookies und den Referrer der Seite, sodass Seiten, die prüfen, woher eine Datei kommt, weiter funktionieren.

## Tabs, Lesezeichen und Verlauf

- **Lesezeichen**: Füge sie über das Seitenmenü hinzu und durchsuche, benenne um oder entferne sie. Import und Export klappen mit den HTML-Dateien anderer Browser.
- **Verlauf**: Durchsuche ihn, lösche ihn oder schalte das Speichern aus. **Verlauf beim Schließen von Maglev löschen** findest du unter **Einstellungen → Browser → Datenschutz und Seitendaten**.
- **Privates Surfen**: Speichert keinen Verlauf und öffnet deine Tabs nicht wieder. Wenn du es ausschaltest, meldet Maglev dich von jeder Seite in seinem Browser ab, lass es also an, solange du irgendwo angemeldet bist, was dir wichtig ist. Cookies und zwischengespeicherte Seiten von Seiten, die du im privaten Modus besucht hast, werden gelöscht; Website-Speicher und Drittanbieter-Cookies können bleiben.
- **Startseite**: Lesezeichen, die Seiten, die du am häufigsten besuchst, und zuletzt geöffnete Seiten.

## Datenschutz

Der Browser von Maglev sendet das Global Privacy Control-Signal, das Seiten bittet, deine Daten nicht zu verkaufen oder zu teilen. Er entfernt auch Tracking aus Links, versteckt „In App öffnen“-Banner und blockiert bekannte Krypto-Mining-Skripte.

Zu Werbung, Pop-ups und Einstellungen pro Seite sieh [Werbeblockierung und Browser-Datenschutz](/maglev/docs/guides/ad-blocking-and-privacy).

## Handys ohne WebView

Wenn Android System WebView ausgeschaltet oder nicht vorhanden ist, blendet Maglev den Browser aus und sagt es. Downloads, Torrents und Videolinks funktionieren weiter.
