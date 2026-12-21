---
title: "Preguntas frecuentes sobre descargas de video y audio"
description: "Respuestas sobre los sitios de video y música compatibles, enlaces rotos, transmisiones en vivo, videos protegidos, inicio de sesión y formatos de audio."
sidebar:
  order: 2
---

## ¿Qué sitios de video son compatibles con Maglev?

Maglev lee video con el soporte de video (yt-dlp), que es compatible con más de mil sitios públicos de video y audio. Consulta [Sitios compatibles](/maglev/docs/reference/supported-sites) para ver la lista de nombres y el enlace a la lista completa de yt-dlp.

## ¿Por qué dejó de funcionar un sitio de video?

Los sitios de video cambian sus páginas con frecuencia. Maglev actualiza el soporte de video automáticamente por Wi-Fi, y también puedes ejecutar **Ajustes → Sitios de video → Comprobar ahora / Actualizar ahora**.

## ¿Qué video puede guardar Maglev?

Maglev guarda video y audio públicos, incluidas las transmisiones bajo demanda. Las transmisiones en vivo y el video protegido con DRM se reproducen en el reproductor del sitio, y Maglev respeta esa protección.

## ¿Por qué Instagram u otro sitio me pide iniciar sesión?

Algunos sitios requieren una cuenta para ver ciertas publicaciones o historias. Puedes iniciar sesión en **Ajustes → Sitios de video → Sitios que usan tu cuenta**. Las pestañas privadas nunca envían cookies de cuenta.

## ¿Qué formatos de audio guarda Maglev?

Cambia a **Solo audio** al añadir un enlace de video o música. Maglev puede guardar la pista de audio original o convertirla a Opus, M4A o MP3.

## ¿Cómo descargo una canción de SoundCloud o YouTube Music?

SoundCloud, YouTube Music y JioSaavn son sitios de música de la lista, así que sus enlaces se abren en Audio: elige la calidad y el formato del sonido y toca Descargar. Bandcamp y Audiomack funcionan igual, y un álbum, set o lista de reproducción abre Elegir videos, donde marcas las canciones que quieras.

Los formatos son Mejor calidad, Original, Opus, M4A y MP3, con los que ofrezca la página. MP3 tarda un poco más porque tu teléfono lo codifica al final.

## ¿Dónde van las descargas de video y audio?

Van a `Download/Maglev` como cualquier descarga, y con **Ordenar por tipo** activado (lo predeterminado) un video va a **Videos** y una canción a **Música**. Una carpeta que elijas para una descarga se usa tal cual, y la página del elemento terminado muestra su carpeta con **Abrir carpeta**.

**Ajustes → Almacenamiento** cambia la carpeta predeterminada y los nombres de las carpetas por tipo. Si Maglev ha perdido el acceso a tu carpeta, lo indica en la página Almacenamiento y guarda en el almacenamiento de la app hasta que elijas una de nuevo.

## ¿Por qué falló una descarga de video?

La mayoría de los fallos vienen del sitio: cambió su página, pide una cuenta, envía solo fragmentos de transmisión o bloquea el video. El mensaje de Maglev indica el motivo y ofrece el paso que puede ayudar, como Reintentar, Actualizar ahora o Abrir en el navegador.

- **El sitio cambió:** abre **Ajustes → Sitios de video** y toca **Comprobar ahora** o **Actualizar ahora**. También se actualiza solo por Wi-Fi.
- **El video está en vivo o protegido:** Maglev no puede guardarlo. El video protegido se reproduce en el reproductor del propio sitio.
- **Maglev no puede guardar la transmisión:** abre la página en el navegador de Maglev, reproduce el video y guárdalo desde **Buscar videos**.
- **El sitio necesita una cuenta:** consulta la pregunta sobre el inicio de sesión más abajo.
- **Sin espacio o sin acceso a la carpeta:** libera espacio o elige otra vez la carpeta de descargas en **Ajustes → Almacenamiento**.
- **El enlace es privado, fue eliminado o está bloqueado donde estás:** prueba otra copia del video.

[Mensajes de error de sitios de video](/maglev/docs/errors/video-sites) explica cada mensaje.

## ¿Por qué un video me pide iniciar sesión?

Algunos sitios solo muestran un video, una historia o una publicación a quienes han iniciado sesión. Añade el sitio en **Ajustes → Sitios de video → Sitios que usan tu cuenta** e inicia sesión con el navegador de Maglev; las pestañas privadas nunca envían cookies de cuenta, y un video privado o solo para miembros puede aun así rechazar tu cuenta.
