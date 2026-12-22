---
title: "Gestionar transferencias y colas"
description: "Entiende qué muestra cada tarjeta de Transferencias de Maglev y cómo filtrar, ordenar, pausar, reanudar, reintentar, reordenar, poner en cola y quitar descargas en Android."
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> La pestaña <strong>Transferencias</strong> enumera cada descarga y torrent. Filtra, ordena, desliza, selecciona, pausa todo o pon en cola lo que deba empezar más tarde.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="La pestaña Transferencias tras la configuración: una lista vacía con Añadir un enlace, Abrir un archivo .torrent y los accesos directos a Buscar y Navegador." width="540" height="1200" loading="lazy" />
</figure>

La pestaña **Transferencias** enumera todo lo que has añadido: torrents, descargas de enlaces y trabajos debrid, en una sola lista. Toca una tarjeta para abrir su página.

## Qué muestra una tarjeta

Cada tarjeta muestra el nombre, una barra de progreso y una línea de estado.

La izquierda de la línea de estado dice qué está pasando, con el porcentaje mientras importa. La derecha muestra un valor: la velocidad mientras fluyen datos, si no cuánto ha llegado (**320 MB de 2.1 GB**), si no el tamaño, si no un guion.

El botón de la tarjeta es la única acción que encaja ahora: **Pausar**, **Reanudar**, **Abrir**, **Reintentar**, **Seguir intentando**, **Elegir carpeta** o **Cambiar en Ajustes**. Un botón **Reproducir** aparece cuando el archivo se puede reproducir mientras se descarga.

## Qué significan las palabras de estado

- **Descargando**: están llegando datos. Cuando Maglev sabe cuánto falta, la línea dice **12 min restantes** en su lugar.
- **Conectando con pares**: aún no ha llegado nada. Cuando se conectan pares, dice **Conectado a N pares, esperando datos**.
- **Esperando pares**: llegaron algunos datos, pero ahora no llega nada.
- **Terminado · Sembrando**: todos los archivos están aquí y los comparte con otros. El lado derecho muestra la velocidad de subida. Comparte hasta que lo pauses o lo detenga un límite de uso compartido.
- **En pausa**: lo pausaste tú o lo retiene una regla. La línea nombra el motivo: **Esperando Wi-Fi**, **Almacenamiento lleno**, **En cola · 3 a la vez**, **Pausado por tu horario**, **Compartir espera al Wi-Fi**. El botón de la tarjeta abre el ajuste que lo cambia cuando existe.
- **Terminado**, o **Terminado en 2 min 41 s**: la descarga ha terminado.
- Una línea de error, como **No se puede contactar con nadie ahora mismo.**, significa que algo salió mal. El botón ofrece el siguiente paso, a menudo **Reintentar**.

Una tarjeta también puede decir **Comprobando** mientras se comprueban los archivos almacenados, **Obteniendo información** mientras se lee un enlace magnet, y **Moviendo archivos** mientras los archivos terminados se mueven a tu carpeta.

## Filtrar, ordenar y buscar

Las etiquetas son **Todo**, **Descargando**, **Sembrando**, **En pausa**, **Terminado** y **Errores**, cada una con un recuento. Un torrent terminado cuyos archivos se quitaron fuera de Maglev espera en **En pausa**, nunca en **Terminado**, hasta que lo corrijas.

El botón de orden abre **Ordenar por**: **Nombre**, **Progreso**, **Velocidad de descarga**, **Velocidad de subida**, **Tiempo restante**, **Tamaño**, **Fecha de adición**, **Actividad reciente** o **Ratio**, en orden **Ascendente** o **Descendente**. El predeterminado es **Actividad reciente**, lo más nuevo primero. El botón de búsqueda filtra la lista por nombre.

## Pausar, reanudar y quitar

- Desliza una tarjeta a la derecha para pausarla o reanudarla. El panel ofrece solo lo que ofrece el botón.
- Desliza a la izquierda un torrent o una descarga de enlace para quitarlo de la lista. Los archivos se quedan en tu teléfono y el aviso ofrece **Deshacer** durante 5 segundos (más si el tiempo de accesibilidad de Android pide más). Un trabajo debrid abre en su lugar una hoja de Quitar.
- Mantén pulsada una tarjeta para seleccionarla y luego toca más tarjetas. La cabecera muestra el recuento, seleccionar todo y un botón de cerrar. La barra inferior tiene **Pausar**, **Reanudar** y **Borrar**.

**Borrar** pregunta qué hacer con los archivos. **Conservar archivos** quita las transferencias de la lista y ofrece Deshacer. **Borrar archivos** pregunta otra vez, muestra el tamaño y luego los borra definitivamente de tu dispositivo. Cuando no se descargó nada, solo ofrece **Quitar**. Un trabajo debrid también sale del servicio, así que no tiene Deshacer.

Desactiva los gestos en **Ajustes → Apariencia → Deslizar para pausar o quitar**. Los lectores de pantalla siguen recibiendo las acciones de la tarjeta, incluida Quitar.

## Limpiar terminadas y el menú

En el filtro **Terminado**, aparece un botón **Limpiar terminadas** junto al recuento de transferencias terminadas. El menú **Más** también tiene **Limpiar terminadas…**. Las transferencias terminadas salen de la lista, lo que sigue sembrando se detiene y los archivos se quedan en tu dispositivo.

El mismo menú contiene:

- **Abrir carpeta de descargas**: muestra tus descargas en la app Archivos.
- **Pausar todo** y **Reanudar todo**: los mismos controles que la notificación. **Reanudar todo** deja intactas las filas **Sin empezar**; su grupo tiene **Iniciar todo**.
- **Mostrar mensajes ocultos (N)**: desliza un mensaje de la barra superior de la lista para ocultarlo, y esto restaura los ocultos.

## La cola

**Añadir a la cola** añade una descarga sin iniciarla. Espera en pausa y marcada como sin empezar, y un aviso con **Ver** te lleva a Transferencias.

Las filas sin empezar están arriba bajo **Sin empezar · N**. **Iniciar todo** las inicia de una en una en el orden mostrado e informa de lo que pasó: **Iniciadas 3.**, **2 esperan espacio libre.**, **No se pudo iniciar 1.**

La cola es distinta de **Descargas activas** en **Ajustes → Velocidad y uso compartido**, el número de transferencias que se ejecutan a la vez. Las adicionales muestran **En cola · 3 a la vez** y empiezan solas cuando se libera un lugar. Una fila en **Sin empezar** te espera a ti, no a un lugar.
