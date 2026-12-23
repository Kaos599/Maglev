---
title: "Häufige Probleme mit Maglev und ihre Lösungen"
description: "Schnelle Antworten auf häufige Probleme in Maglev: hängende Torrents, fehlende Dateien, langsame Geschwindigkeit und fehlgeschlagene Videolinks."
sidebar:
  order: 2
---

## Download hängt bei Warten

Wahrscheinlich hält ihn eine Regel auf. Prüfe, ob du mit mobilen Daten unterwegs bist, obwohl **Nur Wi-Fi** an ist, ob du ohne VPN unterwegs bist, obwohl **Nur über VPN herunterladen** an ist, ob du unter deiner Akkugrenze liegst oder außerhalb deines Zeitplans. Prüfe **Einstellungen → Netzwerk**, **Energie** und **Zeitplan**.

## Stoppt, wenn der Bildschirm aus ist

Android oder dein Handy-Hersteller legt Maglev im Hintergrund vielleicht schlafen. Sieh [Downloads stoppen im Hintergrund](/maglev/docs/troubleshooting/background).

## Torrent startet nie oder hat keine Peers

Ein Magnet-Link braucht mindestens einen verbundenen Peer, um seine Dateiliste zu holen. Warte ein paar Minuten, prüfe dein VPN und deine Netzwerkeinstellungen und bestätige, dass andere Torrents funktionieren. Sieh [Torrent-Fehlermeldungen](/maglev/docs/errors/torrents#metadata-timeout).

## Video verlangt eine Anmeldung

Manche Seiten verbergen öffentliche oder private Beiträge hinter einer Kontoprüfung. Öffne **Einstellungen → Videoseiten → Seiten, die dein Konto verwenden**, um dich über den Browser von Maglev anzumelden. Private Tabs nutzen keine Konto-Cookies. Sieh [Fehlermeldungen der Videoseiten](/maglev/docs/errors/video-sites#site-needs-login).

## Im falschen Ordner gespeichert oder Datei nicht gefunden

Standardmäßig speichert Maglev in `Download/Maglev`. Prüfe unter **Einstellungen → Speicher** den Download-Ordner und ob **Nach Typ sortieren** an ist. Sieh [Wohin Dateien gespeichert werden](/maglev/docs/guides/storage-and-folders).

## App schließt beim Start auf einem älteren Handy

Fixes für ältere Android 7-Versionen kamen in neueren Releases. Installiere die neueste Release-APK für die Architektur deines Handys (`armeabi-v7a` für ältere 32-Bit-Handys, `arm64-v8a` für die meisten modernen Handys). Sieh [Maglev installieren](/maglev/docs/start/install).

## Teilen an Maglev bewirkt nichts

Kopiere stattdessen den Link und öffne **Übertragungen**; Maglev bietet den kopierten Link in einer Leiste oben an. Wenn eine bestimmte App eine kaputte Linkform teilt, melde es über **Einstellungen → Über → Fehler melden**.
