---
title: "Archivos, enlaces y lotes"
description: "Descarga archivos HTTP directos, renueva enlaces caducados, guarda enlaces compartidos en la nube y pon en cola descargas con pausa y reintento en Maglev."
sidebar:
  order: 5
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Pega un enlace directo a un archivo, o un enlace compartido público de Google Drive, OneDrive, SharePoint o MediaFire, y Maglev lo descarga por partes con pausa, reanudación y reintento.
</div>

Maglev gestiona enlaces de archivos normales junto con páginas de video y torrents. Cuando pegas o tocas un enlace de descarga directa, Maglev lo descarga en varias partes si el servidor admite reanudación, y se pausa o reintenta automáticamente si se cae tu conexión.

## Partes

**Partes** es cuántos fragmentos descarga Maglev a la vez para un enlace. Aparece en la pantalla de añadir de un enlace de archivo, y empieza con tu valor predeterminado de **Ajustes → Añadir y finalizar → Partes por descarga**. Toca **Cambiar** para elegir otro número solo para esta descarga; tu valor predeterminado no cambia.

Algunas descargas muestran una parte y la fila explica por qué: **tamaño desconocido**, **archivo pequeño** o **este servidor no se puede dividir con seguridad**. Maglev elige una parte en esos casos a propósito, porque dividir podría darte un archivo roto.

## Enlaces caducados o rotos

Los enlaces de descarga temporales (habituales en servidores de archivos y unidades en la nube) caducan al poco tiempo. Cuando una descarga se pausa con un mensaje de enlace caducado, abre la pantalla de detalles de la transferencia:

- Toca **Actualizar enlace** para pegar un enlace nuevo y conservar el progreso ya descargado.
- Toca **Empezar de nuevo** si el archivo del servidor cambió y necesita una descarga limpia.

## Enlaces compartidos en la nube

Maglev reconoce enlaces compartidos públicos de **Google Drive**, **OneDrive**, **SharePoint** y **MediaFire**. Se descargan directamente. Para un archivo privado, un enlace que necesita iniciar sesión o un recurso compartido con límite de solicitudes, abre el enlace en tu navegador y descarga desde allí.

## Añadir muchos enlaces a la vez

Transferencias → + lee una lista pegada o un archivo `.txt`, te deja marcar lo que quieres en una pantalla de revisión y lo añade de una vez. La guía completa está en [Añadir muchos enlaces a la vez](/maglev/docs/guides/multiple-links).

Para más errores de enlaces directos, consulta [Mensajes de error de enlaces y archivos](/maglev/docs/errors/links-and-files).
