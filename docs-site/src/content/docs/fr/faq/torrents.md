---
title: "FAQ sur les torrents et les liens magnet"
description: "La légalité des torrents, la confidentialité, le partage, les pairs et trackers, les limites de vitesse, et pourquoi un torrent ou un magnet peut bloquer."
sidebar:
  order: 4
---

## Le torrent, c'est légal ?

Cela dépend du contenu et de la loi de votre pays. Partager un fichier via BitTorrent est légal dans de nombreux endroits quand vous avez le droit de le partager, et illégal quand le contenu est protégé par le droit d'auteur et que vous n'avez pas l'autorisation. Maglev n'héberge, ne stocke et ne partage aucun contenu : c'est un client torrent sur votre téléphone, et vous décidez de ce que vous ajoutez. En cas de doute sur un fichier, vérifiez les règles applicables là où vous êtes.

## Qui peut voir mon adresse IP ?

Comme avec tout client torrent, les pairs auxquels vous vous connectez, les trackers et le réseau DHT peuvent voir votre adresse IP et le torrent que vous téléchargez ou partagez. Si vous ne le voulez pas, utilisez un VPN : **Réglages → Réseau → Télécharger uniquement via un VPN** met les téléchargements en pause tant qu'aucun VPN n'est connecté. Avec un service debrid activé dans **Réglages → Services debrid**, le service télécharge le torrent à votre place : les pairs voient son adresse, tandis que le service voit le torrent et votre compte.

## Maglev partage-t-il des fichiers ?

Oui. Un torrent en cours échange des morceaux avec les pairs, et un torrent terminé continue de partager (seed) par défaut. Maglev ne partage que les fichiers du torrent, rien d'autre sur votre téléphone. Pour l'arrêter, activez **Arrêter une fois terminé** dans **Réglages → Vitesse et partage** ou dans le menu ⋮ du torrent, ou réglez **Partager jusqu'à avoir envoyé N× la taille** ou **Partager pendant au plus**. **Partager en données mobiles** est désactivé par défaut, donc le partage attend le Wi-Fi en données mobiles.

## Que sont les pairs, les seeders et les trackers ?

Les **pairs** sont les autres personnes qui partagent ou téléchargent le même torrent. Un **seeder** possède le fichier complet. Un **tracker** est un serveur qui aide les pairs à se trouver, et le **DHT** ou la **Découverte de pairs locale** peuvent trouver des pairs sans tracker. L'onglet **Pairs et trackers** du torrent montre à qui vous êtes connecté, et vous pouvez y ajouter un tracker. Un torrent sans seeder n'a personne qui puisse vous envoyer le fichier complet.

## Pourquoi un torrent ne démarre-t-il jamais ?

Un torrent a besoin de quelqu'un qui le partage. Sans seeder ni pair, il attend, et un lien magnet affiche **Personne n'a encore envoyé la liste des fichiers** au bout de deux minutes.

- Une règle peut le retenir : **Wi-Fi uniquement**, **Télécharger uniquement via un VPN**, la batterie, la charge ou une programmation. La fiche propose **Reprendre quand même**.
- Il peut être en file d'attente : **Téléchargements actifs** détermine combien tournent en même temps.
- **Réglages → Réseau → Avancé** contient **DHT**, **UPnP** et le **Port entrant**.

La page [Messages d'erreur des torrents](/maglev/docs/errors/torrents#metadata-timeout) couvre ces cas.

## Maglev limite-t-il la vitesse ?

Maglev démarre sans limite de vitesse. Dans **Réglages → Vitesse et partage**, vous pouvez régler **Limite de téléchargement** et **Limite d'envoi** (de 0,1 à 1000 MB/s, ou **Sans limite**), **Connexions par torrent**, **Téléchargements actifs** et **Partages simultanés**. Le menu ⋮ d'un torrent a sa propre **Limite de vitesse**, et une règle de programmation peut mettre en pause ou limiter la vitesse à des heures définies. Si les vitesses restent basses sans limite, la cause habituelle est un manque de seeders ou une connexion faible. Voir [Vitesse, file d'attente et partage](/maglev/docs/guides/speed-and-seeding).

## Puis-je utiliser un lien magnet sans fichier .torrent ?

Oui. Un lien magnet indique à Maglev quel torrent trouver, et Maglev récupère la liste des fichiers auprès des pairs avant que vous choisissiez. Collez-le dans **Transferts → +**, ou appuyez dessus ou partagez-le, puis choisissez les fichiers dès qu'ils apparaissent. Si aucun pair ne répond à temps, Maglev propose de l'ajouter quand même et de continuer à chercher, ou vous pouvez essayer le fichier `.torrent` du site. Vous n'avez pas besoin de fichier `.torrent` pour démarrer.
