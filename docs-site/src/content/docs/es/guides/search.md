---
title: "Buscar fuentes de torrents"
description: "Busca en las fuentes de torrents que actives en Maglev, ordena y filtra resultados por tamaño o semillas, y conecta opcionalmente tu propio servidor Jackett o Prowlarr."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Escribe un título en la pestaña <strong>Buscar</strong>. Maglev consulta todas las fuentes que activaste y combina los resultados.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="La pestaña Buscar: el campo de nombre, las etiquetas Todos, Películas, TV, Anime y Música, y Buscar en 6 fuentes a la vez con Añadir fuentes." width="540" height="1200" loading="lazy" />
</figure>

La pestaña **Buscar** busca en las fuentes de torrents que activaste en **Ajustes → Fuentes de búsqueda**.

## Buscar y filtrar

Escribe un título y busca. Encima de los resultados ves cuántos se encontraron y una línea sobre las fuentes.

- **Mejor coincidencia** (la predeterminada) pone primero los resultados que contienen todas las palabras que escribiste, y luego los más compartidos.
- **Más compartidos** ordena por semillas.
- El deslizador de tamaño oculta los resultados demasiado pequeños o demasiado grandes, y **Tamaño personalizado** acepta un rango exacto, como de 1.5 GB a 4 GB.
- **Ocultar torrents que nadie comparte** elimina los resultados con cero semillas.
- **Restablecer** devuelve el orden predeterminado.

Toca un resultado para abrir **Añadir torrent** con su lista de archivos, o usa su menú para copiar o compartir el enlace magnet sin añadirlo.

## Fuentes

- **Mostrar fuentes para adultos** mantiene ocultas las fuentes para mayores de 18 años hasta que lo actives. Sus resultados aparecen entonces bajo la etiqueta **Adultos**; **Incluir resultados para adultos en Todos** los mezcla con los normales.
- **Avisar sobre fuentes riesgosas** marca los resultados de fuentes conocidas por subidas maliciosas.
- Una fuente que falla repetidamente descansa unos minutos y deja de ralentizar la búsqueda.
- **Borrar comprobaciones de robot superadas** olvida las comprobaciones de «No soy un robot» que recordaba un sitio.
- Los libros gratuitos de Project Gutenberg y los audiolibros de LibriVox también son fuentes. Se abren como descargas normales de archivos, no como torrents.

## Jackett y Prowlarr

Si ejecutas tu propio indexador, añade su dirección Torznab en **Ajustes → Fuentes de búsqueda**. Sus resultados aparecen junto a los públicos.

## Las fuentes se actualizan solas

La lista de fuentes está firmada y se actualiza sin actualizar la app. Consulta la hora en **Ajustes → Actualizaciones → Fuentes de búsqueda y trackers**, o tócala para comprobar ahora.

## ¿Por qué no hay resultados?

La mayoría de las búsquedas vacías se deben a las fuentes, los filtros o las palabras: una fuente que está desactivada o no respondió no puede devolver nada, y los filtros de tamaño, semillas y fuentes pueden ocultar lo que sí llegó. Lee la línea de fuentes bajo el recuento y luego afloja los filtros o activa más fuentes.

- Prueba con menos palabras, más cortas.
- Activa más fuentes.
- Revisa la línea de fuentes: un sitio que no respondió aparece allí con su motivo. Tócala para ver qué fuentes fallaron y por qué (sin conexión, sin respuesta a tiempo, una comprobación de robot o una comprobación rápida necesaria).
- Sube **Esperar a fuentes lentas** en **Ajustes → Fuentes de búsqueda** si un sitio lento sigue agotando el tiempo.
- Los resultados para adultos necesitan **Mostrar fuentes para adultos** activado, y luego la etiqueta **Adultos** o **Incluir resultados para adultos en Todos**.
- Borra el rango de tamaño y el filtro de fuentes, y desactiva **Ocultar torrents que nadie comparte**, en **Ordenar y filtrar**.
- **Solo subidores de confianza** oculta las subidas normales en The Pirate Bay; desactívalo en **Ajustes → Fuentes de búsqueda** para verlas.
- Elige **Todos** si la etiqueta de categoría (Películas, TV, Anime, Música) no tiene una fuente que la cubra.
