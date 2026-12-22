---
title: "Services debrid avec Maglev"
description: "Connectez votre propre compte TorBox, AllDebrid, Real-Debrid ou Offcloud pour transformer les torrents en téléchargements directs dans Maglev, sans partage entre pairs."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Connectez votre compte dans <strong>Réglages → Services debrid</strong>, puis choisissez <strong>Debrid</strong> quand vous ajoutez un torrent.
</div>

Un service **debrid** télécharge un torrent sur ses propres serveurs, puis vous remet les fichiers via un lien direct rapide. C’est un service payant que vous souscrivez vous-même. Maglev fonctionne de la même façon sans.

## Connecter un service

1. Ouvrez **Réglages → Services debrid**.
2. Activez **Utiliser debrid**.
3. Appuyez sur un service sous **Services** : **TorBox**, **AllDebrid**, **Real-Debrid** ou **Offcloud**.
4. Connectez-vous sur le site du service avec le code ou le PIN affiché par Maglev, ou collez une clé API.

Chaque service debrid dans Maglev est marqué Expérimental. Chacun nécessite un forfait payant chez ce service qui autorise l’accès depuis les apps, et peut ne pas fonctionner pour tous les comptes. Les comptes TorBox Free fonctionnent sur le site de TorBox ; un forfait TorBox payant permet à Maglev de les utiliser.

## Ajouter un torrent avec debrid

Quand **Utiliser debrid** est activé, Ajouter un torrent propose un choix entre **Direct** et **Debrid · \<service\>**. **Direct** télécharge depuis les personnes qui partagent le torrent ; **Debrid** demande au service de le récupérer puis enregistre les fichiers sur votre téléphone.

Sous **Réglages → Services debrid → Ajout de torrents** :

- **Par défaut pour les nouveaux torrents** est le choix sur lequel démarre Ajouter un torrent. Vous pouvez le changer pour chaque torrent.
- **Si le service ne l’a pas** choisit ce qui se passe quand le service n’a pas encore mis le torrent en cache : **Demander**, **Le récupérer là-bas** (utilise un des téléchargements actifs de votre compte), ou **Télécharger directement**.
- **Retirer du service après le téléchargement** libère l’espace de votre compte une fois les fichiers sur votre téléphone.

## Confidentialité

Le service voit chaque torrent que vous lui envoyez et votre adresse IP. Les pairs voient le service, pas vous. Avec Debrid, un magnet n’est pas recherché auprès des pairs.

## Limites

- Un service debrid peut refuser un torrent, manquer d’emplacements ou être hors service. Maglev propose alors de télécharger directement à la place.
- Déconnecter un service arrête les transferts qui l’utilisent. Les fichiers inachevés restent dans vos téléchargements et rien n’est supprimé.
- Debrid gère les torrents. Les liens de fichiers et de vidéos se téléchargent de façon habituelle.
