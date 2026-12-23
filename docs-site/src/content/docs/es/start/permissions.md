---
title: "Permisos y primer inicio"
description: "Descubre qué piden las pantallas de permisos del primer inicio de Maglev en Android, qué pasa si permites u omites cada una, y dónde cambiarlas después."
sidebar:
  order: 2
---

La primera vez que abres Maglev, unas pantallas breves configuran las notificaciones, la carpeta de descargas, la ejecución en segundo plano y los datos móviles. Puedes aceptar cada una o seguir adelante, y cada elección se puede cambiar después.

## Los pasos, en orden

1. **Bienvenida.** **Empezar** pasa al siguiente paso. **Saltar configuración** termina la configuración de inmediato y mantiene los ajustes predeterminados.

2. **Notificaciones** (solo Android 13 o posterior). Maglev pide permiso para avisarte cuando termina una descarga y mostrar su progreso. **Permitir** abre el aviso de notificaciones de Android. **Ahora no** continúa sin ello. En Android 12 y anteriores este paso no aparece, porque esas versiones no tienen un permiso de notificaciones que pedir.

3. **Carpeta de descargas.** La pantalla muestra dónde van los archivos terminados, `Download/Maglev` de forma predeterminada. **Usar esta carpeta** la mantiene. **Elegir otra…** abre el selector de carpetas de Android. **Saltar** mantiene la carpeta actual. En Android 10 y anteriores, **Usar esta carpeta** también pide acceso al almacenamiento, porque guardar en una carpeta pública lo necesita. Si lo rechazas, el paso muestra un aviso y sigue abierto. Si no se puede escribir directamente en la carpeta que eliges, Maglev copia cada archivo a ella cuando el archivo termina, y la pantalla lo indica.

4. **Seguir ejecutándose.** Android puede detener las descargas para ahorrar batería. **Permitir** abre los ajustes de batería de Android con una solicitud para excluir a Maglev, de modo que las descargas puedan seguir en segundo plano. **Saltar** deja el ajuste como está.

5. **Datos móviles.** Elige **Solo Wi-Fi** o **Wi-Fi y datos móviles** y toca **Continuar**. Al principio está seleccionado **Wi-Fi y datos móviles**. **Solo Wi-Fi** hace que las descargas esperen hasta que estés en Wi-Fi. **Continuar** guarda la elección y termina la configuración.

## Cómo se ven las pantallas

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="Primer inicio: Descarga casi cualquier enlace, con Empezar y Saltar configuración." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="El paso de notificaciones: Entérate cuando termine, con Permitir y Ahora no." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="El paso de la carpeta de descargas: Download/Maglev, con Usar esta carpeta, Elegir otra… y Saltar." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="El paso de seguir ejecutándose: Seguir ejecutándose, con Permitir y Saltar." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="El paso de datos móviles: Solo Wi-Fi o Wi-Fi y datos móviles, con Continuar." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Si tocas Ahora no o Saltar

- Notificaciones: Maglev no puede mostrar el progreso de las descargas ni los avisos de descarga terminada, y Android no muestra la notificación de su servicio de descargas. Las descargas siguen funcionando mientras la app está abierta, pero Android tiene más probabilidades de detenerlas en segundo plano.
- Carpeta de descargas: Maglev mantiene la carpeta que ya se muestra en la pantalla.
- Seguir ejecutándose: nada cambia, y Android puede detener las descargas mientras el teléfono está inactivo.
- **Saltar configuración** en la bienvenida: se aplican todos los valores predeterminados, incluidas las descargas con datos móviles.

## Cambiar una elección después

- Notificaciones: Ajustes de Android → Apps → Maglev → Notificaciones.
- Batería: Ajustes de Android → Apps → Maglev → Batería, y luego permite el uso en segundo plano sin restricciones. La etiqueta exacta depende de tu versión de Android.
- Carpeta de descargas: en Maglev, Ajustes → Almacenamiento.
- Datos móviles: en Maglev, Ajustes → Red → Solo Wi-Fi.
- Acceso al almacenamiento en Android 10 y anteriores: Ajustes de Android → Apps → Maglev → Permisos → Almacenamiento.
