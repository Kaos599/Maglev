---
title: "Mensajes de error de sitios de video"
description: "Soluciona los errores cuando Maglev lee o descarga de sitios de video: enlaces no compatibles, avisos de inicio de sesión, límites y videos bloqueados."
sidebar:
  order: 1
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Busca el mensaje que Maglev mostró al comprobar o descargar un enlace de video.

Relacionado: [Videos y audio](/maglev/docs/guides/video-and-audio) · [Iniciar sesión para videos solo para cuentas](/maglev/docs/guides/sign-in)

## Mensajes

<h3 id="site-not-supported">Aquí no hay ningún video que Maglev pueda leer. Ábrelo en el navegador de Maglev para encontrar el video.</h3>

El lector de video de Maglev no reconoció un video compatible en este enlace.

**Qué hacer:** Abre el enlace en la pestaña **Navegador** de Maglev, reproduce el video y comprueba **Buscar videos**.

<p class="maglev-err-code">Código: <code>SITE_NOT_SUPPORTED</code></p>

<h3 id="site-needs-login">Este sitio solo muestra este video a quienes han iniciado sesión.</h3>

El sitio oculta este video tras una comprobación de cuenta.

**Qué hacer:** Inicia sesión en **Ajustes → Sitios de video → Sitios que usan tu cuenta** y vuelve a intentarlo. Las pestañas privadas no envían cookies de cuenta.

<p class="maglev-err-code">Código: <code>SITE_NEEDS_LOGIN</code></p>

<h3 id="site-failed">No se pudo leer este video. Inténtalo de nuevo.</h3>

Maglev no pudo terminar de leer los detalles del video en este sitio.

**Qué hacer:** Toca **Reintentar**. Si sigue fallando, ejecuta **Ajustes → Sitios de video → Actualizar ahora**.

<p class="maglev-err-code">Código: <code>SITE_FAILED</code></p>

<h3 id="site-no-video">No hay ningún video en esta publicación. Ábrela en el navegador de Maglev para verla.</h3>

Este enlace apunta a una publicación sin video descargable (por ejemplo, solo texto o imágenes).

**Qué hacer:** Abre la página en la pestaña **Navegador** de Maglev para ver qué contiene.

<p class="maglev-err-code">Código: <code>SITE_NO_VIDEO</code></p>

<h3 id="site-no-format">El sitio lo ofrece de una forma que Maglev aún no puede guardar. Ábrelo en el navegador de Maglev para buscar otra copia.</h3>

El sitio solo ofreció formatos de video que Maglev no puede guardar ahora mismo.

**Qué hacer:** Actualiza el soporte de video en **Ajustes → Sitios de video** o abre la página en la pestaña **Navegador** de Maglev.

<p class="maglev-err-code">Código: <code>SITE_NO_FORMAT</code></p>

<h3 id="video-sites-unavailable">Los sitios de video no están disponibles en esta compilación.</h3>

El soporte de sitios de video falta o está desactivado en esta compilación de Maglev.

**Qué hacer:** Instala un APK oficial desde [Instalar Maglev](/maglev/docs/start/install).

<p class="maglev-err-code">Código: <code>VIDEO_SITES_UNAVAILABLE</code></p>

<h3 id="video-sites-outdated">El soporte de video sigue usando la versión que venía con la app y los sitios la rechazan. Maglev descarga la nueva solo por Wi-Fi, o toca Actualizar ahora.</h3>

El lector de video incluido es más antiguo de lo que el sitio exige ahora.

**Qué hacer:** Conéctate a Wi-Fi y deja que Maglev se actualice solo, o toca **Actualizar ahora** en **Ajustes → Sitios de video**.

<p class="maglev-err-code">Código: <code>VIDEO_SITES_OUTDATED</code></p>

<h3 id="site-stream-only">Este sitio envía el video en fragmentos pequeños. Ábrelo en el navegador de Maglev, reprodúcelo y toca el video en Buscar videos.</h3>

