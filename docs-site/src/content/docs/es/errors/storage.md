---
title: "Mensajes de error de almacenamiento"
description: "Soluciona errores de almacenamiento de Maglev: falta de espacio, límite de 4 GB de FAT32 en tarjetas SD, carpetas ausentes y permisos de Android."
sidebar:
  order: 4
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Mensajes sobre cómo guardar archivos, el espacio libre, las tarjetas SD o los permisos de carpetas.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

## Mensajes

<h3 id="disk-full">Almacenamiento lleno</h3>

Tu teléfono no tiene suficiente espacio libre para esta descarga.

**Qué hacer:** Libera espacio desde el aviso de almacenamiento o elimina archivos antiguos, y luego reanuda.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

<p class="maglev-err-code">Código: <code>DISK_FULL</code></p>

<h3 id="permission">No se puede guardar en esta carpeta</h3>

Android retiró el acceso de Maglev a la carpeta de descargas seleccionada.

**Qué hacer:** Toca **Elegir carpeta otra vez** y elige tu carpeta.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

<p class="maglev-err-code">Código: <code>PERMISSION</code></p>

<h3 id="storage-unavailable">El almacenamiento no está disponible</h3>

La carpeta o la tarjeta SD seleccionada está desmontada o desconectada.

**Qué hacer:** Vuelve a insertar la tarjeta SD o toca **Elegir carpeta otra vez** para volver a `Download/Maglev`.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

<p class="maglev-err-code">Código: <code>STORAGE_UNAVAILABLE</code></p>

<h3 id="file-too-large">El archivo es demasiado grande para este almacenamiento</h3>

Las tarjetas SD FAT32 más antiguas no pueden guardar un solo archivo de más de 4 GB.

**Qué hacer:** Guarda la descarga en el almacenamiento interno (`Download/Maglev`).

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

<p class="maglev-err-code">Código: <code>FILE_TOO_LARGE</code></p>

<h3 id="copy-failed">No se pudo copiar el archivo a tu carpeta</h3>

Maglev terminó la descarga, pero no pudo moverla a la carpeta que elegiste.

**Qué hacer:** Comprueba el espacio libre y los permisos de la carpeta, y toca **Reintentar**.

<p class="maglev-err-code">Código: <code>COPY_FAILED</code></p>
