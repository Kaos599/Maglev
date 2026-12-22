---
title: "Fichiers déjà présents sur votre téléphone"
description: "Ce que Maglev vérifie quand des fichiers d’un torrent, d’un lien ou d’une vidéo sont déjà dans le dossier de téléchargement, et ce que fait chaque choix."
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Quand des fichiers du même nom sont déjà dans le dossier, Maglev les affiche d’abord et demande avant de changer quoi que ce soit.
</div>

Quand vous ajoutez un torrent, un lien ou une vidéo et que le dossier contient déjà des fichiers du même nom, Maglev regarde avant d’écrire. Les premiers comptes viennent des noms et des tailles ; le contenu n’est lu que lorsqu’un fichier est vérifié.

## La fiche « fichiers déjà présents »

Pour un torrent, la fiche indique **5 fichiers déjà présents** avec une ligne comme **4.2 GB sur 21.4 GB**. Elle propose trois choix :

- **Continuer** vérifie les fichiers déjà là et garde chaque partie qui correspond.
- **Nouveau dossier** ajoute le torrent ailleurs et ne touche pas aux anciens fichiers.
- **Pas maintenant** ferme la fiche. Le torrent attend, marqué **Nécessite votre choix**, et **Choisir un dossier** rouvre la fiche. Un lien ou une vidéo attend avec **Déjà présent · choisir** sur sa carte.

Maglev accède aux fichiers d’une autre app via le sélecteur de dossiers d’Android : les fichiers d’une installation précédente appartiennent à une autre app, et Android 11 et versions ultérieures exige que vous autorisiez le dossier. **Continuer** ouvre ce sélecteur (si un dossier que vous avez autorisé le couvre déjà, le sélecteur ne s’ouvre pas). Maglev lit chaque fichier via cette autorisation, le copie, vérifie la copie et la met à la place. Les fichiers créés par une installation précédente restent tels quels, donc Maglev demande un autre dossier.

## Vérification des fichiers

La page affiche **Vérification des fichiers** avec une barre comme **2.6 GB sur 4.2 GB vérifiés**. Chaque fichier qui était présent reçoit une ligne : **Prêt**, **Différent**, **Vérification**, ou **En attente**. Une ligne compte les fichiers **Absents**. **Annuler** abandonne la copie en cours, laisse l’original tel quel et garde les fichiers déjà repris.

Si une copie ne tient pas, Maglev affiche **Impossible d’utiliser ces fichiers** avec la raison, comme **Pas assez d’espace · 3.1 GB de plus**, et propose **Nouveau dossier** ou **Pas maintenant**.

## Les fichiers sont différents

Quand des fichiers étaient présents mais ne correspondent à rien, la fiche les liste et indique **2 fichiers sont différents**. Vous choisissez :

- **Les ignorer** garde les fichiers exactement tels quels et les marque **Ignorer**. Tout le reste se télécharge.
- **Remplacer** les supprime de votre téléphone et les télécharge à nouveau.
- **Nouveau dossier** ajoute le torrent dans un autre dossier à la place.

Les fichiers qui diffèrent ne sont jamais écrasés ni supprimés sans votre réponse. Si une autre app recrée un fichier sous un nom que Maglev vient de reprendre, Maglev enregistre sa copie à côté et la fiche indique **La copie de Maglev est enregistrée sous ...**.

Un lien ou une vidéo fonctionne de la même manière : **Déjà téléchargé** ou **Même nom déjà présent**, avec **Garder le fichier** ou **Télécharger à nouveau** ; **Partie déjà présente**, avec **Continuer** ou **Recommencer**. **Télécharger à nouveau** enregistre une copie sous un nouveau nom.

## Priorité des fichiers : En premier, Normal, Ignorer

Dans l’onglet Fichiers d’un torrent, sélectionnez des fichiers, ou appuyez sur un fichier non terminé, et choisissez **En premier**, **Normal** ou **Ignorer**.

- **En premier** est récupéré avant les autres fichiers : un tour plus tôt, pas plus de vitesse.
- **Normal** se télécharge dans l’ordre du torrent avec le reste.
- **Ignorer** laisse le fichier sur votre téléphone et arrête son téléchargement. **Retirer** le supprime.

Les changements s’appliquent immédiatement. Un fichier terminé ne peut pas être ignoré : Maglev le dit et renvoie à **Retirer**. Au moins un fichier doit rester inclus.

## Retirer des fichiers

**Retirer** dans la barre de sélection, ou **Retirer le fichier** dans la fiche d’un fichier, demande d’abord : **Retirer 2 fichiers ?** avec **Supprime 1.4 GB de votre téléphone et arrête leur téléchargement. Les autres fichiers continuent.** Cela supprime des données et est irréversible. Le torrent reste dans Transferts avec ces fichiers ignorés.

Retirer tout le téléchargement est distinct : un téléchargement terminé propose **Retirer (garder le fichier)** ou **Retirer et supprimer le fichier**, puis redemande avec **Supprimer le fichier ?** ; un torrent propose **Retirer de la liste** ou **Supprimer avec les fichiers**.

## Revérifier

Quand les fichiers d’un torrent terminé ont changé sur le disque, Maglev le retient et affiche **Les fichiers ont changé après le téléchargement. Revérifier avant de les partager ?** avec **Revérifier** et **Arrêter le partage**. **Revérifier** contrôle à nouveau chaque pièce : les pièces qui ne correspondent plus se retéléchargent, et le blocage prend fin. C’est aussi la sortie quand des fichiers ont été supprimés en dehors de Maglev : les fichiers manquants se retéléchargent. Vous le trouvez aussi sous **Plus d’options** → **Corriger les problèmes…** → **Revérifier les fichiers**. Il est désactivé pendant une vérification, pendant un déplacement de fichiers et quand la carte SD a disparu.
