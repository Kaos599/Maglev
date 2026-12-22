---
title: "Den optionalen KI-Assistenten nutzen"
description: "Schalte den optionalen Assistenten in Maglev ein, verbinde deinen eigenen KI-Anbieter samt API-Schlüssel und prüfe oder bestätige die vorgeschlagenen Änderungen."
sidebar:
  order: 29
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Schalte ihn unter <strong>Einstellungen → Assistent</strong> ein, verbinde deinen eigenen Anbieter und Schlüssel und bestätige jede vorgeschlagene Aktion.
</div>

Der Assistent beantwortet Fragen in klaren Worten und kann in Maglev nachschlagen. Er schlägt Änderungen vor, nimmt sie aber nie von allein vor. Er ist experimentell und standardmäßig aus.

## Einschalten

Öffne **Einstellungen → Assistent** und schalte **Assistent** ein. Dadurch erscheint der Tab **Assistent**. Ist er aus, fehlt der Tab und nichts wird irgendwohin gesendet.

Beim ersten Öffnen des Tabs erklärt **Bevor du beginnst**, was gesendet wird, wo dein Schlüssel bleibt und dass Antworten falsch sein können. Tippe auf **Ich verstehe**, um fortzufahren, oder auf **Nicht jetzt**, um zurückzugehen. **Nutzungshinweis erneut anzeigen** holt den Hinweis zurück.

## Eigenen Anbieter verwenden

Maglev enthält keinen KI-Schlüssel. Du bringst deinen eigenen mit von **OpenRouter**, **OpenAI**, **Anthropic (kompatibel)**, **Groq**, **Gemini (OpenAI-kompatibel)** oder **Benutzerdefiniert (Ollama in deinem Netzwerk)** für einen Server in deinem eigenen Netzwerk.

Unter **Anbieter** in den Einstellungen:

1. Tippe auf **Mit OpenRouter anmelden** und füge den Code ein, den die Seite zeigt, oder tippe auf **Anderen Anbieter verwenden oder Schlüssel einfügen**.
2. Wähle einen Anbieter, füge seinen **API-Schlüssel** ein und wähle ein **Modell**. Für einen eigenen Server gib stattdessen seine **Adresse** ein, etwa `http://192.168.1.20:11434/v1`.
3. Tippe auf **Modell testen**. Maglev behält den Schlüssel erst, nachdem der Test bestanden ist.

Nach der Einrichtung zeigt die Karte Anbieter und Modell mit **Ändern** und **Schlüssel entfernen**. Modell-Chips sind mit **Kostenlos** oder **Kostenpflichtig** markiert, und manche Anbieter bieten kostenlose Modelle an. Maglev zeigt die Token-Anzahl, nicht die Kosten.

## Was er kann

- Deine Quellen durchsuchen und Kopien nach Qualität, Größe und Anzahl der Teilenden vergleichen.
- In ein Ergebnis schauen, bevor du es hinzufügst, und seine Größe mit deinem freien Speicher abgleichen.
- Deine Downloads prüfen und erklären, warum einer hängt.
- Wörter in Dateinamen erklären, etwa WEB-DL oder x265.
- Das Hinzufügen, Pausieren, Auswählen von Dateien oder Entfernen vorbereiten oder den Bildschirm bzw. die Einstellung öffnen, die du brauchst.

## Er fragt zuerst

Seine Aktionen kommen als Karten oder als Plan mit mehreren Schritten und einem **Bestätigen**. Eine Karte wartet, bis du auf Bestätigen tippst oder sie schließt. Nichts wird ohne deinen Tipp hinzugefügt, pausiert oder entfernt. Eine Nachricht kann bis zu zwei Karten enthalten, und nur eine davon kann etwas löschen. Lies Name, Größe und Quelle jeder Karte, bevor du bestätigst.

## Was gesendet wird

Wenn du ihn nutzt, gehen deine Nachrichten, die Torrent-Namen, Größen und Suchergebnisse, die er betrachtet, und die Namen deiner Downloads an den gewählten Anbieter. Deine Dateien verlassen das Handy nie. Dein API-Schlüssel bleibt im verschlüsselten Speicher von Android und wird nur an diesen Anbieter gesendet. Ein Backup enthält ihn nie.

## Experimentell

Der Assistent ist experimentell, und kostenlose Modelle sind klein. Er kann eine Frage falsch verstehen, vorzeitig stoppen, das falsche Ergebnis wählen oder Details erfinden, die nicht stimmen. Maglev prüft jede Aktion vor der Ausführung, aber prüfe auch den Text.

## Ausschalten

Schalte **Assistent** in den Einstellungen aus oder tippe auf **Schlüssel entfernen**, um den Schlüssel zu löschen. Der Tab verschwindet, offene Karten laufen ab, und nichts mehr wird gesendet.
