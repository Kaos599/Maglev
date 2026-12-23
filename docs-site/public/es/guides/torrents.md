# Torrents y enlaces magnet

_Aprende qué son los enlaces magnet y los archivos .torrent, cómo elegir archivos antes de descargar en Maglev y cómo controlar la siembra y el uso compartido._

**Respuesta rápida:** Toca cualquier enlace magnet o archivo .torrent (o compártelo con Maglev), marca solo los archivos que quieras y toca **Descargar**.

## ¿Qué es un torrent o un enlace magnet?

Un **torrent** descarga un archivo de otras personas que ya lo tienen (**pares**) en lugar de un único sitio central. Un **enlace magnet** es un enlace corto que le dice a Maglev qué torrent buscar. Maglev no aloja ningún archivo; que una descarga sea legal depende del contenido y de tu país.

## Añadir un torrent

1. Toca un enlace magnet o un archivo `.torrent` donde sea, o compártelo con **Maglev**.
2. Si es un enlace magnet, espera un momento a que se cargue la lista de archivos.
3. Marca solo los archivos que quieras guardar.
4. Comprueba la carpeta de destino y toca **Descargar**.

También puedes abrir **Transferencias → +** para pegar un enlace magnet o elegir un archivo `.torrent` guardado en tu teléfono.

## Gestionar un torrent

Toca un torrent terminado en **Transferencias** para abrir sus archivos al instante. Si el torrent está activo o en pausa, ábrelo para ver:

- **Archivos:** el progreso de cada archivo y qué está seleccionado.
- **Pares** y **Trackers:** con quién estás conectado y el estado de los trackers.
- **Piezas:** qué partes del archivo han llegado.
- **Volver a comprobar:** comprueba los archivos en el almacenamiento si algo se movió o parece estar mal.
- **Copiar magnet:** copia el enlace magnet al portapapeles.

## Controlar los datos móviles y el uso compartido

- Activa **Detener al terminar** o limita la velocidad de subida en [Velocidad y uso compartido](/maglev/docs/settings#speed).
- Activa **Descargar solo con VPN** o **Solo Wi-Fi** en [Red](/maglev/docs/settings#network).
- Configura los puertos, DHT y el cifrado en [Red avanzada](/maglev/docs/settings#advanced-network).

¿Es la primera vez que ves alguna de estas palabras? Consulta el [Glosario](/maglev/docs/reference/glossary).

## ¿Por qué se queda atascado mi torrent?

Un torrent se queda atascado cuando no tiene a nadie de quien descargar, lo retiene una regla o espera su turno. Maglev lo indica en la fila o la página del torrent: Nadie lo comparte, Esperando Wi-Fi, En cola, Almacenamiento lleno o Necesita tu elección.

- **Conectando con pares o Esperando pares:** todavía no llegan datos. Un torrent necesita al menos una persona que lo comparta, así que déjalo funcionando o prueba otra copia.
- **Nadie lo comparte:** ningún par tiene los archivos, o un enlace magnet no encontró a nadie que enviara su lista de archivos. Déjalo funcionando y define cuánto espera Maglev en **Ajustes → Velocidad y uso compartido → Detener un torrent atascado después de**. Algunos listados ya no se comparten; la página del sitio o el archivo `.torrent` pueden seguir funcionando.
- **En cola:** solo se ejecutan a la vez las **Descargas activas** (3 de forma predeterminada). Espera o aumenta el número en **Ajustes → Velocidad y uso compartido**.
- **Esperando Wi-Fi, VPN, cargador, batería o tu horario:** la fila nombra la regla. Cámbiala en **Ajustes → Red**, **Energía** o **Programación**, o toca **Reanudar de todos modos** cuando se ofrezca.
- **Almacenamiento lleno:** libera espacio y reanuda.
- **Necesita tu elección o Archivos cambiados:** abre el torrent y toca **Volver a comprobar**, o elige la carpeta otra vez.
- **Comprobando archivos o Moviendo archivos:** Maglev está trabajando; la barra muestra el progreso.

Un tracker caído no detiene un torrent por sí solo: DHT y otros trackers pueden seguir encontrando pares, y la pestaña **Trackers** muestra el estado de cada uno.

## ¿Dónde se guardan mis archivos de torrent?

Los torrents se guardan en la misma carpeta de descargas que todo lo demás: `Download/Maglev` de forma predeterminada, y luego una carpeta por tipo cuando **Ordenar por tipo** está activado. Un torrent con varios archivos recibe su propia carpeta con su nombre, y el archivo más grande que marcaste decide la carpeta de tipo.

La fila Guardar en de **Añadir torrent** muestra el destino exacto antes de que toques **Descargar**. Después, abre el torrent en **Transferencias** y su página mostrará la carpeta con **Abrir carpeta**. **Ajustes → Almacenamiento** cambia la carpeta predeterminada, y una carpeta que elijas para un torrent se usa tal cual.

## Salir del atasco

Los torrents necesitan al menos una persona que comparta los archivos. Si un torrent nunca empieza o pierde sus archivos, consulta [Mensajes de error de torrents](/maglev/docs/errors/torrents) o [Problemas comunes](/maglev/docs/troubleshooting/common-problems).
