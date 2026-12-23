# Mensajes de error de enlaces y archivos

_Soluciona errores de enlaces directos, enlaces compartidos en la nube, transmisiones HLS y DASH, descargas caducadas y respuestas bloqueadas del servidor._

Mensajes que puedes ver al descargar un enlace directo a un archivo, un enlace compartido en la nube o una transmisión.

Relacionado: [Archivos, enlaces y lotes](/maglev/docs/guides/files-and-links)

## Mensajes

### El servidor devolvió un error

El sitio web respondió con un código de error en lugar del archivo.

**Qué hacer:** Inténtalo más tarde o abre el enlace en el navegador de Maglev para comprobar si cambió de sitio.

Código: HTTP_STATUS

### Este enlace necesita iniciar sesión

El servidor exige una cuenta o un inicio de sesión antes de dejar que Maglev descargue este archivo.

**Qué hacer:** Abre la página en tu navegador, inicia sesión y copia un enlace de descarga nuevo si el sitio lo ofrece.

Código: AUTH_REQUIRED

### El sitio rechazó este enlace

El servidor bloqueó la solicitud de descarga.

**Qué hacer:** Abre la página en el navegador de Maglev y empieza la descarga desde allí.

Código: LINK_REFUSED

### Este enlace de descarga caducó

Los enlaces de descarga temporales dejan de funcionar al cabo de poco tiempo.

**Qué hacer:** Toca **Actualizar enlace** para pegar un enlace nuevo, o **Empezar de nuevo** para descargar desde el principio.

Código: LINK_EXPIRED

### El archivo cambió en el servidor

El archivo de este enlace es distinto del que Maglev empezó a descargar.

**Qué hacer:** Toca **Empezar de nuevo** para descargar la copia nueva sin restos.

Código: FILE_CHANGED

### No es un archivo

El enlace abrió una página web en lugar de un archivo descargable.

**Qué hacer:** Ábrelo en el navegador de Maglev para encontrar el archivo o el video en la página.

Código: NOT_A_FILE

### La comprobación del archivo falló

El archivo descargado no coincide con la suma de comprobación esperada.

**Qué hacer:** Vuelve a descargar el archivo.

Código: CHECKSUM_MISMATCH

### La descarga dejó de responder

No llegaron datos durante demasiado tiempo y Maglev pausó la transferencia.

**Qué hacer:** Comprueba tu conexión y toca **Reanudar**.

Código: STALLED

### El enlace intentó llegar a tu red local

Maglev bloqueó una redirección que apuntaba a un dispositivo de tu red doméstica.

**Qué hacer:** Comprueba de dónde viene el enlace antes de volver a intentarlo.

Código: LOCAL_REDIRECT

### Enlace bloqueado

Maglev se negó a abrir o descargar esta dirección.

**Qué hacer:** Comprueba que el enlace empiece por `http://` o `https://`.

Código: BLOCKED

### Este enlace compartido no es compatible

Maglev no puede leer automáticamente este tipo de enlace compartido en la nube.

**Qué hacer:** Ábrelo en el navegador de Maglev y descarga el archivo directamente.

Código: SHARE_UNSUPPORTED

### Este enlace compartido es privado

El archivo o la carpeta está restringido a usuarios con sesión iniciada.

**Qué hacer:** Asegúrate de tener permiso para verlo o ábrelo en un navegador.

Código: SHARE_PRIVATE

### Demasiadas solicitudes a este sitio en la nube

El servidor en la nube ralentizó temporalmente las descargas de este enlace.

**Qué hacer:** Espera un poco y toca **Reanudar**.

Código: SHARE_RATE_LIMITED

### Transmisión protegida

Esta transmisión de video o audio usa protección DRM y no se puede guardar.

**Qué hacer:** Maglev no elude la protección DRM.

Código: STREAM_PROTECTED

### El formato de la transmisión no es compatible

Maglev no puede guardar este formato de transmisión.

**Qué hacer:** Prueba otra calidad o abre la página en el navegador de Maglev.

Código: STREAM_UNSUPPORTED

### No se pudo combinar el video y el sonido

Las dos partes se descargaron, pero unirlas en un solo archivo falló.

**Qué hacer:** Prueba otra calidad o libera espacio de almacenamiento.

Código: MUX_FAILED

### Ninguna app puede abrir este archivo

Ninguna app instalada en tu teléfono se ha registrado para este tipo de archivo.

**Qué hacer:** Busca el archivo en tu gestor de archivos o instala una app que lo abra.

Código: NO_APP
