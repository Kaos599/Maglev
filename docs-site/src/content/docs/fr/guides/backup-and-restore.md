---
title: "Sauvegarder et restaurer les réglages"
description: "Exportez vos réglages Maglev, favoris, dossiers enregistrés, flux et listes de sources dans un fichier, et choisissez quoi restaurer sur un nouveau téléphone Android."
sidebar:
  order: 26
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> <strong>Réglages → Sauvegarde et restauration → Exporter la sauvegarde</strong> enregistre votre configuration dans un seul fichier. La restauration vous laisse choisir ce que vous ramenez.
</div>

Une sauvegarde est un seul fichier contenant votre configuration Maglev, pour qu’un nouveau téléphone ne reparte pas de zéro.

## Faire une sauvegarde

1. Ouvrez **Réglages → Sauvegarde et restauration**.
2. Appuyez sur **Exporter la sauvegarde**.
3. Choisissez où enregistrer le fichier.

**Inclure les statistiques** ajoute votre historique de téléchargements au fichier. Les statistiques comprennent les noms de ce que vous avez téléchargé et les sites d’où cela venait, donc laissez-le désactivé si vous ne voulez pas partager ce fichier.

L’écran retient quand vous en avez fait une pour la dernière fois (« Dernière sauvegarde il y a 2 j ») et affiche « Aucune sauvegarde pour l’instant » tant que vous n’en faites pas.

## Restaurer une sauvegarde

1. Appuyez sur **Restaurer depuis une sauvegarde** et choisissez le fichier.
2. Maglev montre ce que contient le fichier et la part de chaque élément.
3. Sous **Quoi restaurer**, désactivez ce que vous ne voulez pas : **Réglages**, **Sources de recherche**, **Flux, règles et titres surveillés**, **Programmation**, **Assistant**, **Torrents**, **Téléchargements**, et **Statistiques** si le fichier en contient.
4. Appuyez sur **Restaurer**.

La restauration des réglages remplace ceux de ce téléphone, donc Maglev demande d’abord **Remplacer vos réglages ?**. Les favoris s’ajoutent aux vôtres au lieu d’être remplacés. Les torrents et téléchargements sont ajoutés en pause, et comme les fichiers eux-mêmes ne sont pas dans la sauvegarde, Maglev vérifie d’abord le dossier enregistré.

## Ce qui reste sur votre téléphone

Une sauvegarde contient votre configuration, pas vos secrets. Les mots de passe, clés API et jetons restent sur le téléphone. Les fichiers téléchargés, l’historique de navigation, l’historique des conversations et le journal des plantages y restent aussi.

Cela signifie aussi qu’une connexion debrid, assistant ou OpenSubtitles restaurée a de nouveau besoin de sa clé.

## Passer à un nouveau téléphone

1. Sur l’ancien téléphone, exportez une sauvegarde.
2. Copiez le fichier sur le nouveau téléphone.
3. Installez Maglev sur celui-ci et suivez les étapes du premier lancement.
4. Restaurez la sauvegarde et choisissez ce que vous voulez.
5. Saisissez à nouveau les clés API, et définissez votre dossier de téléchargement si c’est un autre appareil.
