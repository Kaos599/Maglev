---
title: "Bloqueo de anuncios y privacidad del navegador"
description: "Gestiona las listas de filtros de bloqueo de anuncios, las reglas de ventanas emergentes y redirecciones, las cookies y los datos de sitios en el navegador integrado de Maglev."
sidebar:
  order: 22
---

El navegador de Maglev bloquea anuncios, rastreadores y ventanas emergentes con el motor de bloqueo de Brave (adblock-rust) y listas completamente compatibles con uBlock Origin.

## Listas de filtros

El bloqueo de anuncios está activado de forma predeterminada. Abre **Ajustes → Navegador → Listas de filtros** para ver qué está activo:

- Listas **Integradas** como EasyList, EasyPrivacy, filtros de uBlock Origin, protección contra software malicioso, correcciones de sitios, correcciones de Maglev y la lista de rastreadores y telemetría de HaGeZi.
- Grupos para **Software malicioso**, **Multiuso**, **Molestias** y **Regiones**. Una lista que activas se descarga en tu teléfono en ese momento.
- **Añadir dirección de lista** para una lista que hayas encontrado por tu cuenta, y **Actualizar ahora** para renovarlo todo.

Las listas se actualizan a diario en **Ajustes → Actualizaciones**, y una lista rota nunca se aplica.

## Desactivar el bloqueo para un sitio

En **Ajustes → Navegador → Anuncios y ventanas emergentes → Sitios permitidos**, añade un sitio que deba mostrar sus anuncios. Todos los demás sitios siguen bloqueando. El menú del navegador también tiene una opción para recargar sin bloquear.

## Ventanas emergentes y redirecciones

- **Preguntarme**: una tarjeta pregunta antes de que un sitio abra una ventana emergente.
- **Bloquear siempre**: no se abre nada sin un toque.
- **Permitir siempre**: se abre cualquier ventana emergente.
- **Sitios con su propio ajuste** guarda excepciones por sitio, incluidos **Bloquear redirecciones automáticas** y **Añadir destino** para las redirecciones que quieras permitir.
- **Ventanas emergentes bloqueadas** muestra lo que se ha detenido.

## Privacidad y datos de sitios

En **Ajustes → Navegador → Privacidad y datos del sitio**:

- **Navegación privada** activa el modo privado.
- **Guardar historial**, **Sugerir desde el historial** y **Borrar el historial al cerrar Maglev** controlan qué se conserva.
- **Conservar las elecciones de ventanas emergentes y anuncios de las pestañas privadas** decide si las decisiones que tomas en una pestaña privada sobreviven al cierre.
- **Borrar los datos de navegación** elimina cookies, caché e historial a la vez.

La navegación privada nunca envía las cookies de una cuenta con sesión iniciada, así que las descargas de video que necesitan una cuenta se rechazan allí. Usa una pestaña normal o **Sitios que usan tu cuenta**.

## El bloqueo puede romper una página

Si una página funciona mal con el bloqueo activado, permite ese sitio, recarga sin bloquear o desactiva en Listas de filtros la lista que lo causó. Informa de una página rota por una lista predeterminada para que se puedan añadir correcciones de Maglev.
