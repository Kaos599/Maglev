---
title: "Notifications et fonctionnement en arrière-plan"
description: "Continuez vos téléchargements écran éteint, choisissez l’apparence des notifications et utilisez les contrôles de la notification et des Réglages rapides."
sidebar:
  order: 20
---

Maglev exécute les téléchargements dans un service de premier plan avec une notification permanente. Android exige cette notification pour que le travail continue quand vous quittez l’app ou éteignez l’écran.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Réglages des notifications : un aperçu de la notification récapitulative avec Tout mettre en pause et Arrêter Maglev, le choix Un résumé ou Un par téléchargement, Notification propre pour les gros téléchargements, Alertes de fin de téléchargement et Progression en direct dans la barre d’état." width="540" height="1200" loading="lazy" />
</figure>
## Choisir l’apparence des notifications

Ouvrez **Réglages → Notifications** :

- **Apparence des téléchargements dans les notifications** : **Un résumé** met tout dans une seule notification avec une barre de progression. **Un par téléchargement** donne à chaque téléchargement sa propre barre, avec Pause et Annuler, jusqu’à cinq.
- **Notification propre pour les gros téléchargements** : les téléchargements de plus de 1 GB reçoivent leur propre notification quand vous utilisez Un résumé.
- **Alertes de fin de téléchargement** : ouvre les réglages de notifications d’Android pour le son et la bannière de fin.
- **Progression en direct dans la barre d’état** (Android 16 et versions ultérieures) : ouvre les réglages des mises à jour en direct d’Android.

L’aperçu sur l’écran montre chaque choix tel qu’il apparaîtra.

## Contrôles dans la notification

La notification permanente comporte jusqu’à trois actions :

- **Tout mettre en pause** retient tous les transferts en cours.
- **Tout reprendre** relance les transferts arrêtés par Tout mettre en pause. Un téléchargement que vous avez mis en pause vous-même reste en pause.
- **Arrêter le mode Boost** apparaît pendant que Boost tourne.
- **Arrêter Maglev** arrête le travail en arrière-plan jusqu’à ce que vous rouvriez l’app.

La tuile des Réglages rapides fait la même chose en un appui : tout mettre en pause quand quelque chose tourne, tout reprendre quand c’est en pause, ou ouvrir Maglev quand rien ne tourne.

## Garder les téléchargements en marche

Si les téléchargements s’arrêtent écran éteint :

1. Autorisez les notifications pour Maglev. Sans elles, Android peut arrêter le travail en arrière-plan plus tôt.
2. Ouvrez **Paramètres → Applications → Maglev → Batterie** dans Android et réglez sur **Sans restriction**.
3. Si le fabricant de votre téléphone ajoute son propre tueur d’apps, cherchez-le sur [dontkillmyapp.com](https://dontkillmyapp.com).
4. Vérifiez qu’une règle de pause ne retient pas le transfert (Wi-Fi uniquement, VPN uniquement, batterie, programmation).

Balayer Maglev hors des Applications récentes n’arrête pas les téléchargements actifs. **Arrêter Maglev** le fait. Voir [Les téléchargements s’arrêtent en arrière-plan](/maglev/docs/troubleshooting/background) pour la liste complète.

## Après un redémarrage

**Reprendre après redémarrage** dans **Réglages → Ajout et fin** décide si Maglev reprend les téléchargements après le redémarrage de votre téléphone. **Fermer une fois terminé** permet à Maglev de s’arrêter de lui-même quand tout est fini.
