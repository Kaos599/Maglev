---
title: "Android-Berechtigungen, die Maglev nutzt"
description: "Jede Android-Berechtigung von Maglev, die Funktion, die sie braucht, wie du sie abschaltest und welche heiklen Berechtigungen Maglev nie anfragt."
sidebar:
  order: 4
---

Maglev fragt nur Berechtigungen ab, die ein Downloader braucht. Die meisten sind normale Berechtigungen, die Android bei der Installation ohne Nachfrage erteilt. Eine Nachfrage siehst du nur bei Benachrichtigungen (Android 13 und neuer), Speicher (Android 10 und älter) und der Akku-Ausnahme, wenn du beim ersten Start auf **Erlauben** tippst.

## Was Maglev deklariert

| Berechtigung | Warum Maglev sie nutzt |
| --- | --- |
| `INTERNET` | Lädt Dateien und Torrents herunter, öffnet Videoseiten und prüft auf neue Versionen. |
| `ACCESS_NETWORK_STATE` | Liest, ob du online bist und ob die Verbindung Wi-Fi oder mobile Daten ist, damit Nur Wi-Fi und andere Netzwerkregeln greifen können. |
| `CHANGE_NETWORK_STATE` | Lässt Boost eine mobile Datenverbindung anfordern, während ein Download auch Wi-Fi nutzt, damit beides zusammen läuft. |
| `ACCESS_WIFI_STATE` | Liest, ob du im Wi-Fi bist, für Nur Wi-Fi, und hält die Wi-Fi-Sperre während des Downloads. Es liest nicht den Namen deines Netzwerks. |
| `WAKE_LOCK` | Hält Prozessor und Wi-Fi wach, während ein Download läuft, damit er nicht abbricht, wenn der Bildschirm ausgeht. |
| `FOREGROUND_SERVICE` | Führt Downloads in einem Vordergrunddienst mit Benachrichtigung aus, damit Android sie nicht stoppt, wenn du die App verlässt. |
| `FOREGROUND_SERVICE_DATA_SYNC` | Deklariert den Diensttyp für das Verschieben von Daten im Hintergrund. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Deklariert den Diensttyp für Peer-to-Peer-Übertragung unter Android 14 und neuer, das hat kein Sechs-Stunden-Limit. |
| `POST_NOTIFICATIONS` | Zeigt Download-Fortschritt, Fertig-Meldungen und die Dienst-Benachrichtigung. Unter Android 13 und neuer fragt Android nach, bevor Maglev sie anzeigen darf. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Öffnet beim ersten Start den Akku-Einstellungsbildschirm, damit du Maglev weiterlaufen lassen kannst. Android zeigt seine eigene Bestätigung. |
| `WRITE_EXTERNAL_STORAGE` | Speichert fertige Dateien in Download/Maglev unter Android 10 und älter. Es ist auf diese Versionen beschränkt, daher fragt neueres Android nicht danach. |

Das Engine-Modul deklariert außerdem zwei normale Berechtigungen: `RECEIVE_BOOT_COMPLETED`, um unfertige Downloads nach einem Neustart oder App-Update neu zu starten, und `POST_PROMOTED_NOTIFICATIONS`, damit die Download-Benachrichtigung unter Android 16 und neuer als Live-Update erscheinen kann.

## Berechtigungen des Updaters

Der In-App-Updater fügt dem Manifest diese Berechtigungen hinzu. Ein Build für einen Store lässt den Updater und diese Berechtigungen weg, weil der Store Updates selbst installiert.

| Berechtigung | Warum der Updater sie nutzt |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | Übergibt eine heruntergeladene Maglev-APK an den Installer von Android. |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Lässt ein Update vom selben Installer unter Android 12 und neuer den Bestätigungsbildschirm überspringen. |
| `ENFORCE_UPDATE_OWNERSHIP` | Lässt den Updater unter Android 14 und neuer den Besitz des Updates beanspruchen, damit Android es akzeptiert. |

## Wonach Maglev nicht fragt

Maglev fragt nie nach dem Standort. Es fragt auch nicht nach Kontakten, Kamera, Mikrofon, Telefon, SMS oder Overlay-Berechtigungen. Die Overlay- (`SYSTEM_ALERT_WINDOW`), Biometrie- (`USE_BIOMETRIC`) und Fingerabdruck-Berechtigungen (`USE_FINGERPRINT`) sind ausdrücklich blockiert, damit sie selbst dann nicht in die App kommen, wenn eine Bibliothek sie anfragt. Maglev nutzt keine davon.
