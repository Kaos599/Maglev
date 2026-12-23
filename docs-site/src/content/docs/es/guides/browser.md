---
title: "Usar el navegador integrado de Maglev"
description: "Usa el navegador integrado de Maglev en Android para abrir páginas, detectar videos, audio y archivos descargables, y gestionar pestañas y marcadores."
sidebar:
  order: 21
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Abre la página en la pestaña <strong>Navegador</strong>, reproduce el video y elígelo en <strong>Buscar videos</strong>. Los anuncios se bloquean de forma predeterminada.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/browser-01-start.webp" alt="La pestaña Navegador en una instalación nueva: la barra de direcciones, una pestaña y la página de inicio con Aún no hay marcadores." width="540" height="1200" loading="lazy" />
</figure>

La pestaña **Navegador** de Maglev es un navegador pensado para descargar: bloquea anuncios y rastreadores de forma predeterminada y vigila las páginas en busca de videos, transmisiones y archivos que puedas guardar.

## Abrir y moverse

Escribe una dirección o palabras de búsqueda en la barra, o tócala para elegir una página marcada o reciente. Intenta HTTPS primero y solo recurre a HTTP cuando el sitio no responde.

- Desliza la barra de direcciones a izquierda o derecha para cambiar de pestaña, o hacia abajo para verlas todas.
- Tira hacia abajo en una página para recargarla.
- Las pestañas se pueden agrupar, y un grupo se pliega en una fila.
- **Buscar en la página**, **Sitio de escritorio** y el tamaño del texto están en el menú de la página y en los ajustes del navegador.
- **Páginas oscuras** oscurece los sitios que solo tienen un aspecto claro.
- Configura tu propio motor de búsqueda, como SearXNG o Kagi, en **Ajustes → Navegador → General**.

## Guardar videos y archivos de una página

Reproduce un video en una página, abre **Buscar videos** y toca el video para elegir una calidad o descargarlo. Un sitio que envía el video en pequeños fragmentos de transmisión se combina en un archivo reproducible cuando termina. Las transmisiones protegidas con DRM no se pueden guardar.

Mantén pulsado un video o un enlace para abrir también un menú directo. Los archivos que ofrece una página llegan a la bandeja de archivos encontrados, donde puedes añadirlos de uno en uno o en lote. Las descargas conservan las cookies y el referente de la página, así que los sitios que comprueban de dónde viene un archivo siguen funcionando.

## Pestañas, marcadores e historial

- **Marcadores**: añádelos desde el menú de la página y luego búscalos, renómbralos o quítalos. La importación y exportación funcionan con los archivos HTML de otros navegadores.
- **Historial**: búscalo, bórralo o desactiva su guardado. **Borrar el historial al cerrar Maglev** está en **Ajustes → Navegador → Privacidad y datos del sitio**.
- **Navegación privada**: no guarda historial y no reabre tus pestañas. Al desactivarla, Maglev cierra tu sesión en todos los sitios de su navegador, así que mantenla activa mientras tengas sesión iniciada en algún sitio que te importe. Las cookies y las páginas en caché de los sitios que visitaste en modo privado se borran; el almacenamiento del sitio y las cookies de terceros pueden quedarse.
- **Página de inicio**: marcadores, los sitios que más visitas y las páginas recientes.

## Privacidad

El navegador de Maglev envía la señal Global Privacy Control, que pide a los sitios que no vendan ni compartan tus datos. También elimina el rastreo de los enlaces, oculta los avisos de «abrir en la app» y bloquea los scripts conocidos de criptominería.

Para los anuncios, las ventanas emergentes y las opciones por sitio, consulta [Bloqueo de anuncios y privacidad del navegador](/maglev/docs/guides/ad-blocking-and-privacy).

## Teléfonos sin WebView

Si Android System WebView está desactivado o falta, Maglev oculta el navegador y lo indica. Las descargas, los torrents y los enlaces de video siguen funcionando.
