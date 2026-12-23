---
title: "Las descargas se detienen en segundo plano"
description: "Mantén las descargas de Maglev funcionando con la pantalla apagada o al cambiar de app en Android, con ajustes de batería y los limitadores del fabricante."
sidebar:
  order: 3
---

Maglev ejecuta un servicio en primer plano de Android con una notificación permanente para que las transferencias continúen cuando sales de la app o bloqueas el teléfono. Si las descargas aún se pausan o se detienen, repasa estas comprobaciones.

## Optimización de batería

Android puede pausar las apps en segundo plano para ahorrar energía. Abre **Ajustes → Apps → Maglev → Batería** de Android y elige **Sin restricciones**. También puedes volver a abrir el aviso de batería del primer inicio cuando aparezca.

## Notificación permanente

Android exige una notificación visible mientras una transferencia se ejecuta en segundo plano. Si las notificaciones están bloqueadas, el sistema detiene Maglev antes. Comprueba **Ajustes → Apps → Maglev → Notificaciones** de Android y asegúrate de que están permitidas.

## Detener Maglev frente a deslizar la app

Deslizar Maglev fuera de Recientes **no** detiene las descargas activas. Tocar **Detener Maglev** en la notificación apaga el trabajo en segundo plano hasta que vuelvas a abrir la app.

## Limitadores de apps del fabricante

Algunos fabricantes de Android añaden límites de segundo plano adicionales a los ajustes estándar. Si las descargas siguen muriendo a los pocos minutos, busca la marca de tu teléfono en [dontkillmyapp.com](https://dontkillmyapp.com) y sigue sus pasos para Maglev.
