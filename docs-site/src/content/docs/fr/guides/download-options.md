---
title: "Options de téléchargement pour les vidéos"
description: "Tous les choix de la page Options de téléchargement pour un lien vidéo : quoi enregistrer, qualité, format du son, sous-titres, nom de fichier et dossier."
sidebar:
  order: 4
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> <strong>Options de téléchargement</strong> réunit tous les choix pour une vidéo : quoi enregistrer, la qualité, le format du son, les sous-titres, le nom et le dossier.
</div>

**Options de téléchargement** contient tous les choix pour un lien vidéo, ouvert depuis **Plus d’options** de la fiche rapide ou depuis le lien lui-même. Maglev lit la page et n’affiche que ce qu’elle propose. Pour la fiche rapide, voir [Vidéos et audio](/maglev/docs/guides/video-and-audio).

## Ce que vous enregistrez

L’interrupteur au-dessus de la liste choisit quoi enregistrer : **Vidéo** garde l’image et le son, **Audio** garde le son seul, **Photo** enregistre les photos d’une publication, et **Tout** enregistre chaque photo et vidéo d’une publication. Seuls les types présents sur la page s’affichent. Un lien musical s’ouvre sur **Audio**, une publication de photos sur **Photo**, et une publication avec photos et vidéos sur **Tout**.

## Qualité vidéo

Sous **Vidéo**, chaque ligne correspond à une qualité d’image proposée par le site, comme **1080p · 252 Mo**. Une taille simple est le chiffre du site ; **~** marque une estimation à partir du débit et de la durée. Les versions HDR ont leurs propres lignes (**1080p HDR**). Maglev sélectionne pour vous une ligne standard selon votre réglage Qualité vidéo.

## Son et format

Dans **Audio**, **Qualité du son** liste les fichiers audio proposés par la page, groupés par débit : **160 kbps · Best · 4.1 MB**, **Lossless (FLAC) · 31 MB**, ou **Audio · 3 MB** quand le débit est inconnu. Avec plusieurs lignes, celle du haut est marquée **Best** et celle du bas **Smallest**.

**Format** choisit ce qui est enregistré : **Meilleure qualité**, **Original**, **Opus**, **M4A** ou **MP3**. **Meilleure qualité** enregistre le meilleur son tel quel : Opus reste Opus, AAC devient M4A, MP3, FLAC et WAV sont conservés. **Original** garde le fichier du site lui-même. **Opus** et **M4A** n’apparaissent que quand la page a ce son ; quand votre réglage n’est pas proposé, Maglev choisit le format le plus proche qui se lit et le signale.

**Débit MP3** n’apparaît qu’avec **MP3** : **Variable**, **320 kbps**, **256 kbps**, **192 kbps**, **128 kbps** ou **96 kbps**. **Variable** s’adapte au son ; un débit fixe supérieur à la source est signalé comme plus lourd, pas meilleur. Pour Opus, une ligne avertit que certains autoradios et lecteurs anciens ne peuvent pas le lire.

Sans fichier audio seul, **Audio** affiche une ligne **Audio seul** et le son est extrait de la vidéo ; **Format** propose alors **M4A** et **MP3**.

## Langue du son

Dans **Vidéo**, la section **Son** contient ce que le son propose. **Langue du son** apparaît avec plus d’une piste sonore : appuyez pour en choisir une dans la fiche. **Qualité du son** apparaît quand le son a plusieurs versions et que le fichier la conserve, avec des pastilles comme **Normal** et **Small** : **Normal** garde plus de son, **Small** économise de l’espace. **Audio** a ses propres lignes **Qualité du son** à la place.

## Sous-titres

**Sous-titres** apparaît dans **Vidéo** quand le site en propose. **Enregistrer les sous-titres** est désactivé jusqu’à ce que vous l’activiez ; chaque langue choisie est enregistrée dans un fichier distinct à côté de la vidéo, et avec **Intégrer les sous-titres, la couverture et les chapitres à la vidéo** activé dans [Réglages → Sites vidéo](/maglev/docs/settings#video-sites), une vidéo assemblée les contient aussi à l’intérieur du fichier. **Langues** ouvre la fiche **Langues des sous-titres** : les pistes du site, puis celles **générées automatiquement**, qui peuvent contenir des erreurs. Cochez-en autant que vous voulez et appuyez sur **Terminé** ; Télécharger attend qu’au moins une soit choisie.

## Nom du fichier et dossier

**Nom du fichier** est le nom du fichier enregistré, avec son extension à la fin du champ. Maglev en suggère un d’après le titre de la vidéo et la ligne choisie ; votre propre nom reste quand vous changez de qualité. Gardez-le sans barres obliques et remplissez-le s’il est vide. En **Photo** et **Tout**, chaque élément reçoit sa place dans la publication comme numéro. **Enregistrer dans** montre où va le fichier : le dossier par défaut, un dossier par type comme Vidéos ou Musique, ou celui que vous choisissez, conservé dans vos dossiers enregistrés pour la prochaine fois.

## Dossier et numérotation des playlists

Un lien de playlist ouvre **Choisir les vidéos**, pas cet écran. Là, [Réglages → Sites vidéo](/maglev/docs/settings#video-sites) décide de deux choses : **Les playlists ont leur propre dossier** enregistre une playlist ou un album dans un dossier à son nom, et **Numéroter les fichiers dans l’ordre de la playlist** commence chaque fichier par sa place, comme `01 - Title`. Les deux sont activés par défaut.

## Télécharger et Ajouter à la file

**Télécharger** démarre le fichier avec les choix ci-dessus. **Ajouter à la file** l’ajoute en pause : il attend sous **Non commencé** dans Transferts jusqu’à ce que vous appuyiez sur **Tout démarrer** ou sur son propre **Démarrer**. **Photo** et **Tout** n’affichent que **Télécharger** : un lot est enregistré l’un après l’autre via la file de la playlist. Au-dessus des boutons, **Vous obtiendrez** répète la qualité, le son, les sous-titres et la taille.

## D’où viennent les valeurs par défaut

L’écran part de Réglages → Sites vidéo : **Enregistrer comme**, **Qualité vidéo**, **Langue du son**, **Qualité audio**, **Format audio**, **Débit MP3**, et l’interrupteur d’intégration. Les langues des sous-titres partent de Réglages → Sous-titres. Tout ce que vous changez ici ne s’applique qu’à ce téléchargement ; les réglages gardent leurs valeurs pour le lien suivant.
