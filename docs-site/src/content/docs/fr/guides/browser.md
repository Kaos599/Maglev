---
title: "Utiliser le navigateur intégré de Maglev"
description: "Utilisez le navigateur intégré de Maglev sur Android pour ouvrir des pages, repérer vidéos et fichiers, et gérer onglets, favoris et historique."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Ouvrez la page dans l’onglet <strong>Navigateur</strong>, lancez la vidéo, puis choisissez-la dans <strong>Trouver des vidéos</strong>. Les publicités sont bloquées par défaut.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="L’onglet Navigateur sur une nouvelle installation : la barre d’adresse, un onglet et la page de départ avec Aucun favori pour l’instant." width="540" height="1200" loading="lazy" />
</figure>

L’onglet **Navigateur** de Maglev est un navigateur pensé pour le téléchargement : il bloque les publicités et les traqueurs par défaut et surveille les pages pour repérer les vidéos, flux et fichiers que vous pouvez enregistrer.

## Ouvrir et se déplacer

Saisissez une adresse ou des mots de recherche dans la barre, ou appuyez dessus pour choisir une page en favori ou récente. Il essaie d’abord HTTPS et ne bascule sur HTTP que si le site ne répond pas.

- Balayez la barre d’adresse vers la gauche ou la droite pour changer d’onglet, ou vers le bas pour les voir tous.
- Tirez une page vers le bas pour la recharger.
- Les onglets peuvent être groupés, et un groupe se replie en une seule ligne.
- **Rechercher dans la page**, **Site pour ordinateur** et la taille du texte se trouvent dans le menu de la page et les réglages du navigateur.
- **Pages sombres** assombrit les sites qui n’ont qu’un thème clair.
- Définissez votre propre moteur de recherche, comme SearXNG ou Kagi, dans **Réglages → Navigateur → Général**.

## Enregistrer des vidéos et des fichiers depuis une page

Lancez une vidéo sur une page, puis ouvrez **Trouver des vidéos** et appuyez sur la vidéo pour choisir une qualité ou la télécharger. Un site qui envoie la vidéo en petits morceaux de flux est réuni en un seul fichier lisible à la fin. Les flux protégés par DRM ne peuvent pas être enregistrés.

Un appui long sur une vidéo ou un lien ouvre aussi un menu direct. Les fichiers proposés par une page arrivent dans la zone des fichiers trouvés, où vous pouvez les ajouter un par un ou par lot. Les téléchargements conservent les cookies et le référent de la page, donc les sites qui vérifient l’origine d’un fichier continuent de fonctionner.

## Onglets, favoris et historique

- **Favoris** : ajoutez-en depuis le menu de la page, puis recherchez, renommez ou supprimez-les. L’import et l’export fonctionnent avec les fichiers HTML d’autres navigateurs.
- **Historique** : recherchez-le, effacez-le ou désactivez son enregistrement. **Effacer l’historique à la fermeture de Maglev** se trouve dans **Réglages → Navigateur → Confidentialité et données des sites**.
- **Navigation privée** : ne garde aucun historique et ne rouvre pas vos onglets. Quand vous la désactivez, Maglev vous déconnecte de tous les sites de son navigateur, donc gardez-la active tant que vous êtes connecté quelque part qui compte pour vous. Les cookies et pages en cache des sites visités en mode privé sont effacés ; le stockage des sites et les cookies tiers peuvent subsister.
- **Page de départ** : vos favoris, les sites que vous visitez le plus et les pages récentes.

## Confidentialité

Le navigateur de Maglev envoie le signal Global Privacy Control, qui demande aux sites de ne pas vendre ni partager vos données. Il retire aussi le suivi des liens, masque les bannières « ouvrir dans l’app » et bloque les scripts de minage de cryptomonnaies connus.

Pour les publicités, les fenêtres surgissantes et les choix par site, voir [Blocage des publicités et confidentialité du navigateur](/maglev/docs/guides/ad-blocking-and-privacy).

## Téléphones sans WebView

Si Android System WebView est désactivé ou absent, Maglev masque le navigateur et le signale. Les téléchargements, les torrents et les liens vidéo continuent de fonctionner.
