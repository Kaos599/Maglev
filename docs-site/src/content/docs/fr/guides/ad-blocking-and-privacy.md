---
title: "Blocage des publicités et confidentialité"
description: "Gérez les listes de filtres, les règles de fenêtres surgissantes et de redirections, les cookies et les données des sites dans le navigateur intégré de Maglev."
sidebar:
  order: 22
---

Le navigateur de Maglev bloque les publicités, les traqueurs et les fenêtres surgissantes grâce au moteur de blocage de Brave (adblock-rust) et à des listes complètes compatibles uBlock Origin.

## Listes de filtres

Le blocage des publicités est activé par défaut. Ouvrez **Réglages → Navigateur → Listes de filtres** pour voir ce qui est activé :

- Les listes **intégrées** telles qu’EasyList, EasyPrivacy, les filtres uBlock Origin, la protection contre les logiciels malveillants, les correctifs unbreak, les correctifs Maglev et la liste de traqueurs et télémétrie de HaGeZi.
- Des groupes pour **Logiciels malveillants**, **Polyvalents**, **Nuisances** et **Régions**. Une liste que vous activez est alors téléchargée sur votre téléphone.
- **Ajouter une adresse de liste** pour une liste que vous avez trouvée vous-même, et **Mettre à jour maintenant** pour tout actualiser.

Les listes se mettent à jour chaque jour dans **Réglages → Mises à jour**, et une liste cassée n’est jamais appliquée.

## Désactiver le blocage pour un site

Dans **Réglages → Navigateur → Pubs et fenêtres surgissantes → Sites autorisés**, ajoutez un site qui doit afficher ses publicités. Tous les autres sites restent protégés. Le menu du navigateur propose aussi un rechargement sans blocage.

## Fenêtres surgissantes et redirections

- **Me demander** : une fiche demande avant qu’un site ouvre une fenêtre surgissante.
- **Toujours bloquer** : rien ne s’ouvre sans un appui.
- **Toujours autoriser** : toutes les fenêtres surgissantes s’ouvrent.
- **Sites avec leur propre réglage** contient les exceptions par site, dont **Bloquer les redirections automatiques** et **Ajouter une destination** pour les redirections que vous voulez autoriser.
- **Fenêtres surgissantes bloquées** liste ce qui a été arrêté.

## Confidentialité et données des sites

Dans **Réglages → Navigateur → Confidentialité et données des sites** :

- **Navigation privée** active le mode privé.
- **Enregistrer l’historique**, **Suggérer depuis l’historique** et **Effacer l’historique à la fermeture de Maglev** contrôlent ce qui est conservé.
- **Conserver les choix de fenêtres surgissantes et de pubs des onglets privés** décide si les choix faits dans un onglet privé survivent à celui-ci.
- **Effacer les données de navigation** efface les cookies, le cache et l’historique en une fois.

La navigation privée n’envoie jamais les cookies de vos comptes connectés, donc les téléchargements vidéo qui demandent un compte y sont refusés. Utilisez un onglet normal ou **Sites qui utilisent votre compte**.

## Le blocage peut casser une page

Si une page se comporte mal avec le blocage activé, autorisez ce site, rechargez sans blocage ou désactivez dans Listes de filtres la liste responsable. Signalez une page cassée par une liste par défaut pour que des correctifs Maglev puissent être ajoutés.
