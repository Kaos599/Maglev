---
title: "Enregistrer dans et dossiers enregistrés"
description: "Choisissez où enregistrer un téléchargement dans Maglev, épinglez et réutilisez vos dossiers enregistrés, et changez le dossier par défaut sur Android."
sidebar:
  order: 8
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> <strong>Enregistrer dans</strong> sur n’importe quel écran d’ajout choisit où va ce téléchargement. Les dossiers enregistrés gardent ceux que vous utilisez le plus.
</div>

Chaque écran d’ajout, et la fiche de téléchargement du navigateur, affiche une carte **Enregistrer dans**. Cette page décrit ses choix, les dossiers dont Maglev se souvient et leur interaction avec **Trier par type**.

## La carte Enregistrer dans

La ligne sous le titre indique la destination exacte de ce téléchargement, par exemple `Download/Maglev/Videos`.

En dessous se trouvent des pastilles : **Par défaut**, le dossier de type que Maglev a déduit du fichier (comme **Videos**), vos trois dossiers enregistrés les plus récents et **Plus**. **Par défaut** envoie le fichier directement dans votre dossier de téléchargement, une pastille de type l’envoie dans ce dossier de type, et une pastille de dossier enregistré l’envoie dans ce dossier.

Appuyez sur **Plus** pour voir tous les choix dans une seule feuille : **Dossier par défaut**, tous les **Dossiers de type** et vos propres dossiers sous **Vos dossiers**. Le bas de la feuille propose deux façons d’en ajouter un :

- **Nouveau dossier** crée un dossier dans votre dossier de téléchargement. Saisissez un nom et appuyez sur **Utiliser le dossier**. Si un dossier de ce nom existe déjà, Maglev l’utilise.
- **Choisir sur le téléphone** ouvre le sélecteur de dossiers d’Android.

Un choix ne s’applique qu’à ce téléchargement. La carte affiche alors **Uniquement pour ce téléchargement**, et votre dossier par défaut reste inchangé.

## Dossiers enregistrés

Quand vous choisissez ou nommez un dossier accessible en écriture à Maglev, il rejoint votre liste de dossiers enregistrés. Maglev garde les 20 plus récents, du plus récent au plus ancien, donc un nouveau chasse le plus ancien. Le dossier de téléchargement et les dossiers de type n’y figurent jamais, car ils ont déjà leur propre pastille. Un dossier utilisé repasse en tête après l’ajout d’un téléchargement.

Pour revoir ou nettoyer la liste, ouvrez **Réglages → Stockage → Dossiers enregistrés**. Chaque ligne montre le nom court du dossier et son chemin. Appuyez sur l’icône de corbeille pour en retirer un. Un avis avec **Annuler** s’affiche quelques secondes, et **Annuler** remet le dossier à son ancienne place, sauf si vous l’avez rajouté entre-temps. **Tout effacer** vide la liste après confirmation.

Retirer un dossier le supprime de la liste uniquement. Vos fichiers restent où ils sont.

## Trier par type et dossier choisi

Avec **Trier par type** activé et rien de choisi, Maglev range le téléchargement dans son dossier de type. Quand vous choisissez un dossier à vous, Maglev l’utilise tel quel : le fichier va directement dans ce dossier.

Si vous choisissez votre dossier de téléchargement, la carte sélectionne **Par défaut**. Si vous choisissez l’un des dossiers de type, la carte sélectionne ce type au lieu d’enregistrer un doublon.

## Dossiers de type

Les dossiers de type sont **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** et **Other**. Le tri est activé sur une nouvelle installation ; une installation qui reprend les réglages d’une ancienne version le garde désactivé jusqu’à ce que vous l’activiez. Vous pouvez renommer chaque dossier de type dans **Réglages → Stockage → Dossiers de type**. Chaque nom doit être unique, sans tenir compte des majuscules.

## Dossiers du sélecteur d’Android

Quand vous choisissez un dossier via le sélecteur d’Android, Android accorde l’accès par le Storage Access Framework (SAF). Maglev écrit directement dans les dossiers qu’il peut atteindre avec un chemin simple. Pour les autres, il télécharge d’abord dans son propre stockage et copie le fichier dans votre dossier à la fin du téléchargement. La légende sous **Dossier de téléchargement** dans **Réglages → Stockage** indique le cas qui s’applique : **Les fichiers sont enregistrés directement dans ce dossier** ou **Les fichiers y sont copiés une fois terminés**.

Si un dossier enregistré a été déplacé ou supprimé, ou si son accès a été retiré, la carte indique **Maglev ne peut pas enregistrer dans** son nom et propose **Choisir à nouveau**. Démarrer et Ajouter à la file attendent que vous choisissiez un dossier qui fonctionne.

## Changer le dossier par défaut

Ouvrez **Réglages → Stockage**, puis appuyez sur **Changer de dossier** et choisissez-en un dans le sélecteur d’Android. Appuyez sur **Utiliser le dossier par défaut** pour revenir à `Download/Maglev`.