Este sitio entrega el video en pequeños fragmentos de transmisión en lugar de un archivo directo.

**Qué hacer:** Abre la página en la pestaña **Navegador** de Maglev, pulsa reproducir y toca el video dentro de **Buscar videos**.

<p class="maglev-err-code">Código: <code>SITE_STREAM_ONLY</code></p>

<h3 id="site-protected">El sitio bloquea este video, así que Maglev no puede guardarlo.</h3>

El video usa protección DRM, así que no se puede guardar.

**Qué hacer:** Maglev no elude la protección DRM.

<p class="maglev-err-code">Código: <code>SITE_PROTECTED</code></p>

<h3 id="site-unavailable">Puede ser privado, haberse eliminado o estar bloqueado donde estás.</h3>

El video puede ser privado, haberse eliminado o estar bloqueado en tu región.

**Qué hacer:** Abre el enlace en un navegador para comprobar que sigue siendo público y está disponible.

<p class="maglev-err-code">Código: <code>SITE_UNAVAILABLE</code></p>

<h3 id="site-upcoming">Inténtalo de nuevo cuando se publique.</h3>

Este video o estreno aún no ha empezado.

**Qué hacer:** Espera a que se publique y vuelve a intentarlo.

<p class="maglev-err-code">Código: <code>SITE_UPCOMING</code></p>

<h3 id="stream-live">Maglev podrá guardarlo cuando termine la transmisión.</h3>

Esta es una transmisión en vivo activa.

**Qué hacer:** Espera a que termine la transmisión y vuelve a intentarlo.

<p class="maglev-err-code">Código: <code>STREAM_LIVE</code></p>

<h3 id="playlist-empty">Está vacía, o todos sus videos son privados o se han eliminado.</h3>

La lista de reproducción no tiene videos públicos que Maglev pueda leer.

**Qué hacer:** Comprueba en un navegador que la lista es pública y contiene videos.

<p class="maglev-err-code">Código: <code>PLAYLIST_EMPTY</code></p>

<h3 id="read-timeout">El sitio no respondió a tiempo. Inténtalo de nuevo.</h3>

El sitio web tardó demasiado en responder.

**Qué hacer:** Comprueba tu conexión a internet y toca **Reintentar**.

<p class="maglev-err-code">Código: <code>READ_TIMEOUT</code></p>

<h3 id="lan-address">Maglev no lee video de direcciones de tu propia red.</h3>

Maglev no obtiene páginas de video de direcciones de tu red doméstica.

**Qué hacer:** Usa un enlace público de internet, o abre las direcciones locales directamente si lo necesitas.

<p class="maglev-err-code">Código: <code>LAN_ADDRESS</code></p>

<h3 id="site-snapchat-down">Snapchat no funciona ahora mismo. Maglev actualiza su lector de video solo, así que inténtalo más tarde.</h3>

Snapchat cambió su sitio y el lector no puede leerlo ahora mismo.

**Qué hacer:** Espera a la actualización automática del soporte de video de Maglev y vuelve a intentarlo más tarde.

<p class="maglev-err-code">Código: <code>SITE_SNAPCHAT_DOWN</code></p>

<h3 id="site-snapchat-story">Las historias y los perfiles de Snapchat no se pueden guardar.</h3>

Las historias y los perfiles de Snapchat no son compatibles.

**Qué hacer:** Prueba mejor con un enlace directo a un video de Spotlight.

<p class="maglev-err-code">Código: <code>SITE_SNAPCHAT_STORY</code></p>

<h3 id="site-sign-in-refused">Tu cuenta no puede ver este video. Puede que sea solo para miembros o privado.</h3>

Tu cuenta con sesión iniciada no tiene permiso para ver este video.

**Qué hacer:** Confirma en un navegador que tu cuenta puede verlo.

<p class="maglev-err-code">Código: <code>SITE_SIGN_IN_REFUSED</code></p>

<h3 id="site-blocked-with-sign-in">YouTube bloqueó este video incluso con tu cuenta. Volver a iniciar sesión no ayudará. Inténtalo más tarde.</h3>

