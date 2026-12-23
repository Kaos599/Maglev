# Dónde van los archivos descargados

_Encuentra los archivos guardados en Download/Maglev, elige una carpeta o una tarjeta SD, entiende la copia al terminar y evita el límite de 4 GB de FAT32._

**Respuesta rápida:** De forma predeterminada, Maglev guarda todo dentro de Download/Maglev en tu teléfono para que los gestores de archivos y las apps de galería lo vean al instante.

## ¿Dónde fue mi descarga?

Las descargas terminadas están en `Download/Maglev` salvo que hayas cambiado la carpeta o elegido una para esa descarga. Con **Ordenar por tipo** activado están un nivel más adentro, en **Videos**, **Música**, **Documentos**, **Comprimidos**, **Apps**, **Imágenes** u **Otros**. Abre el elemento en **Transferencias** y toca **Abrir carpeta** para verlo.

Si no está ahí:

- **Aún se está descargando:** está en **Transferencias**, todavía no en la carpeta. Un torrent terminado puede mostrar **Moviendo archivos** mientras se coloca en su sitio.
- **Elegiste una carpeta:** la carpeta elegida para una descarga se usa tal cual, sin carpetas por tipo.
- **Se perdió el acceso a la carpeta:** Maglev guarda en el almacenamiento de la app y la página Almacenamiento lo indica. Elige la carpeta otra vez.
- **El archivo se eliminó fuera de Maglev:** el elemento dice **Archivo eliminado fuera de Maglev** y ofrece **Descargar de nuevo**.

**Ajustes → Almacenamiento** muestra la carpeta de descargas actual y los nombres de las carpetas por tipo.

  ![Ajustes de Almacenamiento: Download/Maglev, Cambiar carpeta, Ordenar por tipo activado y las carpetas por tipo Videos, Música, Documentos, Comprimidos, Apps, Imágenes y Otros.](/maglev/docs/screens/storage-and-folders-01.webp)

## Carpeta predeterminada

Las descargas van a `Download/Maglev` en el almacenamiento interno. En una instalación nueva, **Ordenar por tipo** también está activado, así que los archivos terminados van además a una carpeta de su tipo: **Videos**, **Música**, **Documentos**, **Comprimidos**, **Apps**, **Imágenes** u **Otros**. Desactívalo o renombra sus carpetas en **Ajustes → Almacenamiento**.

## Elegir otra carpeta

1. Abre **Ajustes → Almacenamiento**.
2. Toca **Cambiar carpeta**.
3. Elige una carpeta con el selector de carpetas de Android y concede el acceso.

La carpeta que eliges para una descarga se usa tal cual, sin carpetas por tipo.

## Liberar espacio

Maglev comprueba el espacio libre y pausa las descargas antes de que tu teléfono se llene. Cuando pasa, el aviso de almacenamiento ofrece **Liberar espacio**. La misma pantalla se abre desde la página de un torrent. Muestra lo que hay libre ahora, cuánto mantiene libre Maglev para tu teléfono y tus descargas terminadas de mayor a menor, para que elimines las que ya no necesites. Quitar una descarga borra sus archivos, y la pantalla confirma primero el tamaño total.

## ¿Por qué no puedo guardar en mi tarjeta SD?

Una tarjeta SD formateada como **FAT32** no puede guardar un solo archivo de más de **4 GB**. Maglev no rechaza una descarga más grande al empezar, así que te enteras tarde. En la mayoría de las tarjetas, cada archivo se copia cuando termina su descarga: esa copia falla, Maglev conserva el archivo terminado en tu teléfono y muestra **No se pudo guardar en tu carpeta**, y vuelve a intentar la copia cuando eliges la carpeta otra vez o Maglev se reinicia. Cuando Maglev escribe directamente en la tarjeta, la descarga se detiene en 4 GB con **El archivo es demasiado grande para este almacenamiento**. Guarda los archivos grandes en el almacenamiento interno (`Download/Maglev`) o usa una tarjeta formateada en exFAT. Comprueba también que Android sigue dando a Maglev acceso a la carpeta que elegiste en la tarjeta.

- **El archivo supera los 4 GB:** el límite es por archivo, no por tarjeta. Usa el almacenamiento interno o una tarjeta formateada en exFAT.
- **Se quitó la tarjeta o se retiró el acceso:** Maglev pausa la descarga y ofrece **Elegir carpeta otra vez**.
- **La carpeta es de solo lectura o no se puede escribir directamente en ella:** elige otra carpeta en **Ajustes → Almacenamiento → Cambiar carpeta**.
- **La tarjeta está llena:** libera espacio desde el aviso de almacenamiento o elimina descargas terminadas.

Maglev solo escribe en las carpetas que Android le permite usar. Elige la carpeta de la tarjeta con el selector de Android y concede el acceso; Maglev escribe allí directamente cuando puede y, si no, copia cada archivo cuando termina su descarga.

## Salir del atasco

Consulta [Mensajes de error de almacenamiento](/maglev/docs/errors/storage) para códigos como `DISK_FULL`, `PERMISSION`, `STORAGE_UNAVAILABLE` y `FILE_TOO_LARGE`.
