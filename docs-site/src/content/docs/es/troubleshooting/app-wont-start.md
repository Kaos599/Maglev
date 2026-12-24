---
title: "El descargador no se inició"
description: "Soluciona el error El descargador no se inició en Maglev para Android: poco almacenamiento, actualizaciones defectuosas, permisos y reinstalar un APK oficial."
sidebar:
  order: 4
---

Maglev muestra **El descargador no se inició** cuando su descargador integrado no puede cargarse o arrancar. Cuando eso pasa, Maglev nunca muestra un progreso de descarga falso.

## Qué probar

1. Toca **Iniciar el descargador** (o **Reintentar**) en la pantalla.
2. Si el error menciona almacenamiento o permisos, toca **Elegir carpeta otra vez** y elige `Download/Maglev` u otra carpeta con permiso de escritura.
3. Reinicia tu teléfono y abre Maglev de nuevo.
4. Reinstala el APK más reciente que corresponda a tu teléfono desde [GitHub Releases](https://github.com/Kaos599/Maglev/releases/latest) (`arm64-v8a` para la mayoría de teléfonos, `armeabi-v7a` para teléfonos antiguos de 32 bits, o `universal`).

Si sigue fallando, toca **Copiar detalles** si aparece y sigue [Informar de un error](/maglev/docs/troubleshooting/report-a-bug).
