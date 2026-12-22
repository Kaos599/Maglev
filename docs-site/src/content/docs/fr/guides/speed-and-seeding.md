---
title: "Vitesse, file d’attente et partage"
description: "Définissez les limites de vitesse de téléchargement et d’envoi, les connexions par torrent, le nombre de transferts actifs et quand les torrents arrêtent de partager."
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> <strong>Réglages → Vitesse et partage</strong> définit les limites de vitesse, combien de transferts tournent à la fois et quand un torrent arrête de partager.
</div>

La vitesse des torrents et des liens est limitée par votre connexion, les personnes qui partagent le fichier et les réglages de Maglev. Les réglages correspondants se trouvent dans **Réglages → Vitesse et partage** et **Réglages → Réseau**.

## Vitesse

- **Limite de téléchargement** et **Limite d’envoi** plafonnent la vitesse de Maglev. Choisissez un nombre ou **Illimité**.
- **Connexions par torrent** est le nombre de pairs auxquels un torrent peut se connecter. Plus peut aider sur un torrent très actif et consomme plus de batterie.

Une limite de vitesse s’applique à tout. Pour un téléchargement de lien, vous pouvez aussi définir une limite dans sa propre fiche.

## File d’attente

- **Téléchargements actifs** est le nombre de torrents qui tournent à la fois. Les autres attendent dans la file.
- **Partages simultanés** est le nombre de torrents terminés qui peuvent partager en même temps.
- **Abandonner un torrent bloqué après** libère la place d’un torrent qui ne trouve personne. Il affiche « Personne ne partage ce torrent pour l’instant » avec **Continuer d’essayer**.
- **Arrêter une fois terminé** arrête un torrent terminé au lieu de le partager.
- **Partager jusqu’à avoir envoyé N× la taille** et **Partager pendant au plus** arrêtent le partage à un ratio ou une durée choisis.

Le menu ⋮ d’un torrent peut passer outre ces réglages pour ce torrent.

## Seed et données mobiles

Le partage (seeding) consiste à envoyer les morceaux que vous avez déjà à d’autres personnes. Il utilise votre débit montant et, en données mobiles, votre forfait. **Partager en données mobiles** dans **Réglages → Réseau** décide s’il le peut. **Wi-Fi uniquement** et **Télécharger uniquement via un VPN** retiennent aussi les transferts ; leurs cartes indiquent quelle règle les retient et proposent **Reprendre quand même**.

## Pairs, trackers et ports

- **Pairs** : d’autres personnes qui ont le fichier. Les **seeders** l’ont en entier.
- **Trackers** : ils aident les pairs à se trouver. **DHT** et **Découverte locale des pairs** les trouvent sans tracker.
- **Port entrant**, **UPnP**, le chiffrement et la liste de blocage d’IP se trouvent dans **Réglages → Réseau → Avancé**. Les modifier demande de redémarrer le téléchargeur.

## Accélérer

1. Peu de seeders : ouvrez le torrent et vérifiez ses pairs et trackers.
2. Une règle de pause : cherchez une carte qui dit pourquoi il est retenu.
3. Une limite de vitesse, ou trop de téléchargements actifs.
4. Des conditions Wi-Fi ou VPN, ou une connexion faible.
5. La source elle-même est lente. Essayez un autre résultat.
