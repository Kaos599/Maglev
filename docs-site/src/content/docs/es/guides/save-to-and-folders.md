---
title: "Guardar en y carpetas guardadas"
description: "Elige una carpeta para una descarga en Maglev, fija y reutiliza carpetas guardadas y cambia la ubicación de descarga predeterminada en tu teléfono Android."
sidebar:
  order: 8
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> <strong>Guardar en</strong>, en cualquier pantalla de añadir, elige adónde va esta descarga. Las carpetas guardadas conservan las que más usas.
</div>

Todas las pantallas de añadir, y la tarjeta de descarga del navegador, muestran una tarjeta **Guardar en**. Esta página explica sus opciones, las carpetas que Maglev recuerda y cómo se combinan con **Ordenar por tipo**.

## La tarjeta Guardar en

La línea bajo el título es el destino exacto de esta descarga, por ejemplo `Download/Maglev/Videos`.

Debajo hay chips: **Predeterminada**, la carpeta por tipo que Maglev leyó del archivo (como **Videos**), tus tres carpetas guardadas más recientes y **Más**. **Predeterminada** envía el archivo directo a tu carpeta de descargas, un chip de tipo lo envía a esa carpeta por tipo y un chip de carpeta guardada lo envía a esa carpeta.

Toca **Más** para ver todas las opciones en una hoja: **Carpeta predeterminada**, todas las **Carpetas por tipo** y tus propias carpetas en **Tus carpetas**. La parte inferior de la hoja tiene dos formas de añadir una:

- **Nueva carpeta** crea una carpeta dentro de tu carpeta de descargas. Escribe un nombre y toca **Usar carpeta**. Si ya existe una carpeta con ese nombre, Maglev la usa.
- **Elegir del teléfono** abre el selector de carpetas de Android.

Una elección se aplica solo a esta descarga. La tarjeta muestra entonces **Solo para esta descarga**, y tu carpeta predeterminada no cambia.

## Carpetas guardadas

Cuando eliges o nombras una carpeta y Maglev puede escribir en ella, la carpeta se suma a tu lista guardada. Maglev conserva las 20 más recientes, de la más nueva a la más antigua, así que una nueva desplaza a la más antigua. La carpeta de descargas y las carpetas por tipo nunca entran en la lista, porque ya tienen su propio chip. Una carpeta que usaste pasa al principio en cuanto se añade una descarga.

Para revisar o limpiar la lista, abre **Ajustes → Almacenamiento → Carpetas guardadas**. Cada fila muestra el nombre corto de la carpeta y su ruta. Toca el icono de papelera para quitar una. Aparece un aviso con **Deshacer** durante unos segundos, y **Deshacer** devuelve la carpeta a su sitio anterior salvo que la hayas añadido otra vez mientras tanto. **Borrar todo** vacía la lista tras una confirmación.

Quitar una carpeta solo la saca de la lista. Tus archivos se quedan donde están.

## Ordenar por tipo y una carpeta que eliges

Con **Ordenar por tipo** activado y nada elegido, Maglev clasifica la descarga en su carpeta por tipo. Cuando eliges una carpeta propia, Maglev la usa tal cual: el archivo va directo a esa carpeta.

Si eliges tu carpeta de descargas, la tarjeta selecciona **Predeterminada**. Si eliges una de las carpetas por tipo, la tarjeta selecciona ese tipo en lugar de guardar un duplicado.

## Carpetas por tipo

Las carpetas por tipo son **Videos**, **Música**, **Documentos**, **Comprimidos**, **Apps**, **Imágenes** y **Otros**. La clasificación está activada en una instalación nueva; una instalación que trae ajustes de una versión anterior la mantiene desactivada hasta que la actives. Puedes renombrar cualquier carpeta por tipo en **Ajustes → Almacenamiento → Carpetas por tipo**. Cada nombre debe ser único, sin distinguir mayúsculas y minúsculas.

## Carpetas del selector de Android

Cuando eliges una carpeta con el selector de Android, Android concede el acceso mediante el Storage Access Framework (SAF). Maglev escribe directamente en las carpetas a las que llega con una ruta normal. En las demás, primero descarga en su propio almacenamiento y copia el archivo a tu carpeta cuando termina la descarga. El texto bajo **Carpeta de descargas** en **Ajustes → Almacenamiento** te dice qué caso se aplica: **Los archivos se guardan directamente en esta carpeta** o **Los archivos se copian allí al terminar**.

Si una carpeta guardada se movió o se eliminó, o se retiró su acceso, la tarjeta dice **Maglev no puede guardar en** su nombre y ofrece **Elegir otra vez**. Iniciar y Añadir a la cola esperan hasta que elijas una carpeta que funcione.

## Cambiar la carpeta predeterminada

Abre **Ajustes → Almacenamiento**, toca **Cambiar carpeta** y elige una con el selector de Android. Toca **Usar carpeta predeterminada** para volver a `Download/Maglev`.
