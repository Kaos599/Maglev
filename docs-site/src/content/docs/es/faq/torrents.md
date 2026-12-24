---
title: "Preguntas frecuentes sobre torrents y enlaces magnet"
description: "Respuestas claras sobre la legalidad de los torrents, la privacidad, la siembra, los pares y trackers, los límites de velocidad y por qué un torrent se atasca."
sidebar:
  order: 4
---

## ¿Es legal usar torrents?

Depende del contenido y de la ley de tu país. Compartir un archivo por BitTorrent es legal en muchos lugares cuando tienes derecho a compartirlo, e ilegal cuando el contenido tiene derechos de autor y no tienes permiso. Maglev no aloja, guarda ni comparte ningún contenido: es un cliente de torrents en tu teléfono y tú decides qué añades. Si no estás seguro de un archivo, consulta las normas que se aplican donde vives.

## ¿Quién puede ver mi dirección IP?

Como con cualquier cliente de torrents, los pares con los que te conectas, los trackers y la red DHT pueden ver tu dirección IP y qué torrent estás descargando o compartiendo. Si no lo quieres, usa una VPN: **Ajustes → Red → Descargar solo con VPN** pausa las descargas mientras no hay una VPN conectada. Si activas un servicio debrid en **Ajustes → Servicios debrid**, el servicio descarga el torrent por ti, así que los pares ven su dirección, mientras que el servicio ve el torrent y tu cuenta.

## ¿Maglev sube datos?

Sí. Un torrent en funcionamiento intercambia piezas con pares, y un torrent terminado sigue compartiendo (sembrando) de forma predeterminada. Maglev comparte solo los archivos del torrent, no otras cosas de tu teléfono. Para detenerlo, activa **Detener al terminar** en **Ajustes → Velocidad y uso compartido** o en el menú ⋮ del torrent, o configura **Compartir hasta subir N× el tamaño** o **Compartir como máximo**. **Compartir con datos móviles** está desactivado de forma predeterminada, así que, con datos móviles, compartir espera a tener Wi-Fi.

## ¿Qué son los pares, las semillas y los trackers?

Los **pares** son otras personas que comparten o descargan el mismo torrent. Una **semilla** tiene el archivo completo. Un **tracker** es un servidor que ayuda a los pares a encontrarse, y **DHT** o el **Descubrimiento de pares local** pueden encontrar pares sin uno. La pestaña **Pares y trackers** del torrent muestra con quién estás conectado, y puedes añadir un tracker ahí. Un torrent sin semillas no tiene a nadie que pueda enviarte el archivo completo.

## ¿Por qué un torrent nunca empieza?

Un torrent necesita a alguien que lo comparta. Sin semillas ni pares, espera, y un enlace magnet muestra **Nadie ha enviado todavía la lista de archivos** tras dos minutos.

- Una regla puede retenerlo: **Solo Wi-Fi**, **Descargar solo con VPN**, batería, carga o un horario. La tarjeta tiene **Reanudar de todos modos**.
- Puede estar en cola: **Descargas activas** define cuántas se ejecutan a la vez.
- **Ajustes → Red → Avanzado** tiene **DHT**, **UPnP** y el **Puerto de entrada**.

[Mensajes de error de torrents](/maglev/docs/errors/torrents#metadata-timeout) cubre estos casos.

## ¿Maglev limita la velocidad?

Maglev empieza sin límite de velocidad. En **Ajustes → Velocidad y uso compartido** puedes definir **Límite de descarga** y **Límite de subida** (de 0,1 a 1000 MB/s, o **Sin límite**), **Conexiones por torrent**, **Descargas activas** y **Compartiendo a la vez**. El menú ⋮ de un torrent tiene su propio **Límite de velocidad**, y una regla de programación puede pausar o limitar la velocidad a horas concretas. Si las velocidades siguen siendo bajas sin límite, lo habitual es que haya pocas semillas o una conexión débil. Consulta [Velocidad, cola y uso compartido](/maglev/docs/guides/speed-and-seeding).

## ¿Puedo usar un enlace magnet sin un archivo .torrent?

Sí. Un enlace magnet le dice a Maglev qué torrent buscar, y Maglev obtiene la lista de archivos de los pares antes de que elijas archivos. Pégalo en **Transferencias → +**, o tócalo o compártelo, y luego elige archivos cuando aparezcan. Si ningún par responde a tiempo, Maglev ofrece añadirlo de todos modos y seguir buscando, o puedes probar el archivo `.torrent` del sitio. No necesitas un archivo `.torrent` para empezar.
