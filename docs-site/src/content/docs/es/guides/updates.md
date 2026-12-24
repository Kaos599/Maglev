---
title: "Actualizar Maglev y el soporte de video"
description: "Actualiza la app Maglev, renueva el soporte de video de yt-dlp y las listas, verifica las versiones firmadas y controla las comprobaciones automáticas."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> <strong>Ajustes → Actualizaciones</strong> reúne las actualizaciones de la app, el soporte de video y las listas. Comprueba ahora o deja que Maglev lo haga una vez al día.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="Ajustes de Actualizaciones: versión de la app 1.7, Buscar actualizaciones (al día), los tres modos de actualización con Descargar por Wi-Fi seleccionado y los interruptores de comprobación automática." width="540" height="1200" loading="lazy" />
</figure>

Maglev se actualiza de tres formas distintas. Cada una tiene su propia fila en **Ajustes → Actualizaciones**.

## La app

- **Versión de la app** muestra la que usas.
- **Buscar actualizaciones** busca ahora una versión más reciente.
- **Cuando se encuentre una actualización** elige qué pasa después: **Avísame**, **Descargar por Wi-Fi y preguntar** o **Instalar automáticamente**.
- **Comprobar automáticamente** deja que Maglev compruebe una vez al día, incluso cerrado.
- **Buscar actualizaciones de otra forma** usa GitHub directamente cuando no se puede verificar la información firmada de la actualización. Maglev sigue comprobando el archivo antes de instalarlo, y tú confirmas la instalación.
- **Mostrar novedades después de actualizar** activa o desactiva la breve ventana de Novedades.

Las actualizaciones están firmadas y verificadas. Si Android pide permitir la instalación de apps desde Maglev, concédelo para esta fuente: Maglev solo instala lo que descargó y comprobó.

Instala Maglev solo desde [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) o [harshdayal.dev/maglev](https://harshdayal.dev/maglev). Una copia creada por otra persona no puede actualizarse sola, y la página Actualizaciones lo indica con un enlace a GitHub.

## Soporte de video

Los sitios de video cambian sus páginas constantemente, así que Maglev actualiza su soporte de video (yt-dlp) por separado:

1. Abre **Ajustes → Sitios de video**.
2. **Comprobar ahora** busca un soporte de video más nuevo y **Actualizar ahora** lo instala.

Las actualizaciones automáticas usan solo Wi-Fi. **Actualizar con datos móviles** les permite usar también tu plan de datos, y un Actualizar ahora manual puede usar datos móviles porque tú lo pediste.

## Listas

Las listas de bloqueo de anuncios, las fuentes de búsqueda y los trackers son archivos descargados, así que se actualizan sin actualizar la app:

- **Actualizar listas automáticamente** activa o desactiva la comprobación diaria.
- **Listas de filtros** muestra cuándo se actualizaron por última vez. **Actualizar ahora** las renueva.
- **Fuentes de búsqueda y trackers** hace lo mismo para la búsqueda de torrents.

Una lista que no se puede descargar se reintenta más tarde, y una lista rota nunca se aplica: Maglev conserva la última que funcionaba.
