# Instalar Maglev en Android

_Instala Maglev en Android 7.0 o posterior en menos de un minuto, elige el APK correcto para tu teléfono, verifica la clave de firma y mantente al día._

**Respuesta rápida:** Descarga Maglev-v1.7-universal.apk (funciona en cualquier teléfono con Android 7.0 o posterior), ábrelo y toca **Instalar**. Gratis, de código abierto y sin necesidad de cuenta.

## Instalar en 4 pasos

1. Abre la [página de descarga de Maglev](https://harshdayal.dev/maglev#install) o la [última versión en GitHub](https://github.com/Kaos599/Maglev/releases/latest).
2. Descarga el APK recomendado para tu teléfono (la mayoría usa `arm64-v8a`; si no estás seguro, elige `universal`).
3. Abre el archivo descargado y toca **Instalar**. Si Android lo pide, permite que tu navegador o gestor de archivos instale apps desde esa fuente.
4. Abre **Maglev** y sigue las pantallas del primer inicio para permitir las notificaciones y elegir tu carpeta de descargas.

## Confía solo en las fuentes oficiales

Instala Maglev solo desde [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) o [harshdayal.dev/maglev](https://harshdayal.dev/maglev).

Maglev es una app de Android para teléfonos, tabletas, Chromebooks y emuladores, en Android 7.0 y posterior. La app de Android es el único Maglev oficial.

## Actualizaciones

Abre **Ajustes → Actualizaciones → Buscar actualizaciones** dentro de Maglev para instalar nuevas versiones. El soporte de video (yt-dlp) se actualiza aparte por Wi-Fi en **Ajustes → Sitios de video**.

## Opciones avanzadas

  ### ¿Qué archivo APK debo elegir? (descargas más pequeñas)

Cada versión en GitHub incluye cuatro archivos. Versión actual: **1.7**.

        Archivo
        Elígelo para

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Actualizar automáticamente con Obtainium

Si usas Obtainium, añade esta URL del repositorio para seguir las versiones automáticamente:

  ```
https://github.com/Kaos599/Maglev
```

  ### Comprobar que el archivo es auténtico (huella SHA-256)

Todos los APK oficiales de Maglev están firmados con el mismo certificado. Su huella SHA-256 es:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

También puedes comparar el hash del archivo con SHA256SUMS en la página de la versión de GitHub, o ejecutar apksigner verify --print-certs &lt;file.apk&gt;.
