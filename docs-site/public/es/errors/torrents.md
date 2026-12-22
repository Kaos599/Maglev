# Mensajes de error de torrents

_Soluciona los mensajes de error al añadir o descargar un torrent o enlace magnet en Maglev, incluidos enlaces no válidos, fallos de tracker y pares atascados._

Mensajes que puedes ver al añadir un enlace magnet o un archivo `.torrent`, o mientras se ejecuta un torrent.

Relacionado: [Torrents y enlaces magnet](/maglev/docs/guides/torrents) · [Velocidad, cola y uso compartido](/maglev/docs/guides/speed-and-seeding)

## Mensajes

### Ese enlace no es un torrent válido

El enlace magnet o el archivo `.torrent` está incompleto o no se puede leer.

**Qué hacer:** Copia el enlace magnet completo o vuelve a descargar el archivo `.torrent`.

Código: INVALID_SOURCE

### No se pudo leer ese archivo

El archivo `.torrent` no se pudo abrir o interpretar.

**Qué hacer:** Vuelve a descargar el archivo `.torrent` y compártelo o ábrelo con Maglev.

Código: FILE_UNREADABLE

### Ya está en tu lista

Este torrent ya está en Transferencias.

**Qué hacer:** Ábrelo desde Transferencias en lugar de añadirlo otra vez.

Código: DUPLICATE

### Ningún par respondió con la lista de archivos

Maglev esperó a que alguien que comparte este torrent enviara su lista de archivos, y nadie respondió.

**Qué hacer:** Déjalo funcionando unos minutos, comprueba tu red o VPN, o prueba un torrent con más pares.

Código: METADATA_TIMEOUT

### Problema con el tracker

Un tracker no respondió o devolvió un error.

**Qué hacer:** Los torrents aún pueden encontrar pares por otros trackers o por DHT. Consulta la pestaña **Trackers** para más detalles.

Código: TRACKER

### Faltan archivos

Los archivos descargados se movieron, renombraron o eliminaron fuera de Maglev.

**Qué hacer:** Toca **Volver a comprobar** si los devolviste a su sitio, o elimina el torrent.

Código: FILES_MISSING
