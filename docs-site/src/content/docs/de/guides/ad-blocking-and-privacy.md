---
title: "Werbeblockierung und Browser-Datenschutz"
description: "Verwalte Werbeblocklisten, Pop-up- und Weiterleitungsregeln, Cookies und Seitendaten im eingebauten Android-Browser von Maglev für ruhigeres Surfen."
sidebar:
  order: 22
---

Maglevs Browser blockiert Werbung, Tracker und Pop-ups mit Brave's Blockier-Engine (adblock-rust) und vollständigen, mit uBlock Origin kompatiblen Listen.

## Filterlisten

Werbeblockierung ist standardmäßig an. Öffne **Einstellungen → Browser → Filterlisten**, um zu sehen, was aktiv ist:

- **Eingebaute** Listen wie EasyList, EasyPrivacy, uBlock-Origin-Filter, Schutz vor Schadsoftware, Unbreak-Fixes, Maglev-Fixes und HaGeZis Tracker- und Telemetrieliste.
- Gruppen für **Malware**, **Multipurpose**, **Annoyances** und **Regions**. Eine Liste, die du einschaltest, wird dann auf dein Handy geladen.
- **Liste hinzufügen** für eine Listeadresse, die du selbst gefunden hast, und **Jetzt aktualisieren**, um alles zu erneuern.

Listen werden täglich unter **Einstellungen → Updates** aktualisiert, und eine kaputte Liste wird nie angewendet.

## Blockierung für eine Seite ausschalten

Füge unter **Einstellungen → Browser → Werbung und Pop-ups → Erlaubte Seiten** eine Seite hinzu, die ihre Werbung zeigen soll. Alle anderen Seiten bleiben blockiert. Im Browser-Menü gibt es außerdem ein Neuladen ohne Blockierung.

## Pop-ups und Weiterleitungen

- **Frag mich**: Eine Karte fragt nach, bevor eine Seite ein Pop-up öffnet.
- **Immer blockieren**: Nichts öffnet sich ohne Tippen.
- **Immer erlauben**: Jedes Pop-up öffnet sich.
- **Seiten mit eigener Einstellung** enthält Ausnahmen pro Seite, darunter **Automatische Weiterleitungen blockieren** und **Ziel hinzufügen** für Weiterleitungen, die du zulassen willst.
- **Blockierte Pop-ups** listet auf, was gestoppt wurde.

## Datenschutz und Seitendaten

Unter **Einstellungen → Browser → Datenschutz und Seitendaten**:

- **Privates Surfen** schaltet den privaten Modus ein.
- **Verlauf speichern**, **Aus Verlauf vorschlagen** und **Verlauf beim Schließen von Maglev löschen** steuern, was behalten wird.
- **Pop-up- und Werbeauswahl aus privaten Tabs behalten** entscheidet, ob deine Auswahl in einem privaten Tab darüber hinaus erhalten bleibt.
- **Browserdaten löschen** löscht Cookies, Cache und Verlauf auf einmal.

Beim privaten Surfen werden nie die Cookies deines angemeldeten Kontos gesendet, daher werden Video-Downloads, die ein Konto brauchen, dort abgelehnt. Nutze einen normalen Tab oder **Seiten, die dein Konto verwenden**.

## Blockierung kann eine Seite kaputtmachen

Wenn sich eine Seite mit eingeschalteter Blockierung falsch verhält, erlaube genau diese Seite, lade ohne Blockierung neu oder schalte unter Filterlisten die Liste aus, die das verursacht. Melde eine Seite, die eine Standardliste kaputt macht, damit Maglev-Fixes hinzugefügt werden können.
