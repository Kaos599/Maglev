---
title: "Mensajes de error de debrid"
description: "Soluciona los mensajes de error al enviar torrents por TorBox, AllDebrid, Real-Debrid u Offcloud, incluidas claves de API, planes caducados y trabajos fallidos."
sidebar:
  order: 5
---

<!-- generado por scripts/gen-errors.mjs: edita data/error-notes.yaml -->

Mensajes que aparecen cuando un servicio debrid detiene o rechaza un torrent. Todo trabajo detenido puede volver a descargarse directamente. Los mensajes usan TorBox como servicio de ejemplo; el tuyo muestra su propio nombre.

Relacionado: [Servicios debrid](/maglev/docs/guides/debrid)

## Mensajes

<h3 id="debrid-sign-in">TorBox cerró tu sesión</h3>

Vuelve a iniciar sesión para continuar.

<p class="maglev-err-code">Código: <code>DEBRID_SIGN_IN</code></p>

<h3 id="debrid-confirm">TorBox quiere confirmar este inicio de sesión</h3>

Abre el correo que te envió TorBox y vuelve a intentarlo.

<p class="maglev-err-code">Código: <code>DEBRID_CONFIRM</code></p>

<h3 id="debrid-account-closed">TorBox cerró esta cuenta</h3>

Desconéctala o descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_ACCOUNT_CLOSED</code></p>

<h3 id="debrid-plan">Tu plan de TorBox no permite esto</h3>

Descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_PLAN</code></p>

<h3 id="debrid-plan-no-apps">Tu plan de TorBox no se puede usar desde apps</h3>

Descárgalo directamente o cambia a un plan de pago de TorBox.

<p class="maglev-err-code">Código: <code>DEBRID_PLAN_NO_APPS</code></p>

<h3 id="debrid-too-large">Demasiado grande para tu plan de TorBox</h3>

Este torrent supera el límite de tamaño de tu plan de TorBox. Descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_TOO_LARGE</code></p>

<h3 id="debrid-limit">Tu cuenta de TorBox está llena</h3>

Todas sus descargas activas están en uso. Inténtalo de nuevo cuando termine una.

<p class="maglev-err-code">Código: <code>DEBRID_LIMIT</code></p>

<h3 id="debrid-quota">Agotaste la cuota de descargas de TorBox de hoy</h3>

Inténtalo más tarde o descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_QUOTA</code></p>

<h3 id="debrid-unavailable">TorBox no responde</h3>

Maglev lo volverá a intentar solo.

<p class="maglev-err-code">Código: <code>DEBRID_UNAVAILABLE</code></p>

<h3 id="debrid-failed">TorBox no pudo obtener este torrent</h3>

Puede que nadie lo esté compartiendo.

<p class="maglev-err-code">Código: <code>DEBRID_FAILED</code></p>

<h3 id="debrid-refused">TorBox rechazó este torrent</h3>

Descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_REFUSED</code></p>

<h3 id="debrid-network-refused">TorBox no permite esta red</h3>

Desactiva tu VPN o prueba otra red.

<p class="maglev-err-code">Código: <code>DEBRID_NETWORK_REFUSED</code></p>

<h3 id="debrid-gone">Este torrent ya no está en TorBox</h3>

Se eliminó allí.

<p class="maglev-err-code">Código: <code>DEBRID_GONE</code></p>

<h3 id="debrid-other-account">Esto se envió con otra cuenta de TorBox</h3>

Envíalo otra vez con la cuenta que usas ahora.

<p class="maglev-err-code">Código: <code>DEBRID_OTHER_ACCOUNT</code></p>

<h3 id="debrid-unknown">TorBox tuvo un problema</h3>

Algo salió mal. Inténtalo de nuevo o descárgalo directamente.

<p class="maglev-err-code">Código: <code>DEBRID_UNKNOWN</code></p>
