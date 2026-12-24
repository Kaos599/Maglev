---
title: "Archivos que ya están en tu teléfono"
description: "Qué comprueba Maglev cuando los archivos de un torrent, enlace o video ya están en la carpeta de descargas, y qué hace cada opción."
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Cuando ya hay archivos con los mismos nombres en la carpeta, Maglev los muestra primero y pregunta antes de cambiar nada.
</div>

Cuando añades un torrent, un enlace o un video y la carpeta ya contiene archivos con los mismos nombres, Maglev mira antes de escribir. Los primeros recuentos salen de los nombres y tamaños; el contenido solo se lee cuando se comprueba un archivo.

## La hoja «archivos ya presentes»

En un torrent, la hoja dice **5 archivos ya presentes** con una línea como **4.2 GB de 21.4 GB**. Ofrece tres opciones:

- **Continuar** comprueba los archivos que están y conserva cada parte que coincide.
- **Nueva carpeta** añade el torrent en otro sitio y deja los archivos antiguos intactos.
- **Ahora no** cierra la hoja. El torrent espera, marcado como **Necesita tu elección**, y **Elegir carpeta** abre la hoja de nuevo. Un enlace o video espera con **Ya presente · elegir** en su tarjeta.

Maglev llega a los archivos de otra app a través del selector de carpetas de Android: los archivos de una instalación anterior pertenecen a otra app, y Android 11 o posterior requiere que permitas la carpeta. **Continuar** abre ese selector (si una carpeta que permitiste ya lo cubre, el selector no se abre). Maglev lee cada archivo con ese permiso, lo copia, comprueba la copia y la sustituye. Los archivos que creó una instalación anterior se quedan como están, así que Maglev pide otra carpeta.

## Comprobar archivos

La página muestra **Comprobando archivos** con una barra como **2.6 GB de 4.2 GB comprobados**. Cada archivo que ya estaba recibe una fila: **Listo**, **Diferente**, **Comprobando** o **Esperando**. Una fila cuenta los archivos que **No están**. **Cancelar** descarta la copia en curso, deja su original tal como estaba y conserva los archivos ya adoptados.

Si una copia no cabe, Maglev muestra **No se pueden usar estos archivos** con el motivo, como **No hay espacio suficiente · 3.1 GB más**, y ofrece **Nueva carpeta** o **Ahora no**.

## Los archivos son diferentes

Cuando había archivos pero no coinciden con nada, la hoja los enumera y dice **2 archivos son diferentes**. Eliges:

- **Omitirlos** deja los archivos exactamente como están y los marca como **Omitido**. Todo lo demás se descarga.
- **Reemplazar** los borra de tu teléfono y los descarga de nuevo.
- **Nueva carpeta** añade el torrent en otra carpeta.

Los archivos que difieren nunca se sobrescriben ni se borran sin tu respuesta. Si otra app vuelve a crear un archivo con un nombre que Maglev acaba de adoptar, Maglev guarda su copia al lado y la hoja dice **La copia de Maglev se guarda como ...**.

Un enlace o video funciona igual: **Ya descargado** o **Mismo nombre ya presente**, con **Conservar archivo** o **Descargar de nuevo**; **Parte ya presente**, con **Continuar** o **Empezar de nuevo**. **Descargar de nuevo** guarda una copia con un nombre nuevo.

## Prioridad de archivos: Primero, Normal, Omitir

En la pestaña Archivos de un torrent, selecciona archivos, o toca uno que no esté terminado, y elige **Primero**, **Normal** u **Omitir**.

- **Primero** se obtiene antes que los demás archivos: un turno anterior, no más velocidad.
- **Normal** se descarga en el orden del torrent con el resto.
- **Omitir** deja el archivo en tu teléfono y detiene su descarga. **Quitar** lo borra.

Los cambios se aplican al momento. Un archivo terminado no se puede omitir: Maglev lo dice y señala **Quitar**. Al menos un archivo debe seguir incluido.

## Quitar archivos

**Quitar** en la barra de selección, o **Quitar archivo** en la hoja de un archivo, pregunta primero: **¿Quitar 2 archivos?** con **Borra 1.4 GB de tu teléfono y detiene su descarga. Los demás archivos siguen.** Esto borra datos y no se puede deshacer. El torrent sigue en Transferencias con esos archivos omitidos.

Quitar la descarga completa es algo aparte: una descarga terminada ofrece **Quitar (conservar archivo)** o **Quitar y borrar archivo**, y luego pregunta otra vez con **¿Borrar el archivo?**; un torrent ofrece **Quitar de la lista** o **Borrar con archivos**.

## Volver a comprobar

Cuando los archivos de un torrent terminado cambian en el disco, Maglev lo retiene y muestra **Los archivos cambiaron después de descargarlos. ¿Volver a comprobar antes de compartirlos?** con **Volver a comprobar** y **Dejar de compartir**. **Volver a comprobar** comprueba otra vez cada pieza: las piezas que ya no coinciden se descargan de nuevo y se levanta la retención. También es la salida cuando se borraron archivos fuera de Maglev: los archivos que faltan se descargan de nuevo. También lo encuentras en **Más opciones** → **Corregir problemas…** → **Volver a comprobar archivos**. Está desactivado mientras se ejecuta una comprobación, mientras se mueven archivos y cuando falta la tarjeta SD.
