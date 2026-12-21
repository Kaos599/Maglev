---
title: "FAQ zum Herunterladen von Videos und Audio"
description: "Antworten zu unterstützten Video- und Musikseiten, kaputten Links, Live-Streams, geschützten Videos, Anmelden für private Links und Audioformaten in Maglev."
sidebar:
  order: 2
---

## Welche Videoseiten unterstützt Maglev?

Maglev liest Videos mit der Video-Unterstützung (yt-dlp), die mehr als tausend öffentliche Video- und Audioseiten unterstützt. Die benannte Liste und den Link zur vollständigen Liste von yt-dlp findest du unter [Unterstützte Seiten](/maglev/docs/reference/supported-sites).

## Warum funktioniert eine Videoseite plötzlich nicht mehr?

Videoseiten ändern ihre Seiten häufig. Maglev aktualisiert die Video-Unterstützung automatisch über Wi-Fi; unter **Einstellungen → Videoseiten** kannst du auch auf **Jetzt prüfen / Jetzt aktualisieren** tippen.

## Welche Videos kann Maglev speichern?

Maglev speichert öffentliche Videos und Audio, auch On-Demand-Streams. Live-Streams und DRM-geschützte Videos laufen im Player der Seite, und Maglev respektiert diesen Schutz.

## Warum verlangt Instagram oder eine andere Seite eine Anmeldung?

Manche Seiten verlangen ein Konto, um bestimmte Beiträge oder Storys anzusehen. Du kannst dich unter **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden** anmelden. Private Tabs senden nie Konto-Cookies.

## Welche Audioformate speichert Maglev?

Wechsle beim Hinzufügen eines Video- oder Musiklinks zu **Nur Audio**. Maglev speichert die Original-Tonspur oder wandelt sie in Opus, M4A oder MP3 um.

## Wie lade ich einen Song von SoundCloud oder YouTube Music herunter?

SoundCloud, YouTube Music und JioSaavn sind benannte Musikseiten, daher öffnen sich ihre Links unter Audio: Wähle Tonqualität und Format und tippe dann auf Herunterladen. Bandcamp und Audiomack funktionieren genauso, und ein Album-, Set- oder Playlist-Link öffnet **Videos auswählen**, wo du die gewünschten Songs anhaktst.

Die Formate sind **Beste Qualität**, **Original**, **Opus**, **M4A** und **MP3**, soweit die Seite sie anbietet. MP3 dauert etwas länger, weil dein Handy es am Ende kodiert.

## Wohin gehen Video- und Audio-Downloads?

Sie landen wie jeder Download in `Download/Maglev`, und mit **Nach Typ sortieren** (standardmäßig an) landet ein Video in **Videos** und ein Song in **Musik**. Ein Ordner, den du für einen Download wählst, wird genau so verwendet, und die Seite des fertigen Eintrags zeigt seinen Ordner mit **Ordner öffnen**.

**Einstellungen → Speicher** ändert den Standardordner und die Namen der Typordner. Hat Maglev den Zugriff auf deinen Ordner verloren, steht das auf der Speicher-Seite, und es speichert im App-Speicher, bis du wieder einen Ordner wählst.

## Warum ist ein Video-Download fehlgeschlagen?

Die meisten Fehler kommen von der Seite: Sie hat ihre Seite geändert, verlangt ein Konto, sendet nur Stream-Teile oder sperrt das Video. Maglevs Meldung nennt den Grund und bietet den Schritt an, der helfen kann, etwa Erneut versuchen, Jetzt aktualisieren oder Im Browser öffnen.

- **Die Seite hat sich geändert:** Öffne **Einstellungen → Videoseiten** und tippe auf **Jetzt prüfen** oder **Jetzt aktualisieren**. Über Wi-Fi aktualisiert es sich auch von selbst.
- **Das Video ist live oder geschützt:** Maglev kann es nicht speichern. Geschützte Videos laufen im Player der Seite.
- **Maglev kann den Stream nicht speichern:** Öffne die Seite im Browser von Maglev, spiele das Video ab und speichere es über **Videos finden**.
- **Die Seite braucht ein Konto:** Sieh dir die Anmeldefrage unten an.
- **Kein Platz oder kein Ordnerzugriff:** Gib Speicher frei oder wähle den Download-Ordner unter **Einstellungen → Speicher** neu.
- **Der Link ist privat, entfernt oder an deinem Ort gesperrt:** Versuche eine andere Kopie des Videos.

[Fehlermeldungen der Videoseiten](/maglev/docs/errors/video-sites) erklärt jede Meldung.

## Warum verlangt ein Video eine Anmeldung?

Manche Seiten zeigen ein Video, eine Story oder einen Beitrag nur angemeldeten Leuten. Füge die Seite unter **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden** hinzu und melde dich im Browser von Maglev an; private Tabs senden nie Konto-Cookies, und ein Video, das privat ist oder nur für Mitglieder, kann dein Konto trotzdem ablehnen.
