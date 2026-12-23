---
title: "Mensajes de error de torrents"
description: "Soluciona los mensajes de error al añadir o descargar un torrent o enlace magnet en Maglev, incluidos enlaces no válidos, fallos de tracker y pares atascados."
sidebar:
  order: 3
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Mensajes que puedes ver al añadir un enlace magnet o un archivo `.torrent`, o mientras se ejecuta un torrent.

Relacionado: [Torrents y enlaces magnet](/maglev/docs/guides/torrents) · [Velocidad, cola y uso compartido](/maglev/docs/guides/speed-and-seeding)

## Mensajes

<h3 id="invalid-source">Ese enlace no es un torrent válido</h3>

El enlace magnet o el archivo `.torrent` está incompleto o no se puede leer.

**Qué hacer:** Copia el enlace magnet completo o vuelve a descargar el archivo `.torrent`.

<p class="maglev-err-code">Código: <code>INVALID_SOURCE</code></p>

<h3 id="file-unreadable">No se pudo leer ese archivo</h3>

El archivo `.torrent` no se pudo abrir o interpretar.

**Qué hacer:** Vuelve a descargar el archivo `.torrent` y compártelo o ábrelo con Maglev.

<p class="maglev-err-code">Código: <code>FILE_UNREADABLE</code></p>

<h3 id="duplicate">Ya está en tu lista</h3>

Este torrent ya está en Transferencias.

**Qué hacer:** Ábrelo desde Transferencias en lugar de añadirlo otra vez.

<p class="maglev-err-code">Código: <code>DUPLICATE</code></p>

<h3 id="metadata-timeout">Ningún par respondió con la lista de archivos</h3>

Maglev esperó a que alguien que comparte este torrent enviara su lista de archivos, y nadie respondió.

**Qué hacer:** Déjalo funcionando unos minutos, comprueba tu red o VPN, o prueba un torrent con más pares.

<p class="maglev-err-code">Código: <code>METADATA_TIMEOUT</code></p>

<h3 id="tracker">Problema con el tracker</h3>

Un tracker no respondió o devolvió un error.

**Qué hacer:** Los torrents aún pueden encontrar pares por otros trackers o por DHT. Consulta la pestaña **Trackers** para más detalles.

<p class="maglev-err-code">Código: <code>TRACKER</code></p>

<h3 id="files-missing">Faltan archivos</h3>

Los archivos descargados se movieron, renombraron o eliminaron fuera de Maglev.

**Qué hacer:** Toca **Volver a comprobar** si los devolviste a su sitio, o elimina el torrent.

<p class="maglev-err-code">Código: <code>FILES_MISSING</code></p>
