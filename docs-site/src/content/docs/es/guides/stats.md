---
title: "Estadísticas e historial de descargas"
description: "Consulta lo que descargaste en Maglev, los datos totales ahorrados, el desglose por fuente y los récords, y elige cuánto tiempo conserva Maglev el historial local."
sidebar:
  order: 28
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Estadísticas suma lo que descargaste en este teléfono: bytes, tiempo, fuentes, velocidades, anuncios bloqueados y récords. Nada sale del teléfono.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/stats-01-overview.webp" alt="Estadísticas en Semana y Resumen: 0 B descargados, el gráfico de ciudad de píxeles con el tren en hoy, y los mosaicos Terminadas, Tiempo invertido, Mejor lugar y Bloqueados." width="540" height="1200" loading="lazy" />
</figure>

Estadísticas es el registro de tus descargas en este teléfono: cuánto entró, de dónde, con qué rapidez y qué bloqueó el navegador. Se lee de tablas locales y no se envía nada a ninguna parte.

## Qué cuenta Estadísticas

Maglev guarda una fila por cada descarga terminada: tamaño, tiempo empleado, bytes por Wi-Fi y móviles, reintentos, tipo, nombre de archivo, fuente, nombre del sitio (solo el host), formato y duración. Las filas se conservan un año.

También guarda totales diarios (bytes, terminadas, fallidas, tiempo invertido y anuncios y rastreadores bloqueados como una cifra global) y totales mensuales, donde se acumulan las filas de más de un año.

Los nombres de archivo se quedan en el teléfono. Las direcciones de páginas, los títulos de páginas y las palabras de búsqueda nunca se guardan.

## Elegir un rango

Elige **Semana**, **Mes**, **Año** o **Todo** arriba. Una semana empieza el lunes. Las flechas avanzan un rango atrás o adelante, deteniéndose en tu primer día registrado y en hoy. Para una semana, un mes o un año, la cifra grande es lo que descargaste en ese rango, comparado con el rango anterior.

## Las seis secciones

Seis etiquetas están bajo el rango: **Resumen**, **Carga**, **Guardado**, **Velocidad**, **Bloqueador** y **Récords**.

- **Resumen** es la ciudad de píxeles. Cada edificio es un día (Semana y Mes), una semana (Año) o un mes (Todo); cuanto más alto, más se descargó. Arrastra el tren por el raíl, o usa las flechas, para leer uno. Los cuatro mosaicos de abajo abren sus secciones: **Terminadas** (con fallidas), **Tiempo invertido** mientras se descarga, **Mejor lugar** (su parte de bytes terminados) y **Bloqueados** (anuncios y rastreadores).
- **Carga** muestra de dónde vinieron las descargas terminadas: **Torrents**, **Sitios de video**, **Enlaces de archivos**, **Navegador**, **Debrid**, **Compartido a Maglev** o **Desconocido** para las antiguas. Cambia entre **Tamaño** y **Recuento**. **Mejores estaciones** clasifica los sitios de la misma forma; un torrent no tiene sitio y queda fuera.
- **Guardado** es lo que fueron las descargas: tiempo de **Video** de sitios de video, **Canciones** y álbumes, **Fotos** y **Otros archivos**. También enumera los poseedores de récords como **Más grande** y **Mayor espera**, sin mostrar nombres, y la **Calidad y formato** que más eliges.
- **Velocidad** muestra tu velocidad máxima, la velocidad media por fuente y el modo Boost cuando lo has usado, dividido en bytes de **Wi-Fi** y **Móviles**. **Día y hora más ocupados** es un mapa de calor que puedes tocar o arrastrar, y un histograma agrupa las descargas por velocidad en MB/s.
- **Bloqueador** cuenta lo que detuvo el bloqueador de anuncios del navegador: **Anuncios**, **Rastreadores** y avisos de cookies, en total y nunca por sitio. **Datos no cargados** y **Tiempo no esperado** son estimaciones, de unos 24 KB y 0,3 segundos por petición bloqueada, y **Cómo funcionan las estimaciones** explica la suma.
- **Récords** guarda tu racha, los billetes de hitos como tus primeros 100 GB o 1000 descargas (los bloqueados muestran el progreso), la tarjeta **Año en revisión** y el **Panel de salidas** de cifras sin procesar para el rango.

## Conservar o olvidar las estadísticas

El menú ⋮ abre **Opciones de estadísticas**:

- **Conservar estadísticas** activa o desactiva el recuento. Desactivado, no se registra nada nuevo; lo guardado se queda hasta que lo olvides.
- **Compartir tarjeta del año** aparece cuando se ofrece la tarjeta del año.
- **Qué conserva Estadísticas** enumera qué se almacena y durante cuánto tiempo.
- **Olvidar historial** elimina cada descarga, día y mes registrados después de que confirmes. Tus archivos descargados se quedan y no se puede deshacer.

Con las estadísticas desactivadas, la pantalla muestra **Las estadísticas están desactivadas** y un botón **Activar estadísticas**.

## Año en revisión

Del 1 de diciembre al 31 de enero, Maglev ofrece una tarjeta del año: **Compartir tarjeta** en **Récords**, o **Compartir tarjeta del año** en el menú ⋮. Elige qué muestra en **Mostrar en la tarjeta** y luego toca **Compartir imagen**. La imagen se dibuja en el teléfono y solo sale cuando eliges una app en la hoja de compartir de Android. Contiene cantidades y como máximo un nombre de sitio, nunca títulos, nombres de archivo, direcciones de páginas ni palabras de búsqueda.

## Estadísticas en una copia de seguridad

En **Ajustes → Copia de seguridad y restauración**, activa **Incluir estadísticas** antes de exportar. Al restaurar, la vista previa también tiene un interruptor **Estadísticas**. Las estadísticas incluyen los nombres de lo que descargaste y los sitios de donde vino, así que déjalas fuera si no compartirías ese archivo.
