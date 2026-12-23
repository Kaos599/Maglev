---
title: "Mensajes de error de enlaces y archivos"
description: "Soluciona errores de enlaces directos, enlaces compartidos en la nube, transmisiones HLS y DASH, descargas caducadas y respuestas bloqueadas del servidor."
sidebar:
  order: 2
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Mensajes que puedes ver al descargar un enlace directo a un archivo, un enlace compartido en la nube o una transmisión.

Relacionado: [Archivos, enlaces y lotes](/maglev/docs/guides/files-and-links)

## Mensajes

<h3 id="http-status">El servidor devolvió un error</h3>

El sitio web respondió con un código de error en lugar del archivo.

**Qué hacer:** Inténtalo más tarde o abre el enlace en el navegador de Maglev para comprobar si cambió de sitio.

<p class="maglev-err-code">Código: <code>HTTP_STATUS</code></p>

<h3 id="auth-required">Este enlace necesita iniciar sesión</h3>

El servidor exige una cuenta o un inicio de sesión antes de dejar que Maglev descargue este archivo.

**Qué hacer:** Abre la página en tu navegador, inicia sesión y copia un enlace de descarga nuevo si el sitio lo ofrece.

<p class="maglev-err-code">Código: <code>AUTH_REQUIRED</code></p>

<h3 id="link-refused">El sitio rechazó este enlace</h3>

El servidor bloqueó la solicitud de descarga.

**Qué hacer:** Abre la página en el navegador de Maglev y empieza la descarga desde allí.

<p class="maglev-err-code">Código: <code>LINK_REFUSED</code></p>

<h3 id="link-expired">Este enlace de descarga caducó</h3>

Los enlaces de descarga temporales dejan de funcionar al cabo de poco tiempo.

**Qué hacer:** Toca **Actualizar enlace** para pegar un enlace nuevo, o **Empezar de nuevo** para descargar desde el principio.

<p class="maglev-err-code">Código: <code>LINK_EXPIRED</code></p>

<h3 id="file-changed">El archivo cambió en el servidor</h3>

El archivo de este enlace es distinto del que Maglev empezó a descargar.

**Qué hacer:** Toca **Empezar de nuevo** para descargar la copia nueva sin restos.

<p class="maglev-err-code">Código: <code>FILE_CHANGED</code></p>

<h3 id="not-a-file">No es un archivo</h3>

El enlace abrió una página web en lugar de un archivo descargable.

**Qué hacer:** Ábrelo en el navegador de Maglev para encontrar el archivo o el video en la página.

<p class="maglev-err-code">Código: <code>NOT_A_FILE</code></p>

<h3 id="checksum-mismatch">La comprobación del archivo falló</h3>

El archivo descargado no coincide con la suma de comprobación esperada.

**Qué hacer:** Vuelve a descargar el archivo.

<p class="maglev-err-code">Código: <code>CHECKSUM_MISMATCH</code></p>

<h3 id="stalled">La descarga dejó de responder</h3>

No llegaron datos durante demasiado tiempo y Maglev pausó la transferencia.

**Qué hacer:** Comprueba tu conexión y toca **Reanudar**.

<p class="maglev-err-code">Código: <code>STALLED</code></p>

<h3 id="local-redirect">El enlace intentó llegar a tu red local</h3>

Maglev bloqueó una redirección que apuntaba a un dispositivo de tu red doméstica.

**Qué hacer:** Comprueba de dónde viene el enlace antes de volver a intentarlo.

<p class="maglev-err-code">Código: <code>LOCAL_REDIRECT</code></p>

<h3 id="blocked">Enlace bloqueado</h3>

Maglev se negó a abrir o descargar esta dirección.

**Qué hacer:** Comprueba que el enlace empiece por `http://` o `https://`.

<p class="maglev-err-code">Código: <code>BLOCKED</code></p>

<h3 id="share-unsupported">Este enlace compartido no es compatible</h3>

Maglev no puede leer automáticamente este tipo de enlace compartido en la nube.

**Qué hacer:** Ábrelo en el navegador de Maglev y descarga el archivo directamente.

<p class="maglev-err-code">Código: <code>SHARE_UNSUPPORTED</code></p>

<h3 id="share-private">Este enlace compartido es privado</h3>

El archivo o la carpeta está restringido a usuarios con sesión iniciada.

**Qué hacer:** Asegúrate de tener permiso para verlo o ábrelo en un navegador.

<p class="maglev-err-code">Código: <code>SHARE_PRIVATE</code></p>

<h3 id="share-rate-limited">Demasiadas solicitudes a este sitio en la nube</h3>

El servidor en la nube ralentizó temporalmente las descargas de este enlace.

**Qué hacer:** Espera un poco y toca **Reanudar**.

<p class="maglev-err-code">Código: <code>SHARE_RATE_LIMITED</code></p>

<h3 id="stream-protected">Transmisión protegida</h3>

Esta transmisión de video o audio usa protección DRM y no se puede guardar.

**Qué hacer:** Maglev no elude la protección DRM.

<p class="maglev-err-code">Código: <code>STREAM_PROTECTED</code></p>

<h3 id="stream-unsupported">El formato de la transmisión no es compatible</h3>

Maglev no puede guardar este formato de transmisión.

**Qué hacer:** Prueba otra calidad o abre la página en el navegador de Maglev.

<p class="maglev-err-code">Código: <code>STREAM_UNSUPPORTED</code></p>

<h3 id="mux-failed">No se pudo combinar el video y el sonido</h3>

Las dos partes se descargaron, pero unirlas en un solo archivo falló.

**Qué hacer:** Prueba otra calidad o libera espacio de almacenamiento.

<p class="maglev-err-code">Código: <code>MUX_FAILED</code></p>

<h3 id="no-app">Ninguna app puede abrir este archivo</h3>

Ninguna app instalada en tu teléfono se ha registrado para este tipo de archivo.

**Qué hacer:** Busca el archivo en tu gestor de archivos o instala una app que lo abra.

<p class="maglev-err-code">Código: <code>NO_APP</code></p>
