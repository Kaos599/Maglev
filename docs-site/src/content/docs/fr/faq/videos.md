---
title: "FAQ sur le téléchargement de vidéos et d’audio"
description: "Les sites vidéo et musicaux pris en charge, les liens cassés, les directs, les vidéos protégées, la connexion pour les liens privés et les formats audio."
sidebar:
  order: 2
---

## Quels sites vidéo Maglev prend-il en charge ?

Maglev analyse les vidéos avec la prise en charge vidéo (yt-dlp), qui gère plus d’un millier de sites publics de vidéos et d’audio. Voir [Sites pris en charge](/maglev/docs/reference/supported-sites) pour la liste explicite et le lien vers la liste complète de yt-dlp.

## Pourquoi un site vidéo a-t-il cessé de fonctionner ?

Les sites vidéo changent souvent leurs pages. Maglev met à jour la prise en charge vidéo automatiquement en Wi-Fi, et vous pouvez aussi lancer **Réglages → Sites vidéo → Vérifier maintenant / Mettre à jour maintenant**.

## Quelles vidéos Maglev peut-il enregistrer ?

Maglev enregistre les vidéos et l’audio publics, y compris les flux à la demande. Les flux en direct et les vidéos protégées par DRM sont lus dans le lecteur du site, et Maglev respecte cette protection.

## Pourquoi Instagram ou un autre site me demande-t-il de me connecter ?

Certains sites exigent un compte pour voir certaines publications ou stories. Vous pouvez vous connecter dans **Réglages → Sites vidéo → Sites qui utilisent votre compte**. Les onglets privés n’envoient jamais les cookies du compte.

## Quels formats audio Maglev enregistre-t-il ?

Passez à **Audio seul** quand vous ajoutez un lien vidéo ou musical. Maglev peut enregistrer la piste audio d’origine ou la convertir en Opus, M4A ou MP3.

## Comment télécharger une chanson depuis SoundCloud ou YouTube Music ?

SoundCloud, YouTube Music et JioSaavn sont des sites musicaux reconnus, donc leurs liens s’ouvrent sur Audio : choisissez la qualité du son et le format, puis appuyez sur Télécharger. Bandcamp et Audiomack fonctionnent de la même façon, et un album, set ou playlist ouvre Choisir des vidéos, où vous cochez les chansons voulues.

Les formats sont Meilleure qualité, Original, Opus, M4A et MP3, selon ceux que la page propose. Le MP3 prend un peu plus de temps, car votre téléphone l’encode à la fin.

## Où vont les téléchargements de vidéos et d’audio ?

Ils vont dans `Download/Maglev` comme tout téléchargement, et avec **Trier par type** activé (le cas par défaut), une vidéo arrive dans **Videos** et une chanson dans **Music**. Un dossier choisi pour un téléchargement est utilisé tel quel, et la page de l’élément terminé affiche son dossier avec **Ouvrir le dossier**.

**Réglages → Stockage** change le dossier par défaut et les noms des dossiers par type. Si Maglev a perdu l’accès à votre dossier, il l’indique sur la page Stockage et enregistre dans le stockage de l’app jusqu’à ce que vous en choisissiez un à nouveau.

## Pourquoi un téléchargement vidéo a-t-il échoué ?

La plupart des échecs viennent du site : il a changé sa page, demande un compte, n’envoie que des fragments de flux ou verrouille la vidéo. Le message de Maglev indique la raison et propose l’étape qui peut aider, comme Réessayer, Mettre à jour maintenant ou Ouvrir dans le navigateur.

- **Le site a changé :** ouvrez **Réglages → Sites vidéo** et appuyez sur **Vérifier maintenant** ou **Mettre à jour maintenant**. Il se met aussi à jour tout seul en Wi-Fi.
- **La vidéo est en direct ou protégée :** Maglev ne peut pas l’enregistrer. Une vidéo protégée est lue dans le lecteur du site.
- **Maglev ne peut pas enregistrer le flux :** ouvrez la page dans le navigateur de Maglev, lisez la vidéo et enregistrez-la depuis **Trouver des vidéos**.
- **Le site demande un compte :** consultez la question sur la connexion ci-dessous.
- **Manque d’espace ou d’accès au dossier :** libérez de l’espace, ou choisissez à nouveau le dossier de téléchargement dans **Réglages → Stockage**.
- **Le lien est privé, supprimé ou bloqué là où vous êtes :** essayez une autre copie de la vidéo.

La page [Messages d’erreur des sites vidéo](/maglev/docs/errors/video-sites) explique chaque message.

## Pourquoi une vidéo me demande-t-elle de me connecter ?

Certains sites n’affichent une vidéo, une story ou une publication qu’aux personnes connectées. Ajoutez le site dans **Réglages → Sites vidéo → Sites qui utilisent votre compte** et connectez-vous via le navigateur de Maglev ; les onglets privés n’envoient jamais les cookies du compte, et une vidéo privée ou réservée aux membres peut quand même refuser votre compte.
