---
title: "Mensajes de error al iniciar la app"
description: "Soluciona los mensajes de error cuando Maglev muestra El descargador no se inició: fallos de bibliotecas nativas, poco almacenamiento o inicio de Android."
sidebar:
  order: 6
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Mensajes que aparecen cuando Maglev no puede iniciar su descargador.

Relacionado: [El descargador no se inició](/maglev/docs/troubleshooting/app-wont-start)

## Mensajes

<h3 id="engine-unavailable">El descargador no se inició</h3>

La parte nativa del descargador de la app no se pudo cargar.

**Qué hacer:** Toca **Iniciar el descargador**. Si el problema continúa, reinstala el APK que corresponde a tu teléfono.

Relacionado: [La app no se inicia](/maglev/docs/troubleshooting/app-wont-start)

<p class="maglev-err-code">Código: <code>ENGINE_UNAVAILABLE</code></p>

<h3 id="not-initialized">El descargador no está en marcha</h3>

Maglev intentó añadir una transferencia antes de que el descargador terminara de iniciarse.

**Qué hacer:** Toca **Iniciar el descargador** e inténtalo de nuevo.

Relacionado: [La app no se inicia](/maglev/docs/troubleshooting/app-wont-start)

<p class="maglev-err-code">Código: <code>NOT_INITIALIZED</code></p>
