---
title: "Velocidad, cola y uso compartido"
description: "Define los límites de velocidad de descarga y subida, las conexiones por torrent, las transferencias activas y las reglas automáticas para cuando los torrents dejan de compartir en Maglev."
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> <strong>Ajustes → Velocidad y uso compartido</strong> define los límites de velocidad, cuántas transferencias se ejecutan a la vez y cuándo deja de compartir un torrent.
</div>

La velocidad de torrents y enlaces está limitada por tu conexión, las personas que comparten el archivo y los propios ajustes de Maglev. Los ajustes para esto están en **Ajustes → Velocidad y uso compartido** y **Ajustes → Red**.

## Velocidad

- **Límite de descarga** y **Límite de subida** limitan la rapidez máxima de Maglev. Elige un número o **Sin límite**.
- **Conexiones por torrent** es a cuántos pares puede conectarse un torrent. Más puede ayudar en un torrent concurrido y gasta más batería.

Un límite de velocidad se aplica a todo. Para una descarga de enlace, también puedes definir un límite en su propia hoja.

## Cola

- **Descargas activas** es cuántos torrents se ejecutan a la vez. Los demás esperan en la cola.
- **Compartiendo a la vez** es cuántos torrents terminados pueden compartir al mismo tiempo.
- **Abandonar un torrent atascado después de** libera el lugar de un torrent que no encuentra a nadie. Muestra «Nadie lo comparte todavía» con **Seguir intentando**.
- **Detener al terminar** detiene un torrent terminado en lugar de compartirlo.
- **Compartir hasta haber subido N× el tamaño** y **Compartir como máximo** dejan de compartir a un ratio o un tiempo que elijas.

El menú ⋮ propio de un torrent puede saltarse estos ajustes para ese torrent.

## Siembra y datos móviles

Sembrar es subir las partes que ya tienes a otras personas. Usa tu subida y, con datos móviles, gasta tu plan de datos. **Compartir con datos móviles** en **Ajustes → Red** decide si puede. **Solo Wi-Fi** y **Descargar solo con VPN** también retienen transferencias; sus tarjetas dicen qué regla las retiene y ofrecen **Reanudar de todos modos**.

## Pares, trackers y puertos

- Los **pares** son otras personas que tienen el archivo. Las **semillas** lo tienen entero.
- Los **trackers** ayudan a los pares a encontrarse. **DHT** y el **Descubrimiento de pares local** los encuentran sin un tracker.
- **Puerto de entrada**, **UPnP**, el cifrado y la lista de bloqueo de IP están en **Ajustes → Red → Avanzado**. Cambiarlos te pide reiniciar el descargador.

## Hacerlo más rápido

1. Pocas semillas: abre el torrent y revisa sus pares y trackers.
2. Una regla de pausa: busca una tarjeta que diga por qué está retenido.
3. Un límite de velocidad, o demasiadas descargas activas.
4. Condiciones de Wi-Fi o VPN, o una conexión débil.
5. La propia fuente es lenta. Prueba otro resultado.
