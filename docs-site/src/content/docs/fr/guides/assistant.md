---
title: "Utiliser l’assistant IA facultatif"
description: "Activez l’assistant intégré facultatif de Maglev, connectez votre propre fournisseur d’IA et votre clé API, et vérifiez ou confirmez les réglages qu’il propose."
sidebar:
  order: 29
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Activez-le dans <strong>Réglages → Assistant</strong>, connectez votre propre fournisseur et votre clé, et confirmez chaque action proposée.
</div>

L’assistant répond en mots simples et peut chercher des informations dans Maglev. Il suggère des changements, mais n’en effectue jamais seul. Il est expérimental et désactivé par défaut.

## L’activer

Ouvrez **Réglages → Assistant** et activez **Assistant**. Cela ajoute l’onglet **Assistant**. Quand il est désactivé, l’onglet disparaît et rien n’est envoyé nulle part.

La première fois que vous ouvrez l’onglet, **Avant de commencer** explique ce qui est envoyé, où votre clé est conservée et que les réponses peuvent être fausses. Appuyez sur **J’ai compris** pour continuer, ou sur **Pas maintenant** pour revenir. **Afficher à nouveau l’avis d’utilisation** le fait réapparaître.

## Utiliser votre propre fournisseur

Maglev n’inclut pas de clé d’IA. Vous apportez la vôtre depuis **OpenRouter**, **OpenAI**, **Anthropic (compatible)**, **Groq**, **Gemini (compatible OpenAI)**, ou **Personnalisé (Ollama sur votre réseau)** pour un serveur sur votre propre réseau.

Sous **Fournisseur** dans les Réglages :

1. Appuyez sur **Se connecter avec OpenRouter** et collez le code affiché sur sa page, ou appuyez sur **Utiliser un autre fournisseur ou coller une clé**.
2. Choisissez un fournisseur, collez sa **Clé API**, et choisissez un **Modèle**. Pour un serveur personnalisé, saisissez plutôt son **Adresse**, comme `http://192.168.1.20:11434/v1`.
3. Appuyez sur **Tester le modèle**. Maglev ne conserve la clé qu’une fois le test réussi.

Une fois configuré, la carte affiche le fournisseur et le modèle avec **Changer** et **Supprimer la clé**. Les pastilles de modèle sont marquées **Free** ou **Paid**, et certains fournisseurs proposent des modèles gratuits. Maglev affiche le nombre de jetons, pas le coût.

## Ce qu’il peut faire

- Chercher dans vos sources et comparer les copies par qualité, taille et nombre de personnes qui les partagent.
- Regarder dans un résultat avant de l’ajouter, et vérifier sa taille par rapport à votre espace libre.
- Vérifier vos téléchargements et expliquer pourquoi l’un d’eux est bloqué.
- Expliquer des mots dans les noms de fichiers, comme WEB-DL ou x265.
- Préparer un ajout, une pause, un choix de fichiers ou un retrait, ou ouvrir l’écran ou le réglage dont vous avez besoin.

## Il demande d’abord

Ses actions arrivent sous forme de cartes, ou de plan en plusieurs étapes avec un seul **Confirmer**. Une carte attend que vous appuyiez sur Confirmer ou que vous l’écartiez. Rien n’est ajouté, mis en pause ou retiré sans votre appui. Un message peut contenir jusqu’à deux cartes, et une seule d’entre elles peut supprimer quelque chose. Lisez le nom, la taille et la source sur chaque carte avant de confirmer.

## Ce qui est envoyé

Quand vous l’utilisez, vos messages, les noms de torrents, les tailles et les résultats de recherche qu’il consulte, ainsi que les noms de vos téléchargements sont envoyés au fournisseur que vous avez choisi. Vos fichiers ne quittent jamais le téléphone. Votre clé API reste dans le stockage chiffré d’Android et n’est envoyée qu’à ce fournisseur. Une sauvegarde ne l’inclut jamais.

## Expérimental

L’assistant est expérimental, et les modèles gratuits sont petits. Il peut mal comprendre une question, s’arrêter tôt, choisir le mauvais résultat ou écrire des détails inexacts. Maglev vérifie chaque action avant de l’exécuter, mais vérifiez aussi le texte.

## Le désactiver

Désactivez **Assistant** dans les Réglages, ou appuyez sur **Supprimer la clé** pour effacer la clé. L’onglet disparaît, les cartes ouvertes expirent, et plus rien n’est envoyé.
