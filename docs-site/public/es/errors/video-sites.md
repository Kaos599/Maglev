# Mensajes de error de sitios de video

_Soluciona los errores cuando Maglev lee o descarga de sitios de video: enlaces no compatibles, avisos de inicio de sesión, límites y videos bloqueados._

Busca el mensaje que Maglev mostró al comprobar o descargar un enlace de video.

Relacionado: [Videos y audio](/maglev/docs/guides/video-and-audio) · [Iniciar sesión para videos solo para cuentas](/maglev/docs/guides/sign-in)

## Mensajes

### Aquí no hay ningún video que Maglev pueda leer. Ábrelo en el navegador de Maglev para encontrar el video.

El lector de video de Maglev no reconoció un video compatible en este enlace.

**Qué hacer:** Abre el enlace en la pestaña **Navegador** de Maglev, reproduce el video y comprueba **Buscar videos**.

Código: SITE_NOT_SUPPORTED

### Este sitio solo muestra este video a quienes han iniciado sesión.

El sitio oculta este video tras una comprobación de cuenta.

**Qué hacer:** Inicia sesión en **Ajustes → Sitios de video → Sitios que usan tu cuenta** y vuelve a intentarlo. Las pestañas privadas no envían cookies de cuenta.

Código: SITE_NEEDS_LOGIN

### No se pudo leer este video. Inténtalo de nuevo.

Maglev no pudo terminar de leer los detalles del video en este sitio.

**Qué hacer:** Toca **Reintentar**. Si sigue fallando, ejecuta **Ajustes → Sitios de video → Actualizar ahora**.

Código: SITE_FAILED

### No hay ningún video en esta publicación. Ábrela en el navegador de Maglev para verla.

Este enlace apunta a una publicación sin video descargable (por ejemplo, solo texto o imágenes).

**Qué hacer:** Abre la página en la pestaña **Navegador** de Maglev para ver qué contiene.

Código: SITE_NO_VIDEO

### El sitio lo ofrece de una forma que Maglev aún no puede guardar. Ábrelo en el navegador de Maglev para buscar otra copia.

El sitio solo ofreció formatos de video que Maglev no puede guardar ahora mismo.

**Qué hacer:** Actualiza el soporte de video en **Ajustes → Sitios de video** o abre la página en la pestaña **Navegador** de Maglev.

Código: SITE_NO_FORMAT

### Los sitios de video no están disponibles en esta compilación.

El soporte de sitios de video falta o está desactivado en esta compilación de Maglev.

**Qué hacer:** Instala un APK oficial desde [Instalar Maglev](/maglev/docs/start/install).

Código: VIDEO_SITES_UNAVAILABLE

### El soporte de video sigue usando la versión que venía con la app y los sitios la rechazan. Maglev descarga la nueva solo por Wi-Fi, o toca Actualizar ahora.

El lector de video incluido es más antiguo de lo que el sitio exige ahora.

**Qué hacer:** Conéctate a Wi-Fi y deja que Maglev se actualice solo, o toca **Actualizar ahora** en **Ajustes → Sitios de video**.

Código: VIDEO_SITES_OUTDATED

### Este sitio envía el video en fragmentos pequeños. Ábrelo en el navegador de Maglev, reprodúcelo y toca el video en Buscar videos.

Este sitio entrega el video en pequeños fragmentos de transmisión en lugar de un archivo directo.

**Qué hacer:** Abre la página en la pestaña **Navegador** de Maglev, pulsa reproducir y toca el video dentro de **Buscar videos**.

Código: SITE_STREAM_ONLY

### El sitio bloquea este video, así que Maglev no puede guardarlo.

El video usa protección DRM, así que no se puede guardar.

**Qué hacer:** Maglev no elude la protección DRM.

Código: SITE_PROTECTED

### Puede ser privado, haberse eliminado o estar bloqueado donde estás.

El video puede ser privado, haberse eliminado o estar bloqueado en tu región.

**Qué hacer:** Abre el enlace en un navegador para comprobar que sigue siendo público y está disponible.

Código: SITE_UNAVAILABLE

### Inténtalo de nuevo cuando se publique.

Este video o estreno aún no ha empezado.

**Qué hacer:** Espera a que se publique y vuelve a intentarlo.

Código: SITE_UPCOMING

### Maglev podrá guardarlo cuando termine la transmisión.

Esta es una transmisión en vivo activa.

**Qué hacer:** Espera a que termine la transmisión y vuelve a intentarlo.

Código: STREAM_LIVE

### Está vacía, o todos sus videos son privados o se han eliminado.

La lista de reproducción no tiene videos públicos que Maglev pueda leer.

