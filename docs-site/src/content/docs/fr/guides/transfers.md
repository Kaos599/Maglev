---
title: "Gérer les transferts et les files d’attente"
description: "Comprenez chaque carte Transferts de Maglev, et filtrez, triez, mettez en pause, reprenez, réessayez, réorganisez, mettez en file ou supprimez vos téléchargements Android."
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> L’onglet <strong>Transferts</strong> liste chaque téléchargement et torrent. Filtrez, triez, balayez, sélectionnez, mettez tout en pause ou mettez en file ce qui doit démarrer plus tard.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="L’onglet Transferts après la configuration : une liste vide avec Ajouter un lien, Ouvrir un fichier .torrent, et les raccourcis Recherche et Navigateur." width="540" height="1200" loading="lazy" />
</figure>

L’onglet **Transferts** liste tout ce que vous avez ajouté : torrents, téléchargements de liens et tâches debrid, dans une seule liste. Appuyez sur une carte pour ouvrir sa page.

## Ce que montre une carte

Chaque carte affiche le nom, une barre de progression et une ligne d’état.

À gauche de la ligne d’état figure ce qui se passe, avec le pourcentage tant que c’est utile. À droite figure une valeur : la vitesse quand des données circulent, sinon combien est arrivé (**320 MB sur 2.1 GB**), sinon la taille, sinon un tiret.

Le bouton de la carte est l’action qui convient maintenant : **Pause**, **Reprendre**, **Ouvrir**, **Réessayer**, **Continuer d’essayer**, **Choisir un dossier** ou **Modifier dans les Réglages**. Un bouton **Lire** apparaît quand le fichier peut être lu pendant son téléchargement.

## Ce que signifient les mots d’état

- **Téléchargement** : des données arrivent. Quand Maglev sait combien de temps il reste, la ligne indique **12 min restantes** à la place.
- **Connexion aux pairs** : rien n’est encore arrivé. Quand des pairs se connectent, elle indique **Connecté à N pairs, en attente de données**.
- **En attente de pairs** : des données sont arrivées, mais rien n’arrive plus maintenant.
- **Terminé · Partage** : chaque fichier est là et il les partage avec d’autres. Le côté droit affiche la vitesse d’envoi. Il partage jusqu’à ce que vous le mettiez en pause ou qu’une limite de partage l’arrête.
- **En pause** : vous l’avez mis en pause, ou une règle le retient. La ligne nomme la raison : **En attente du Wi-Fi**, **Stockage plein**, **En file · 3 à la fois**, **Mis en pause par votre programmation**, **Le partage attend le Wi-Fi**. Le bouton de la carte ouvre le réglage qui le change quand il existe.
- **Terminé**, ou **Terminé en 2 min 41 s** : le téléchargement est fini.
- Une ligne d’erreur, comme **Impossible de joindre quelqu’un pour l’instant.**, signifie qu’un problème est survenu. Le bouton propose l’étape suivante, souvent **Réessayer**.

Une carte peut aussi indiquer **Vérification** pendant que des fichiers stockés sont vérifiés, **Obtention des infos** pendant la lecture d’un lien magnet, et **Déplacement des fichiers** pendant que les fichiers terminés vont dans votre dossier.

## Filtrer, trier et rechercher

Les pastilles sont **Tous**, **Téléchargement**, **Partage**, **En pause**, **Terminés** et **Erreurs**, chacune avec un compteur. Un torrent terminé dont les fichiers ont été supprimés hors de Maglev attend sous **En pause**, jamais **Terminés**, jusqu’à ce que vous le corrigiez.

Le bouton de tri ouvre **Trier par** : **Nom**, **Progression**, **Vitesse de téléchargement**, **Vitesse d’envoi**, **Temps restant**, **Taille**, **Date d’ajout**, **Activité récente** ou **Ratio**, dans l’ordre **Croissant** ou **Décroissant**. Par défaut, c’est **Activité récente**, les plus récents d’abord. Le bouton de recherche filtre la liste par nom.

## Pause, reprise et suppression

- Balayez une carte vers la droite pour la mettre en pause ou la reprendre. Le panneau ne propose que ce que propose le bouton.
- Balayez un torrent ou un téléchargement de lien vers la gauche pour le retirer de la liste. Les fichiers restent sur votre téléphone, et la notification propose **Annuler** pendant 5 secondes (plus longtemps si le délai d’accessibilité d’Android le demande). Une tâche debrid ouvre une fiche Retirer à la place.
- Appuyez longuement sur une carte pour la sélectionner, puis appuyez sur d’autres cartes. L’en-tête affiche le compteur, tout sélectionner et un bouton de fermeture. La barre du bas contient **Pause**, **Reprendre** et **Supprimer**.

**Supprimer** demande quoi faire des fichiers. **Garder les fichiers** retire les transferts de la liste et propose Annuler. **Supprimer les fichiers** redemande, affiche la taille, puis les supprime définitivement de votre appareil. Quand rien n’a été téléchargé, il ne propose que **Retirer**. Une tâche debrid quitte aussi le service, donc elle n’a pas d’Annuler.

Désactivez les balayages dans **Réglages → Apparence → Balayer pour mettre en pause ou retirer**. Les lecteurs d’écran ont toujours accès aux actions de la carte, dont Retirer.

## Effacer les terminés et le menu

Sur le filtre **Terminés**, un bouton **Effacer les terminés** apparaît à côté du compteur de transferts terminés. Le menu **Plus** contient aussi **Effacer les terminés…**. Les transferts terminés quittent la liste, tout ce qui partageait encore s’arrête, et les fichiers restent sur votre appareil.

Le même menu contient :

- **Ouvrir le dossier de téléchargement** : montre vos téléchargements dans l’app Fichiers.
- **Tout mettre en pause** et **Tout reprendre** : les mêmes contrôles que la notification. **Tout reprendre** laisse les lignes **Non commencé** tranquilles ; leur groupe a **Tout démarrer**.
- **Afficher les messages masqués (N)** : balayez un message sur la barre au-dessus de la liste pour le masquer, et ceci remet les masqués.

## La file d’attente

**Ajouter à la file** ajoute un téléchargement sans le démarrer. Il attend en pause et marqué comme non commencé, et une notification avec **Voir** vous emmène dans Transferts.

Les lignes non commencées sont en haut sous **Non commencé · N**. **Tout démarrer** les démarre une par une dans l’ordre affiché et rend compte de ce qui s’est passé : **3 démarrés.**, **2 attendent de l’espace libre.**, **Impossible de démarrer 1.**

La file est distincte des **Téléchargements actifs** dans **Réglages → Vitesse et partage**, le nombre de transferts qui tournent à la fois. Les autres affichent **En file · 3 à la fois** et démarrent d’eux-mêmes quand une place se libère. Une ligne sous **Non commencé** attend votre intervention, pas une place.
