---
title: "Problèmes courants de Maglev et solutions"
description: "Réponses aux problèmes courants de Maglev sur Android : torrent bloqué, fichiers manquants, vitesse lente, lien vidéo en échec et téléchargement en pause."
sidebar:
  order: 2
---

## Téléchargement bloqué sur En attente

Une règle le retient probablement. Vérifiez si vous êtes en données mobiles avec **Wi-Fi uniquement** activé, sans VPN alors que **Télécharger uniquement via un VPN** est activé, sous votre seuil de batterie, ou en dehors de votre programmation. Consultez **Réglages → Réseau**, **Énergie** et **Programmation**.

## S’arrête quand l’écran est éteint

Android ou le fabricant de votre téléphone met peut-être Maglev en veille en arrière-plan. Voir [Les téléchargements s’arrêtent en arrière-plan](/maglev/docs/troubleshooting/background).

## Le torrent ne démarre jamais ou n’a pas de pairs

Un lien magnet a besoin d’au moins un pair connecté pour récupérer sa liste de fichiers. Attendez quelques minutes, vérifiez votre VPN et vos réglages réseau, et confirmez que d’autres torrents fonctionnent. Voir [Messages d’erreur des torrents](/maglev/docs/errors/torrents#metadata-timeout).

## La vidéo demande une connexion

Certains sites cachent des publications publiques ou privées derrière une vérification de compte. Ouvrez **Réglages → Sites vidéo → Sites qui utilisent votre compte** pour vous connecter via le navigateur de Maglev. Les onglets privés n’utilisent pas les cookies du compte. Voir [Messages d’erreur des sites vidéo](/maglev/docs/errors/video-sites#site-needs-login).

## Enregistré dans le mauvais dossier ou fichier introuvable

Par défaut, Maglev enregistre dans `Download/Maglev`. Vérifiez le dossier de téléchargement dans **Réglages → Stockage** et si **Trier par type** est activé. Voir [Où vont les fichiers](/maglev/docs/guides/storage-and-folders).

## L’app se ferme au lancement sur un ancien téléphone

Des correctifs pour les anciens Android 7 sont arrivés dans les versions récentes. Installez le dernier APK publié pour l’architecture de votre téléphone (`armeabi-v7a` pour les anciens téléphones 32 bits, `arm64-v8a` pour la plupart des téléphones récents). Voir [Installer Maglev](/maglev/docs/start/install).

## Le partage vers Maglev ne fait rien

Essayez plutôt de copier le lien et d’ouvrir **Transferts** ; Maglev propose le lien copié dans une barre en haut. Si une app précise partage un lien mal formé, signalez-le avec **Réglages → À propos → Signaler un bug**.