El sitio bloqueó la solicitud incluso con tu cuenta conectada.

**Qué hacer:** Prueba otra red o desactiva tu VPN y vuelve a intentarlo.

<p class="maglev-err-code">Código: <code>SITE_BLOCKED_WITH_SIGN_IN</code></p>

<h3 id="site-rate-limited">YouTube está limitando tu cuenta o conexión hasta una hora. Inténtalo más tarde.</h3>

El sitio ralentizó temporalmente las solicitudes de tu cuenta o red.

**Qué hacer:** Espera un poco antes de volver a intentarlo o desactiva tu VPN.

<p class="maglev-err-code">Código: <code>SITE_RATE_LIMITED</code></p>

<h3 id="sign-in-private">Desactiva la navegación privada para usar tu cuenta. En este teléfono, desactivarla también cierra tu sesión en todos los sitios del navegador de Maglev.</h3>

Las pestañas de navegación privada nunca envían ni guardan cookies de cuenta.

**Qué hacer:** Usa una pestaña normal o **Ajustes → Sitios de video → Sitios que usan tu cuenta**.

<p class="maglev-err-code">Código: <code>SIGN_IN_PRIVATE</code></p>

<h3 id="sign-in-browser-unsupported">El navegador de Maglev no puede compartir su inicio de sesión en este teléfono.</h3>

Maglev no pudo completar el inicio de sesión en este sitio desde su navegador integrado.

**Qué hacer:** Importa un archivo de cookies en **Ajustes → Sitios de video → Sitios que usan tu cuenta** solo si confías en su origen.

<p class="maglev-err-code">Código: <code>SIGN_IN_BROWSER_UNSUPPORTED</code></p>

<h3 id="sign-in-missing">Este sitio solo muestra este video a quienes han iniciado sesión.</h3>

No se encontró ninguna sesión iniciada guardada para este sitio.

**Qué hacer:** Inicia sesión en **Ajustes → Sitios de video → Sitios que usan tu cuenta**.

<p class="maglev-err-code">Código: <code>SIGN_IN_MISSING</code></p>

<h3 id="sign-in-file-unreadable">Maglev ya no puede abrir el archivo de cookies que importaste.</h3>

No se pudo leer el archivo de cookies seleccionado.

**Qué hacer:** Elige un archivo `.txt` de cookies válido y vuelve a intentarlo.

<p class="maglev-err-code">Código: <code>SIGN_IN_FILE_UNREADABLE</code></p>

<h3 id="sign-in-unavailable">Maglev no pudo usar tu cuenta ahora mismo. Inténtalo de nuevo.</h3>

El soporte para iniciar sesión con una cuenta no está disponible ahora mismo.

**Qué hacer:** Reinicia Maglev o busca una actualización de la app.

<p class="maglev-err-code">Código: <code>SIGN_IN_UNAVAILABLE</code></p>

<h3 id="network">Conéctate a internet y vuelve a intentarlo.</h3>

Maglev no pudo llegar al sitio con tu conexión actual.

**Qué hacer:** Comprueba tu Wi-Fi, tus datos móviles o tu VPN y toca **Reintentar**.

<p class="maglev-err-code">Código: <code>NETWORK</code></p>

<h3 id="site-js-engine-failed">YouTube necesita una parte de Maglev que no funciona en este teléfono. Reinstalar Maglev puede solucionarlo.</h3>

El asistente necesario para leer la página de este sitio se detuvo inesperadamente.

**Qué hacer:** Inténtalo de nuevo y actualiza el soporte de video en **Ajustes → Sitios de video**.

<p class="maglev-err-code">Código: <code>SITE_JS_ENGINE_FAILED</code></p>

<h3 id="site-blocks-reader">Este sitio no deja que Maglev lea esta página ahora mismo. Ábrela mejor en el navegador de Maglev.</h3>

<p class="maglev-err-code">Código: <code>SITE_BLOCKS_READER</code></p>
