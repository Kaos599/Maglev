---
title: "Problemas comunes de Maglev y sus soluciones"
description: "Respuestas rápidas a los problemas más comunes de Maglev en Android: torrents atascados, archivos que faltan, lentitud, videos fallidos y descargas pausadas."
sidebar:
  order: 2
---

## La descarga se queda en Esperando

Probablemente la retiene una regla. Comprueba si estás con datos móviles y **Solo Wi-Fi** activado, sin VPN cuando **Descargar solo con VPN** está activo, por debajo de tu límite de batería o fuera de tu horario. Revisa **Ajustes → Red**, **Energía** y **Programación**.

## Se detiene al apagar la pantalla

Puede que Android o el fabricante de tu teléfono estén durmiendo Maglev en segundo plano. Consulta [Las descargas se detienen en segundo plano](/maglev/docs/troubleshooting/background).

## El torrent nunca empieza o no tiene pares

Un enlace magnet necesita al menos un par conectado para obtener su lista de archivos. Espera unos minutos, revisa tu VPN y tu red, y confirma que otros torrents funcionan. Consulta [Mensajes de error de torrents](/maglev/docs/errors/torrents#metadata-timeout).

## El video dice que necesita iniciar sesión

Algunos sitios ocultan publicaciones públicas o privadas tras una comprobación de cuenta. Abre **Ajustes → Sitios de video → Sitios que usan tu cuenta** para iniciar sesión con el navegador de Maglev. Las pestañas privadas no usan cookies de cuenta. Consulta [Mensajes de error de sitios de video](/maglev/docs/errors/video-sites#site-needs-login).

## Se guardó en la carpeta equivocada o no encuentro mi archivo

De forma predeterminada, Maglev guarda en `Download/Maglev`. Revisa **Ajustes → Almacenamiento** para ver la carpeta de descargas y si **Ordenar por tipo** está activado. Consulta [Dónde van los archivos](/maglev/docs/guides/storage-and-folders).

## La app se cierra al abrirse en un teléfono antiguo

Las correcciones para Android 7 antiguo llegaron en versiones recientes. Instala el APK más reciente para la arquitectura de tu teléfono (`armeabi-v7a` para teléfonos antiguos de 32 bits, `arm64-v8a` para la mayoría de teléfonos modernos). Consulta [Instalar Maglev](/maglev/docs/start/install).

## Compartir con Maglev no hace nada

Prueba a copiar el enlace y abrir **Transferencias**; Maglev ofrece el enlace copiado en una barra en la parte superior. Si una app concreta comparte un enlace con un formato roto, infórmalo con **Ajustes → Acerca de → Informar de un error**.
