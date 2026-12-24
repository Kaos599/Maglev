---
title: "Autorisations et premier lancement"
description: "Ce que demandent les écrans d’autorisation du premier lancement de Maglev sur Android, ce qui se passe si vous autorisez ou passez, et où les modifier ensuite."
sidebar:
  order: 2
---

Lorsque vous ouvrez Maglev pour la première fois, quelques écrans courts configurent les notifications, le dossier de téléchargement, l’exécution en arrière-plan et les données mobiles. Vous pouvez accepter chaque étape ou passer à la suivante, et chaque choix peut être modifié plus tard.

## Les étapes, dans l’ordre

1. **Bienvenue.** **Commencer** passe à l’étape suivante. **Passer la configuration** termine immédiatement la configuration et conserve les réglages par défaut.

2. **Notifications** (Android 13 et versions ultérieures uniquement). Maglev demande l’autorisation de vous prévenir quand un téléchargement se termine et à afficher sa progression. **Autoriser** ouvre la demande de notification d’Android. **Plus tard** passe à la suite sans l’autoriser. Sur Android 12 et versions antérieures, cette étape ne s’affiche pas, car ces versions n’ont pas d’autorisation de notification à demander.

3. **Dossier de téléchargement.** L’écran indique où vont les fichiers terminés, `Download/Maglev` par défaut. **Utiliser ce dossier** le conserve. **Choisir un autre dossier…** ouvre le sélecteur de dossiers d’Android. **Passer** conserve le dossier actuel. Sur Android 10 et versions antérieures, **Utiliser ce dossier** demande aussi l’accès au stockage, car l’enregistrement dans un dossier public en a besoin. Si vous refusez, l’étape affiche un avertissement et reste ouverte. Si Maglev ne peut pas écrire directement dans le dossier choisi, il copie chaque fichier dedans à la fin du téléchargement, et l’écran l’indique.

4. **Rester actif.** Android peut arrêter les téléchargements pour économiser la batterie. **Autoriser** ouvre les réglages de batterie d’Android avec une demande d’exemption pour Maglev, pour que les téléchargements continuent en arrière-plan. **Passer** laisse le réglage tel quel.

5. **Données mobiles.** Choisissez **Wi-Fi uniquement** ou **Wi-Fi et données mobiles**, puis appuyez sur **Continuer**. **Wi-Fi et données mobiles** est sélectionné au départ. **Wi-Fi uniquement** fait attendre les téléchargements jusqu’à ce que vous soyez en Wi-Fi. **Continuer** enregistre le choix et termine la configuration.

## À quoi ressemblent les écrans

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="Premier lancement : Téléchargez presque n’importe quel lien, avec Commencer et Passer la configuration." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="L’étape Notifications : Soyez prévenu quand c’est terminé, avec Autoriser et Plus tard." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="L’étape Dossier de téléchargement : Download/Maglev, avec Utiliser ce dossier, Choisir un autre dossier… et Passer." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="L’étape Rester actif : Rester actif, avec Autoriser et Passer." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="L’étape Données mobiles : Wi-Fi uniquement ou Wi-Fi et données mobiles, avec Continuer." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Si vous appuyez sur Plus tard ou Passer

- Notifications : Maglev ne peut afficher ni la progression des téléchargements ni les avis de fin, et Android n’affiche pas sa notification de service de téléchargement. Les téléchargements continuent tant que l’app est ouverte, mais Android est plus susceptible de les arrêter en arrière-plan.
- Dossier de téléchargement : Maglev conserve le dossier déjà affiché à l’écran.
- Rester actif : rien ne change, et Android peut arrêter les téléchargements pendant que le téléphone est inactif.
- **Passer la configuration** sur l’écran de bienvenue : tous les réglages par défaut s’appliquent, y compris les téléchargements en données mobiles.

## Modifier un choix plus tard

- Notifications : Paramètres Android → Applications → Maglev → Notifications.
- Batterie : Paramètres Android → Applications → Maglev → Batterie, puis autorisez une utilisation illimitée en arrière-plan. Le libellé exact dépend de votre version d’Android.
- Dossier de téléchargement : dans Maglev, Réglages → Stockage.
- Données mobiles : dans Maglev, Réglages → Réseau → Wi-Fi uniquement.
- Accès au stockage sur Android 10 et versions antérieures : Paramètres Android → Applications → Maglev → Autorisations → Stockage.