**Qué hacer:** Comprueba en un navegador que la lista es pública y contiene videos.

Código: PLAYLIST_EMPTY

### El sitio no respondió a tiempo. Inténtalo de nuevo.

El sitio web tardó demasiado en responder.

**Qué hacer:** Comprueba tu conexión a internet y toca **Reintentar**.

Código: READ_TIMEOUT

### Maglev no lee video de direcciones de tu propia red.

Maglev no obtiene páginas de video de direcciones de tu red doméstica.

**Qué hacer:** Usa un enlace público de internet, o abre las direcciones locales directamente si lo necesitas.

Código: LAN_ADDRESS

### Snapchat no funciona ahora mismo. Maglev actualiza su lector de video solo, así que inténtalo más tarde.

Snapchat cambió su sitio y el lector no puede leerlo ahora mismo.

**Qué hacer:** Espera a la actualización automática del soporte de video de Maglev y vuelve a intentarlo más tarde.

Código: SITE_SNAPCHAT_DOWN

### Las historias y los perfiles de Snapchat no se pueden guardar.

Las historias y los perfiles de Snapchat no son compatibles.

**Qué hacer:** Prueba mejor con un enlace directo a un video de Spotlight.

Código: SITE_SNAPCHAT_STORY

### Tu cuenta no puede ver este video. Puede que sea solo para miembros o privado.

Tu cuenta con sesión iniciada no tiene permiso para ver este video.

**Qué hacer:** Confirma en un navegador que tu cuenta puede verlo.

Código: SITE_SIGN_IN_REFUSED

### YouTube bloqueó este video incluso con tu cuenta. Volver a iniciar sesión no ayudará. Inténtalo más tarde.

El sitio bloqueó la solicitud incluso con tu cuenta conectada.

**Qué hacer:** Prueba otra red o desactiva tu VPN y vuelve a intentarlo.

Código: SITE_BLOCKED_WITH_SIGN_IN

### YouTube está limitando tu cuenta o conexión hasta una hora. Inténtalo más tarde.

El sitio ralentizó temporalmente las solicitudes de tu cuenta o red.

**Qué hacer:** Espera un poco antes de volver a intentarlo o desactiva tu VPN.

Código: SITE_RATE_LIMITED

### Desactiva la navegación privada para usar tu cuenta. En este teléfono, desactivarla también cierra tu sesión en todos los sitios del navegador de Maglev.

Las pestañas de navegación privada nunca envían ni guardan cookies de cuenta.

**Qué hacer:** Usa una pestaña normal o **Ajustes → Sitios de video → Sitios que usan tu cuenta**.

Código: SIGN_IN_PRIVATE

### El navegador de Maglev no puede compartir su inicio de sesión en este teléfono.

Maglev no pudo completar el inicio de sesión en este sitio desde su navegador integrado.

**Qué hacer:** Importa un archivo de cookies en **Ajustes → Sitios de video → Sitios que usan tu cuenta** solo si confías en su origen.

Código: SIGN_IN_BROWSER_UNSUPPORTED

### Este sitio solo muestra este video a quienes han iniciado sesión.

No se encontró ninguna sesión iniciada guardada para este sitio.

**Qué hacer:** Inicia sesión en **Ajustes → Sitios de video → Sitios que usan tu cuenta**.

Código: SIGN_IN_MISSING

### Maglev ya no puede abrir el archivo de cookies que importaste.

No se pudo leer el archivo de cookies seleccionado.

**Qué hacer:** Elige un archivo `.txt` de cookies válido y vuelve a intentarlo.

Código: SIGN_IN_FILE_UNREADABLE

### Maglev no pudo usar tu cuenta ahora mismo. Inténtalo de nuevo.

El soporte para iniciar sesión con una cuenta no está disponible ahora mismo.

**Qué hacer:** Reinicia Maglev o busca una actualización de la app.

Código: SIGN_IN_UNAVAILABLE

### Conéctate a internet y vuelve a intentarlo.

Maglev no pudo llegar al sitio con tu conexión actual.

**Qué hacer:** Comprueba tu Wi-Fi, tus datos móviles o tu VPN y toca **Reintentar**.

Código: NETWORK

### YouTube necesita una parte de Maglev que no funciona en este teléfono. Reinstalar Maglev puede solucionarlo.

El asistente necesario para leer la página de este sitio se detuvo inesperadamente.

**Qué hacer:** Inténtalo de nuevo y actualiza el soporte de video en **Ajustes → Sitios de video**.

Código: SITE_JS_ENGINE_FAILED

### Este sitio no deja que Maglev lea esta página ahora mismo. Ábrela mejor en el navegador de Maglev.

Código: SITE_BLOCKS_READER
