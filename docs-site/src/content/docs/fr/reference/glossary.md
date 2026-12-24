---
title: "Glossaire des termes de Maglev"
description: "Des explications en français simple pour les mots utilisés dans Maglev et sa documentation, dont liens magnet, seeders, pairs, flux HLS, SAF et debrid."
sidebar:
  order: 2
---

Des définitions courtes et simples des termes que vous pouvez voir dans Maglev.

## Téléchargements et transferts

- **Transfert :** Tout téléchargement ou torrent affiché dans l’onglet Transferts.
- **Téléchargement :** Un fichier enregistré depuis un lien : une vidéo, une chanson, une photo, un document ou un installateur.
- **Torrent :** Un fichier partagé directement entre des personnes au lieu de venir d’un seul serveur.
- **Lien magnet :** Un lien court commençant par `magnet:` qui indique à Maglev quel torrent trouver.
- **Flux :** Une vidéo envoyée en petits morceaux, comme HLS ou DASH. Maglev enregistre les morceaux en un seul fichier.
- **Boost :** Un mode qui utilise le Wi-Fi et les données mobiles ensemble pour un téléchargement, avec une limite quotidienne de données mobiles.

## Partage et pairs

- **Pairs :** D’autres personnes qui partagent ou téléchargent actuellement le même torrent.
- **Seeder :** Un pair qui possède le fichier complet. Un torrent sans seeder peut attendre indéfiniment.
- **Seed (partage) :** Envoyer des morceaux d’un torrent terminé pour que d’autres puissent le télécharger. **Arrêter une fois terminé** le désactive.
- **Tracker :** Un serveur qui aide les pairs à se trouver pour un torrent.
- **DHT :** Une façon pour les torrents de trouver des pairs sans serveur tracker.

## Vidéo

- **Prise en charge vidéo (yt-dlp) :** Le lecteur intégré qui transforme les liens de pages vidéo et audio publiques en fichiers téléchargeables. Maglev le met à jour automatiquement en Wi-Fi.
- **DRM (vidéo protégée) :** Les verrous numériques que les services de streaming utilisent pour protéger les vidéos. Maglev les respecte.

## Fichiers et stockage

- **FAT32 :** Un ancien format de carte SD qui ne peut enregistrer aucun fichier dépassant 4 GB.
- **Dossier SAF :** Un dossier que vous avez choisi avec le sélecteur d’Android. Maglev peut y copier chaque fichier terminé.

## Services et navigateur

- **Debrid :** Un service cloud payant facultatif qui télécharge un torrent pour vous et donne à Maglev un lien de téléchargement direct.
- **Liste de filtres :** Une liste de règles que le navigateur de Maglev utilise pour bloquer publicités, traqueurs et fenêtres surgissantes.
- **Surveillance :** Une recherche enregistrée que Maglev vérifie selon un calendrier.
- **Flux RSS :** Une adresse RSS ou Atom que Maglev suit pour ajouter de nouveaux éléments par règle.
- **Jackett / Prowlarr :** Votre propre indexeur, que Maglev peut interroger à côté de ses sources publiques.
