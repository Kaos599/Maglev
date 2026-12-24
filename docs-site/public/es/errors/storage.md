# Mensajes de error de almacenamiento

_Soluciona errores de almacenamiento de Maglev: falta de espacio, límite de 4 GB de FAT32 en tarjetas SD, carpetas ausentes y permisos de Android._

Mensajes sobre cómo guardar archivos, el espacio libre, las tarjetas SD o los permisos de carpetas.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

## Mensajes

### Almacenamiento lleno

Tu teléfono no tiene suficiente espacio libre para esta descarga.

**Qué hacer:** Libera espacio desde el aviso de almacenamiento o elimina archivos antiguos, y luego reanuda.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

Código: DISK_FULL

### No se puede guardar en esta carpeta

Android retiró el acceso de Maglev a la carpeta de descargas seleccionada.

**Qué hacer:** Toca **Elegir carpeta otra vez** y elige tu carpeta.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

Código: PERMISSION

### El almacenamiento no está disponible

La carpeta o la tarjeta SD seleccionada está desmontada o desconectada.

**Qué hacer:** Vuelve a insertar la tarjeta SD o toca **Elegir carpeta otra vez** para volver a `Download/Maglev`.

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

Código: STORAGE_UNAVAILABLE

### El archivo es demasiado grande para este almacenamiento

Las tarjetas SD FAT32 más antiguas no pueden guardar un solo archivo de más de 4 GB.

**Qué hacer:** Guarda la descarga en el almacenamiento interno (`Download/Maglev`).

Relacionado: [Dónde van los archivos](/maglev/docs/guides/storage-and-folders)

Código: FILE_TOO_LARGE

### No se pudo copiar el archivo a tu carpeta

Maglev terminó la descarga, pero no pudo moverla a la carpeta que elegiste.

**Qué hacer:** Comprueba el espacio libre y los permisos de la carpeta, y toca **Reintentar**.

Código: COPY_FAILED
