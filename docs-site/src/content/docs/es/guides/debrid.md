---
title: "Servicios debrid con Maglev"
description: "Conecta tu propia cuenta de TorBox, AllDebrid, Real-Debrid u Offcloud para convertir torrents en descargas directas dentro de Maglev sin compartir con pares."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Conecta tu cuenta en <strong>Ajustes → Servicios debrid</strong> y luego elige <strong>Debrid</strong> cuando añadas un torrent.
</div>

Un servicio **debrid** descarga un torrent en sus propios servidores y después te da los archivos mediante un enlace directo rápido. Es un servicio de pago al que te suscribes tú. Maglev funciona igual sin uno.

## Conectar un servicio

1. Abre **Ajustes → Servicios debrid**.
2. Activa **Usar debrid**.
3. Toca un servicio en **Servicios**: **TorBox**, **AllDebrid**, **Real-Debrid** u **Offcloud**.
4. Inicia sesión en la web del servicio con el código o PIN que muestra Maglev, o pega una clave de API.

Todos los servicios debrid de Maglev están marcados como Experimentales. Cada uno requiere un plan de pago con ese servicio que permita el acceso desde apps, y puede no funcionar con todas las cuentas. Las cuentas gratuitas de TorBox funcionan en la web de TorBox; un plan de pago de TorBox permite que Maglev las use.

## Añadir un torrent con debrid

Cuando **Usar debrid** está activado, Añadir torrent muestra una elección entre **Directo** y **Debrid · \<servicio\>**. **Directo** descarga de las personas que comparten el torrent; **Debrid** pide al servicio que lo obtenga y luego guarda los archivos en tu teléfono.

En **Ajustes → Servicios debrid → Añadir torrents**:

- **Predeterminado para torrents nuevos** es la opción con la que empieza Añadir torrent. Puedes cambiarla para cada torrent.
- **Si el servicio no lo tiene** elige qué pasa cuando el servicio aún no ha almacenado en caché el torrent: **Preguntar**, **Obtenerlo allí** (usa una de las descargas activas de tu cuenta) o **Descargar directamente**.
- **Quitar del servicio después de descargar** libera el espacio de tu cuenta una vez que los archivos están en tu teléfono.

## Privacidad

El servicio ve cada torrent que le envías y tu dirección IP. Los pares ven al servicio, no a ti. Con Debrid, un enlace magnet no se busca a través de pares.

## Límites

- Un servicio debrid puede rechazar un torrent, quedarse sin cupos o estar caído. Maglev ofrece descargar directamente en su lugar.
- Desconectar un servicio detiene las transferencias que lo usaban. Los archivos sin terminar se quedan en tus descargas y no se borra nada.
- Debrid se encarga de los torrents. Los enlaces de archivos y videos se descargan de la forma habitual.
