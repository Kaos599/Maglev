---
title: "Permisos de Android que usa Maglev"
description: "Todos los permisos de Android que declara Maglev, la función exacta que los necesita, cómo desactivarlos después y los permisos sensibles que Maglev nunca pide."
sidebar:
  order: 4
---

Maglev solo pide los permisos que necesita un descargador. La mayoría son permisos normales, que Android concede al instalar sin preguntar. Solo ves un aviso para las notificaciones (Android 13 o posterior), el almacenamiento (Android 10 o anterior) y la exención de batería cuando tocas **Permitir** durante el primer inicio.

## Qué declara Maglev

| Permiso | Por qué lo usa Maglev |
| --- | --- |
| `INTERNET` | Descarga archivos y torrents, abre páginas de video y busca versiones nuevas. |
| `ACCESS_NETWORK_STATE` | Lee si estás conectado y si la conexión es Wi-Fi o datos móviles, para que se puedan aplicar Solo Wi-Fi y otras reglas de red. |
| `CHANGE_NETWORK_STATE` | Permite que Boost solicite una conexión de datos móviles mientras una descarga también usa Wi-Fi, para que ambas funcionen juntas. |
| `ACCESS_WIFI_STATE` | Lee si estás en Wi-Fi, para Solo Wi-Fi, y mantiene el bloqueo de Wi-Fi mientras descargas. No lee el nombre de tu red. |
| `WAKE_LOCK` | Mantiene despiertos el procesador y el Wi-Fi mientras hay una descarga, para que no se corte al apagarse la pantalla. |
| `FOREGROUND_SERVICE` | Ejecuta las descargas en un servicio en primer plano con una notificación, para que Android no las detenga al salir de la app. |
| `FOREGROUND_SERVICE_DATA_SYNC` | Declara el tipo de servicio para mover datos en segundo plano. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Declara el tipo de servicio para la transferencia entre pares en Android 14 o posterior, que no tiene el límite de seis horas. |
| `POST_NOTIFICATIONS` | Muestra el progreso de las descargas, los avisos de finalización y la notificación del servicio. En Android 13 o posterior, Android pregunta antes de que Maglev pueda mostrarlas. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Abre la pantalla de ajustes de batería en el primer inicio, para que dejes que Maglev siga funcionando. Android muestra su propia confirmación. |
| `WRITE_EXTERNAL_STORAGE` | Guarda los archivos terminados en Download/Maglev en Android 10 o anterior. Está limitado a esas versiones, así que un Android más nuevo no lo pide. |

El módulo del motor también declara dos permisos normales: `RECEIVE_BOOT_COMPLETED`, para reiniciar las descargas sin terminar tras un reinicio o una actualización de la app, y `POST_PROMOTED_NOTIFICATIONS`, para que la notificación de descarga pueda aparecer como Live Update en Android 16 o posterior.

## Permisos del actualizador

El actualizador integrado añade estos permisos al manifiesto. Una compilación para una tienda deja fuera el actualizador y estos permisos, porque la tienda instala las actualizaciones por su cuenta.

| Permiso | Por qué lo usa el actualizador |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | Entrega al instalador de Android el APK de Maglev descargado. |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Permite que una actualización del mismo instalador omita la pantalla de confirmación en Android 12 o posterior. |
| `ENFORCE_UPDATE_OWNERSHIP` | Permite que el actualizador reclame la propiedad de la actualización en Android 14 o posterior, para que Android la acepte. |

## Qué no pide Maglev

Maglev nunca pide la ubicación. Tampoco pide permisos de contactos, cámara, micrófono, teléfono, SMS ni superposición. Los permisos de superposición (`SYSTEM_ALERT_WINDOW`), biometría (`USE_BIOMETRIC`) y huella digital (`USE_FINGERPRINT`) están bloqueados explícitamente, así que quedan fuera de la app aunque una biblioteca los pida. Maglev no usa ninguno.
