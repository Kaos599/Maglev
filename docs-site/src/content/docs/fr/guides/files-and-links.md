---
title: "Fichiers, liens et lots"
description: "Téléchargez des fichiers HTTP directs, renouvelez un lien expiré, enregistrez un partage cloud et gérez vos téléchargements : pause, reprise et nouvel essai."
sidebar:
  order: 5
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Collez un lien direct vers un fichier, ou un lien de partage public Google Drive, OneDrive, SharePoint ou MediaFire, et Maglev le télécharge en plusieurs parties, avec pause, reprise et nouvel essai.
</div>

Maglev gère les liens de fichiers ordinaires à côté des pages vidéo et des torrents. Quand vous collez ou appuyez sur un lien de téléchargement direct, Maglev le télécharge en plusieurs parties si le serveur prend en charge la reprise, et se met en pause ou réessaie automatiquement si votre connexion tombe.

## Parties

**Parties** est le nombre de morceaux que Maglev télécharge en même temps pour un lien. Il s’affiche sur l’écran d’ajout d’un lien de fichier, et démarre sur votre valeur par défaut de **Réglages → Ajout et finalisation → Parties par téléchargement**. Appuyez sur **Changer** pour choisir un autre nombre pour ce téléchargement uniquement ; votre valeur par défaut reste inchangée.

Certains téléchargements affichent une seule partie, et la ligne en donne la raison : **taille inconnue**, **petit fichier** ou **ce serveur ne peut pas être découpé sans risque**. Maglev choisit alors une seule partie volontairement, car le découpage pourrait donner un fichier cassé.

## Liens expirés ou cassés

Les liens de téléchargement temporaires (courants sur les hébergeurs de fichiers et les drives cloud) expirent au bout d’un moment. Quand un téléchargement se met en pause avec un message de lien expiré, ouvrez l’écran de détail du transfert :

- Appuyez sur **Mettre le lien à jour** pour coller un nouveau lien et conserver la progression déjà téléchargée.
- Appuyez sur **Recommencer** si le fichier sur le serveur a changé et doit être retéléchargé proprement.

## Liens de partage cloud

Maglev reconnaît les liens de partage publics de **Google Drive**, **OneDrive**, **SharePoint** et **MediaFire**. Ils se téléchargent directement. Pour un fichier privé, un lien qui demande une connexion ou un partage limité en débit, ouvrez le lien dans votre navigateur et téléchargez depuis là.

## Ajouter plusieurs liens à la fois

Transferts → + lit une liste collée ou un fichier `.txt`, vous laisse cocher ce que vous voulez sur un écran de vérification, et ajoute le tout d’un coup. Le guide complet se trouve dans [Ajouter plusieurs liens à la fois](/maglev/docs/guides/multiple-links).

Pour plus d’erreurs de liens directs, voir [Messages d’erreur des liens et des fichiers](/maglev/docs/errors/links-and-files).
