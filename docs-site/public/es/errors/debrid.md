# Mensajes de error de debrid

_Soluciona los mensajes de error al enviar torrents por TorBox, AllDebrid, Real-Debrid u Offcloud, incluidas claves de API, planes caducados y trabajos fallidos._

Mensajes que aparecen cuando un servicio debrid detiene o rechaza un torrent. Todo trabajo detenido puede volver a descargarse directamente. Los mensajes usan TorBox como servicio de ejemplo; el tuyo muestra su propio nombre.

Relacionado: [Servicios debrid](/maglev/docs/guides/debrid)

## Mensajes

### TorBox cerró tu sesión

Vuelve a iniciar sesión para continuar.

Código: DEBRID_SIGN_IN

### TorBox quiere confirmar este inicio de sesión

Abre el correo que te envió TorBox y vuelve a intentarlo.

Código: DEBRID_CONFIRM

### TorBox cerró esta cuenta

Desconéctala o descárgalo directamente.

Código: DEBRID_ACCOUNT_CLOSED

### Tu plan de TorBox no permite esto

Descárgalo directamente.

Código: DEBRID_PLAN

### Tu plan de TorBox no se puede usar desde apps

Descárgalo directamente o cambia a un plan de pago de TorBox.

Código: DEBRID_PLAN_NO_APPS

### Demasiado grande para tu plan de TorBox

Este torrent supera el límite de tamaño de tu plan de TorBox. Descárgalo directamente.

Código: DEBRID_TOO_LARGE

### Tu cuenta de TorBox está llena

Todas sus descargas activas están en uso. Inténtalo de nuevo cuando termine una.

Código: DEBRID_LIMIT

### Agotaste la cuota de descargas de TorBox de hoy

Inténtalo más tarde o descárgalo directamente.

Código: DEBRID_QUOTA

### TorBox no responde

Maglev lo volverá a intentar solo.

Código: DEBRID_UNAVAILABLE

### TorBox no pudo obtener este torrent

Puede que nadie lo esté compartiendo.

Código: DEBRID_FAILED

### TorBox rechazó este torrent

Descárgalo directamente.

Código: DEBRID_REFUSED

### TorBox no permite esta red

Desactiva tu VPN o prueba otra red.

Código: DEBRID_NETWORK_REFUSED

### Este torrent ya no está en TorBox

Se eliminó allí.

Código: DEBRID_GONE

### Esto se envió con otra cuenta de TorBox

Envíalo otra vez con la cuenta que usas ahora.

Código: DEBRID_OTHER_ACCOUNT

### TorBox tuvo un problema

Algo salió mal. Inténtalo de nuevo o descárgalo directamente.

Código: DEBRID_UNKNOWN
