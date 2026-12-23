---
title: "Notificaciones y ejecución en segundo plano"
description: "Mantén las descargas en marcha con la pantalla apagada, elige el aspecto de las notificaciones y usa los controles de notificación y Ajustes rápidos."
sidebar:
  order: 20
---

Maglev ejecuta las descargas en un servicio en primer plano con una notificación persistente. Android exige esa notificación para que el trabajo continúe cuando sales de la app o apagas la pantalla.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Ajustes de Notificaciones: una vista previa del aviso resumen con Pausar todo y Detener Maglev, la elección Un resumen y Una por descarga, Notificación propia para descargas grandes, Alertas de descarga terminada y Progreso en vivo en la barra de estado." width="540" height="1200" loading="lazy" />
</figure>
## Elegir el aspecto de las notificaciones

Abre **Ajustes → Notificaciones**:

- **Aspecto de las descargas en las notificaciones**: **Un resumen** pone todo en una notificación con una barra de progreso. **Una por descarga** da a cada descarga su propia barra, con Pausar y Cancelar, hasta cinco.
- **Notificación propia para descargas grandes**: las descargas de más de 1 GB reciben su propia notificación cuando usas Un resumen.
- **Alertas de descarga terminada**: abre los ajustes de notificaciones de Android para el sonido y el aviso de finalización.
- **Progreso en vivo en la barra de estado** (Android 16 o posterior): abre los ajustes de Live Updates de Android.

La vista previa de la pantalla muestra cada elección tal como se verá.

## Controles en la notificación

La notificación persistente tiene hasta tres acciones:

- **Pausar todo** retiene todas las transferencias activas.
- **Reanudar todo** inicia las transferencias que detuvo Pausar todo. Una descarga que pausaste tú mismo sigue en pausa.
- **Detener modo Boost** aparece mientras Boost está activo.
- **Detener Maglev** cierra el trabajo en segundo plano hasta que vuelvas a abrir la app.

El mosaico de Ajustes rápidos hace lo mismo con un toque: pausar todo mientras algo se ejecuta, reanudar todo mientras está en pausa o abrir Maglev cuando no se ejecuta nada.

## Mantener las descargas en marcha

Si las descargas se detienen con la pantalla apagada:

1. Permite las notificaciones de Maglev. Sin ellas, Android puede detener antes el trabajo en segundo plano.
2. Abre **Ajustes → Apps → Maglev → Batería** de Android y ponlo en **Sin restricciones**.
3. Si el fabricante de tu teléfono añade su propio eliminador de apps, búscalo en [dontkillmyapp.com](https://dontkillmyapp.com).
4. Comprueba que ninguna regla de pausa retiene la transferencia (Solo Wi-Fi, Solo VPN, batería, programación).

Deslizar Maglev fuera de Recientes no detiene las descargas activas. **Detener Maglev** sí lo hace. Consulta [Las descargas se detienen en segundo plano](/maglev/docs/troubleshooting/background) para la lista completa de comprobaciones.

## Después de un reinicio

**Reanudar tras reiniciar** en **Ajustes → Añadir y terminar** decide si Maglev retoma las descargas después de reiniciar el teléfono. **Cerrar al terminar** permite que Maglev se apague solo cuando todo termina.
