# Referencia de ajustes de Maglev

_Índice completo de las 39 pantallas de Ajustes y las 245 opciones de Maglev para Android, con explicaciones claras y valores predeterminados._

Usa el cuadro de búsqueda de la parte superior de la pestaña **Ajustes** de Maglev para saltar directamente a cualquier opción y resaltarla. Esta página enumera las 245 opciones de 39 pantallas.

## About

| Opción | Sección | Notas |
|---|---|---|
| Help and guides | General | Abre la guía de usuario de Maglev en tu navegador. |
| Report a bug | General | Abre el formulario de errores de GitHub con la versión de la app y los datos del teléfono ya rellenados. Incluye el registro de depuración o el informe de fallos cuando puedas. |
| Export debug log | General | Crea un registro de depuración y abre la hoja de compartir, después de un aviso de que puede incluir nombres de archivo y direcciones de sitios web. Úsalo cuando informes de un error y compártelo solo con alguien de confianza. |
| Built by Kaos | General | Acredita al desarrollador, Kaos, y abre el código fuente de Maglev en GitHub. |
| Reddit community | General | Abre r/MaglevDownloader, la comunidad de Maglev en Reddit. |
| Support Maglev | General | Abre las formas de apoyar a Maglev: GitHub Sponsors, Ko-fi y UPI. Úsalo si quieres ayudar a mantener Maglev gratis y sin anuncios. |
| Clear crash log | General | Borra el registro de fallos guardado en este teléfono. Solo aparece cuando existe un registro de fallos. |
| Website | General | Abre la web de Maglev en tu navegador. Solo aparece cuando la compilación incluye una dirección web. |
| Privacy policy | General | Abre la política de privacidad en tu navegador. Solo aparece cuando la compilación incluye una dirección de política de privacidad. |
| Open-source license | General | Muestra GPL-3.0 y abre la página de licencias. |
| Source code on GitHub | General | Abre el código fuente de Maglev en GitHub. |
| Copy crash report | General | Copia el informe de fallos para que puedas pegarlo en un informe de error. Solo aparece cuando existe un registro de fallos. |
| Clear slow start notes | General | Elimina las notas de inicio lento registradas. |
| Copy slow start report | General | Copia el informe de inicio lento al portapapeles, listo para pegar en un informe de error. |

## Adding and finishing

| Opción | Sección | Notas |
|---|---|---|
| Close when done | When downloads finish | Cierra Maglev cuando termina la última descarga. Predeterminado: Desactivado. |
| Resume after restart | When downloads finish | Continúa las descargas después de que el teléfono se reinicie o Maglev se actualice. Predeterminado: Activado. |
| Start shared links right away | Adding downloads | Inicia al instante los enlaces magnet, archivos torrent y enlaces de archivo compartidos con todos sus archivos, sin tarjeta. Predeterminado: Desactivado. Un archivo torrent desde un gestor de archivos todavía pregunta qué archivos, y las páginas web siguen mostrando la tarjeta. |
| Ask about copied links | Adding downloads | Pregunta si quieres descargar un enlace del portapapeles al abrir Maglev. Predeterminado: Activado. Android muestra un aviso cuando Maglev lee el portapapeles. |
| Parts per download | Link downloads | En instalaciones nuevas, Auto ajusta las conexiones. Puedes elegir hasta 32 partes. Tras actualizar se conserva tu elección hasta un máximo de 32, o se mantienen 8 si no habías elegido. |
| Video stream parts at once | Link downloads | Define cuántos fragmentos de una transmisión de video se obtienen a la vez. Predeterminado: 6. Más pueden ser más rápidos en una conexión veloz y usan más memoria. |
| Retry failed downloads | Link downloads | Define la espera antes de que una descarga de enlace fallida lo intente otra vez por sí sola, de 1 a 1440 minutos, o Desactivado. Predeterminado: 5 min. Solo lo intentan de nuevo las descargas que fallaron por una mala conexión o un servidor ocupado. |
| Retry with no limit | Link downloads | Sigue reintentando una descarga fallida con la misma espera en lugar de detenerse tras tres intentos. Predeterminado: Desactivado. Solo se muestra cuando Retry failed downloads no está desactivado. |

## Advanced network

| Opción | Sección | Notas |
|---|---|---|
| Incoming port | Connection | El puerto en el que Maglev escucha conexiones entrantes de pares, de 1024 a 65535. Predeterminado: 6881. |
| UPnP | Connection | Pide a tu router que abra el puerto de entrada automáticamente. Predeterminado: Activado. |
| DHT | Connection | Encuentra pares sin tracker mediante la tabla de hash distribuida. Predeterminado: Activado. |
| Local peer discovery | Connection | Encuentra pares del mismo torrent en tu red local. Predeterminado: Activado. |
| SOCKS5 proxy | Proxy | Envía el tráfico de pares y web a través de un proxy SOCKS5. Predeterminado: Desactivado. |
| Host | Proxy | La dirección del proxy SOCKS5. Predeterminado: 127.0.0.1. |
| Port | Proxy | El puerto en el que escucha el proxy SOCKS5. Predeterminado: 1080. |
| Username | Proxy | El nombre de usuario de un proxy que necesita inicio de sesión. Predeterminado: Ninguno. |
| Password | Proxy | La contraseña de un proxy que necesita inicio de sesión. Predeterminado: Ninguna. |
| Encrypt peer connections | Encryption | Elige si las conexiones con pares se cifran cuando es posible, siempre o nunca. Predeterminado: Cuando es posible. |
| Block bad addresses | IP blocklist | Bloquea pares cuyas direcciones están en el archivo de lista de bloqueo que elijas. Predeterminado: Desactivado. |

## Appearance

| Opción | Sección | Notas |
|---|---|---|
| Mode | General | Define el aspecto de la app: OLED, Dim, Light o System. Predeterminado: OLED. Elige System para seguir el ajuste claro u oscuro del teléfono. |
| Accent | General | Elige el color de resaltado de botones, estados activos y progreso. Predeterminado: Lime. |
| Font | General | Elige el estilo de letra de la interfaz: Clean, Retro o Mono. Predeterminado: Clean. Se aplica en cuanto lo eliges. |
| Download page look | General | Elige cuánto muestra cada descarga en la página de descarga: Compact o Detailed. Predeterminado: Compact. Detailed añade cantidades, conexiones y tiempos. |
| Transfer name lines | General | Define cuántas líneas puede ocupar un nombre de transferencia largo en su tarjeta, o Full name para mostrarlo entero. Predeterminado: 2. |
| File name lines | General | Define cuántas líneas puede ocupar un nombre largo de archivo o carpeta en la lista de archivos de un torrent, o Full name para mostrarlo entero. Predeterminado: 2. |
| Speed totals | General | Muestra la velocidad total de descarga y subida encima de tus transferencias, con Pause all. Predeterminado: Desactivado. |
| Tabs | General | Elige qué pestañas aparecen en la barra y su orden; Transfers y Settings siempre se muestran. Predeterminado: Feeds está oculta. La pestaña Assistant solo aparece mientras el Assistant está activado en Ajustes. |
| Reorder tabs | General | Abre una hoja donde mueves las pestañas arriba o abajo para cambiar su orden. |
| App icon | General | Elige el icono de inicio que Maglev usa en tu pantalla de inicio. Predeterminado: Teal. Solo en Android; el cambio aparece después de salir de Maglev. |
| Swipe to pause or remove | General | Te permite deslizar una descarga a la derecha para pausarla o reanudarla, o a la izquierda para quitarla de la lista. Predeterminado: Activado. Quitar una descarga de la lista conserva sus archivos. |
| Vibration | General | Activa o desactiva vibraciones cortas al tocar, al iniciar descargas y al terminarlas. Predeterminado: Activado. La vibración de las notificaciones se configura en los ajustes de Android. |
| Show file type icons in Transfers | General | Muestra un icono del tipo de archivo en cada descarga de Transferencias. Predeterminado: Activado. |

## Assistant

| Opción | Sección | Notas |
|---|---|---|
| Assistant | General | Añade la pestaña Assistant; cuando está desactivado, la pestaña se oculta y no se envía nada a ninguna parte. Predeterminado: Desactivado. |
| Tokens used | General | Los tokens que el Assistant ha enviado y recibido en este teléfono, con la entrada y la salida en la segunda línea. Solo aparece después del primer uso. |
| Show the usage notice again | General | Vuelve a mostrar el aviso de uso la próxima vez que abras la pestaña Assistant. Solo aparece después de que hayas aceptado el aviso una vez. |
| Address | Provider | La dirección del ordenador que ejecuta tu propio servidor compatible con OpenAI, como Ollama. Aparece para el proveedor Custom, donde se permite http en una dirección privada. |
| Use another provider or paste a key | Provider | Abre el formulario de proveedor para elegir uno, pegar su clave de API, elegir un modelo y probarlo. La clave se guarda en almacenamiento seguro. |

## Auto-download

| Opción | Sección | Notas |
|---|---|---|
| Download new items automatically | General | Comprueba tus feeds en segundo plano y añade los torrents que coinciden. Predeterminado: Desactivado. |
| Check every | General | Con qué frecuencia se ejecuta la comprobación en segundo plano con la descarga automática activada. Predeterminado: 30 min. |
| Add rule | Rules | Abre el editor de reglas para elegir qué elementos nuevos del feed se descargan y de qué feeds. |
| Check now | Status | Ejecuta una comprobación de feeds al momento en lugar de esperar a la siguiente; el estado de arriba muestra lo que encontró. |
| Open Feeds | Rules | Abre la pestaña Feeds, donde sigues feeds; sustituye a Add rule hasta que sigues uno. |
| Skip episodes I already have | Rules | Añade cada episodio una vez, incluso cuando aparecen otras calidades; desactivado añade cada elemento que coincide. Predeterminado: Activado. |
| Start paused | Rules | Los torrents añadidos esperan hasta que los reanudes. Predeterminado: Desactivado. |
| Rule is on | Rules | Si esta regla se ejecuta; desactivada la mantiene en la lista pero no añade nada. Predeterminado: Activado. |

## Backup and restore

| Opción | Sección | Notas |
|---|---|---|
| Export backup | General | Guarda tus ajustes, marcadores, listas, torrents y descargas en un archivo de copia de seguridad, sin contraseñas, claves de API ni tokens. Hazlo antes de cambiar de teléfono o después de dejar las cosas como te gustan. |
| Restore from backup | General | Abre un archivo de copia de seguridad y muestra qué contiene para que elijas qué restaurar. |
| Settings | What to restore | Restaura tus ajustes, preferencias del navegador, marcadores y tus elecciones de actualizaciones y listas. Reemplaza los ajustes de este teléfono después de que confirmes. |
| Search sources | What to restore | Restaura tus fuentes de búsqueda y cuáles están activadas. |
| Feeds, rules and watched titles | What to restore | Restaura tus feeds, sus reglas de descarga automática y los títulos que vigilas. |
| Schedule | What to restore | Restaura tus descargas programadas y sus reglas. |
| Assistant | What to restore | Restaura tus preferencias del asistente. |
| Torrents | What to restore | Añade otra vez los torrents de la copia, en pausa. Los archivos no están en la copia, así que Maglev comprueba primero la carpeta guardada. |
| Downloads | What to restore | Añade otra vez las descargas de la copia, en pausa. Los archivos no están en la copia, así que Maglev comprueba primero la carpeta guardada. |
| Include stats | General | Añade tus estadísticas de descargas a la copia, incluidos los nombres de lo que descargaste y los sitios de donde vino. Predeterminado: Desactivado. |
| Stats | What to restore | Restaura las estadísticas guardadas en el archivo de copia. Solo aparece cuando el archivo tiene estadísticas. |

## Browser

| Opción | Sección | Notas |
|---|---|---|
| Bookmarks | Your pages | Abre tus páginas guardadas, donde puedes buscarlas, renombrarlas o quitarlas. |
| Import bookmarks | Your pages | Añade marcadores desde un archivo HTML o un ZIP de Safari. |
| Export bookmarks | Your pages | Guarda tus marcadores como un archivo HTML que otros navegadores pueden importar. |
| History | Your pages | Abre las páginas que visitaste, agrupadas por día. |
| General | Browsing | Abre los ajustes generales del navegador: motor de búsqueda, tamaño de texto, páginas, enlaces y pestañas. |
| Start page | Browsing | Abre los ajustes de la página de inicio para sitios visitados a menudo y marcadores. |
| Privacy and site data | Privacy and safety | Abre la navegación privada, el historial, las cookies y los ajustes de borrado de datos. |
| Ads and pop-ups | Privacy and safety | Abre el bloqueo de anuncios, las listas de filtros, los sitios permitidos y los ajustes de ventanas emergentes. |
| Found files and security | More | Abre los interruptores de archivos encontrados y seguridad. |

## Browser · Ads and pop-ups

| Opción | Sección | Notas |
|---|---|---|
| Ad blocking | Ads | Bloquea anuncios y rastreadores en las páginas que abres. Predeterminado: Activado. Desactívalo solo cuando un sitio no funcione con el bloqueo activado. |
| Allowed sites | Ads | Sitios donde el bloqueo está desactivado, para que carguen sus anuncios y rastreadores. Quita un sitio aquí para bloquearlo de nuevo. |
| Ask me | Pop-ups and redirects | Pregunta con una tarjeta antes de abrir una ventana emergente; es lo predeterminado. |
| Always block | Pop-ups and redirects | Bloquea ventanas emergentes y redirecciones sin preguntar. |
| Always allow | Pop-ups and redirects | Deja que las ventanas emergentes se abran en una pestaña nueva sin preguntar. |
| Sites with their own setting | Pop-ups and redirects | Cada sitio donde definiste reglas de ventanas emergentes o redirecciones solo para ese sitio. |
| Filter lists | Ads | Abre las listas que deciden qué se bloquea, con un interruptor para cada una. Ábrela para activar o desactivar una lista, o para actualizarlas. |
| Blocked pop-ups | Pop-ups and redirects | Enumera las ventanas emergentes bloqueadas para cada sitio, donde puedes desbloquearlas o permitirlas. |

## Browser · Allowed sites

| Opción | Sección | Notas |
|---|---|---|
| Search sites | General | Filtra los sitios permitidos a medida que escribes parte de una dirección. |
| Blocking on this site | General | Los sitios donde Blocking on this site está desactivado, para que carguen sus anuncios. Desactívalo para un sitio desde el menú ⋮ de la página y quítalo aquí para bloquearlo de nuevo. |

## Browser · Blocked pop-ups

| Opción | Sección | Notas |
|---|---|---|
| Search sites | General | Filtra la lista de ventanas emergentes bloqueadas por sitio o por la dirección de un enlace bloqueado. |

## Browser · Filter lists

| Opción | Sección | Notas |
|---|---|---|
| EasyList | Built in | Bloquea anuncios en la mayoría de las webs. Predeterminado: Activado. |
| uBlock Origin filters | Built in | Bloquea más anuncios y ventanas emergentes que EasyList pasa por alto. Predeterminado: Activado. |
| EasyPrivacy | Built in | Bloquea rastreadores que te siguen de sitio en sitio. Predeterminado: Activado. |
| uBlock Origin privacy | Built in | Bloquea más rastreadores, incluido el rastreo añadido a los enlaces. Predeterminado: Activado. |
| uBlock Origin badware | Built in | Bloquea sitios conocidos por estafas y software malicioso. Predeterminado: Activado. |
| uBlock Origin unbreak | Built in | Deja pasar lo que los sitios necesitan para que las páginas sigan funcionando. Predeterminado: Activado. |
| uBlock Origin quick fixes | Built in | Aplica correcciones del mismo día para sitios que otras listas rompen. Predeterminado: Activado. |
| Adblock Warning Removal List | Built in | Desactiva los muros de «desactiva tu bloqueador de anuncios» que muestran algunos sitios. Predeterminado: Activado. |
| Maglev fixes | Built in | Detecta ventanas emergentes de inicio de sesión y banners de «abrir en app» que otras listas pasan por alto. Predeterminado: Activado. |
| HaGeZi Pro: trackers and telemetry | Built in | Bloquea servidores de rastreo, telemetría y anuncios que detectan los bloqueadores de DNS. Predeterminado: Desactivado. Actívala si quieres cobertura extra más allá de las listas integradas. |
| StevenBlack hosts | Built in | Añade una gran lista de hosts de direcciones de anuncios y software malicioso. Predeterminado: Desactivado. Actívala si quieres cobertura extra más allá de las listas integradas. |
| Malware | Malware | El grupo Malware de listas de uBlock Origin, para sitios que difunden estafas, phishing y descargas maliciosas. |
| Multipurpose | Multipurpose | El grupo Multipurpose de listas generales de hosts que bloquean servidores de anuncios y rastreo. |
| Annoyances | Annoyances | El grupo Annoyances de listas que ocultan avisos de cookies, widgets sociales y superposiciones de ventanas emergentes. |
| Regions | Regions | Muestra las listas para idiomas y países, y cuántas están activadas. |
| Add list address | Built in | Añade tu propia lista de hosts o filtros desde una dirección https. Úsalo para una lista que un sitio o un amigo te da como enlace. |
| Update now | General | Descarga la versión más reciente de cada lista activada. Tócalo cuando una lista parezca estar desactualizada o el bloqueo deje pasar algo. |

## Browser · Found files and security

| Opción | Sección | Notas |
|---|---|---|
| Hide small files in Find videos | Found files | Oculta video y audio de menos de 1 MB e imágenes de menos de 50 KB en la lista de archivos encontrados. Predeterminado: Activado. |
| Name found files after the page | Found files | Nombra un archivo encontrado como la página cuando el sitio le da un nombre sin sentido. Predeterminado: Activado. |
| Show Found button | Found files | Muestra un botón Found sobre las páginas web. Mantenlo pulsado y arrástralo para moverlo; Found también está siempre en el menú ⋮ de la página. Predeterminado: Activado. |
| Use https when possible | Security | Prueba primero la dirección https segura de una página antes que la http simple. Predeterminado: Activado. |

## Browser · General

| Opción | Sección | Notas |
|---|---|---|
| DuckDuckGo | Search engine | El motor predeterminado: busca con DuckDuckGo cuando escribes palabras en lugar de una dirección. |
| Add search engine | Search engine | Añade tu propio motor de búsqueda, hasta ocho, con %s donde van las palabras de búsqueda. Úsalo para un motor como SearXNG o Kagi que no esté en la lista. |
| Google | Search engine | Busca con Google cuando escribes palabras en lugar de una dirección. |
| Bing | Search engine | Busca con Bing cuando escribes palabras en lugar de una dirección. |
| Brave | Search engine | Busca con Brave cuando escribes palabras en lugar de una dirección. |
| Open links from other apps | Links from other apps | Hace que Maglev sea tu navegador predeterminado para los enlaces que abren otras apps. Predeterminado: Activado. Desactívalo para dejar que Android use otro navegador o te pregunte cada vez. |
| Desktop site by default | Pages | Pide a los sitios su versión de escritorio de forma predeterminada. Predeterminado: Desactivado. |
| Text size | Text size | Define el tamaño del texto de las páginas, del 50% al 200%. Predeterminado: 100%. Súbelo cuando el texto cueste de leer en páginas pequeñas. |
| Open links in this group | Tabs | Pone un enlace que abre una pestaña en el grupo de esa pestaña. Predeterminado: Desactivado. Actívalo si guardas tus pestañas en grupos. |
| Dark pages | Pages | Oscurece las páginas que solo tienen aspecto claro mientras Maglev está en oscuro. Predeterminado: Activado. |

## Browser · Privacy and site data

| Opción | Sección | Notas |
|---|---|---|
| Clear browsing data | Cookies and site data | Borra historial, cookies, datos de sitios y páginas en caché, cada uno con su propia casilla. Úsalo cuando quieras cerrar sesión en sitios o liberar espacio. |
| Private browsing | History | No guarda historial ni pestañas abiertas y borra cookies y páginas en caché al salir del navegador. Predeterminado: Desactivado. Actívalo para la navegación que no quieras que se guarde. |
| Keep pop-up and ad choices from private tabs | History | Conserva las elecciones de ventanas emergentes y anuncios que haces en pestañas privadas después de que termina la navegación privada. Predeterminado: Desactivado. Actívalo si quieres que esas elecciones permanezcan. |
| Save history | History | Conserva las páginas que abres en este teléfono. Predeterminado: Activado. |
| Suggest from history | History | Muestra páginas que coinciden bajo la barra de direcciones mientras escribes. Predeterminado: Activado. |
| Clear history when Maglev closes | History | Borra el historial al cerrar Maglev y otra vez al iniciarse de nuevo. Predeterminado: Desactivado. |
| Clear history | History | Elimina el historial guardado de un rango que elijas, desde la última hora hasta todo el tiempo. |
| Block cookies from other sites | Cookies and site data | Rechaza las cookies que ponen sitios distintos al que está en la barra de direcciones. Predeterminado: Activado. |
| Ask sites not to sell or share my data | Cookies and site data | Envía la señal Global Privacy Control que pide a los sitios que no vendan ni compartan tus datos. Predeterminado: Activado. |

## Browser · Sites with their own setting

| Opción | Sección | Notas |
|---|---|---|
| Block automatic redirects | General | Impide que este sitio te lleve por su cuenta a otro sitio. Predeterminado: Desactivado. Actívalo para un sitio que te redirige continuamente a alguna parte. |
| Add destination | General | Añade una dirección a la que este sitio puede redirigirte, incluso por su cuenta. |
| Pop-ups | General | Elige las ventanas emergentes de este sitio: predeterminado del navegador, permitir siempre o bloquear siempre. Predeterminado: Usar el predeterminado del navegador. |
| Add site | General | Abre los ajustes propios de un sitio después de escribir su dirección. Úsalo cuando un sitio necesita sus propias reglas de ventanas emergentes o redirecciones. |
| Search sites | General | Filtra la lista de sitios a medida que escribes parte de una dirección. |

## Browser · Start page

| Opción | Sección | Notas |
|---|---|---|
| Show often visited sites | On a blank tab | Muestra los sitios que más abres, a partir de tu historial, en una pestaña en blanco. Predeterminado: Activado. |
| Show bookmarks | On a blank tab | Muestra tus marcadores como mosaicos en una pestaña en blanco. Predeterminado: Activado. |

## Debrid services

| Opción | Sección | Notas |
|---|---|---|
| Debrid services | General | Conecta un servicio debrid de pago que descarga torrents en sus servidores y te envía los archivos por un enlace directo. Maglev funciona igual sin uno. |
| Use debrid | General | Muestra una elección Direct o Debrid cuando añades un torrent. Predeterminado: Desactivado. |
| TorBox | Services | Abre la hoja de TorBox para iniciar sesión con un código o pegar una clave de API, y para desconectar. Un plan Free no se puede usar desde apps, así que necesita un plan de pago. |
| AllDebrid | Services | Abre la hoja de AllDebrid para iniciar sesión con un PIN o pegar una clave de API, y para desconectar. Es experimental y necesita un plan de pago. |
| Real-Debrid | Services | Abre la hoja de Real-Debrid para iniciar sesión con un código o pegar un token de API, y para desconectar. Es experimental y necesita un plan de pago. |
| Offcloud | Services | Abre la hoja de Offcloud para pegar una clave de API y desconectar. Es experimental y necesita un plan de pago. |
| Default for new torrents | Adding torrents | Define con qué empieza Add torrent, Direct o un servicio conectado. Predeterminado: Direct. |
| If the service doesn't have it | Adding torrents | Elige qué pasa cuando el servicio no tiene un torrent en caché: preguntar, obtenerlo allí o descargar directamente. Predeterminado: Preguntar. |
| Remove from the service after download | Adding torrents | Quita el torrent de tu cuenta debrid una vez que los archivos están en tu teléfono, lo que libera espacio. Predeterminado: Activado. |

## Languages

| Opción | Sección | Notas |
|---|---|---|
| Your languages | Your languages | Los idiomas que Maglev prueba, del primero al último, con flechas para reordenar y un botón de cerrar para quitar cada uno. Predeterminado: Vacío, siguiendo el teléfono. |
| All languages | All languages | Busca en todos los idiomas y toca uno para añadirlo a tu lista. |

## Licenses

| Opción | Sección | Notas |
|---|---|---|
| Read the license | General | Abre en GitHub el texto completo de la GNU General Public License v3.0, la licencia que usa Maglev. |
| Built with | General | Los proyectos de código abierto con los que se construye Maglev, cada uno con su licencia; toca uno para abrir su página. |

## Network

| Opción | Sección | Notas |
|---|---|---|
| Wi-Fi only | General | Pausa las descargas mientras estás con datos móviles. Predeterminado: Desactivado. |
| Share on mobile data | General | Deja que los torrents terminados sigan subiendo con datos móviles; desactivado, compartir espera a Wi-Fi. Predeterminado: Desactivado. |
| Only download over a VPN | General | Pausa las descargas mientras no hay una VPN conectada. Predeterminado: Desactivado. |
| Advanced | General | Abre los ajustes avanzados de red para puerto, búsqueda de pares, proxy, cifrado y lista de bloqueo de IP. |

## Notifications

| Opción | Sección | Notas |
|---|---|---|
| Finished-download alerts | General | Abre los ajustes de Android para las alertas de descarga terminada, donde eliges su sonido y sus banners. |
| Live progress in status bar | General | Muestra el progreso de las descargas en la parte superior de la pantalla en Android 16 o posterior. La fila abre los ajustes de Live Updates de Android para Maglev. |
| How downloads look in notifications | General | Elige si las descargas comparten una notificación resumen o tienen una cada una, hasta cinco. Predeterminado: One summary. |
| Own notification for big downloads | General | Da a las descargas de más de 1 GB su propia notificación mientras se usa el resumen. Predeterminado: Desactivado. Solo se muestra cuando las descargas usan un resumen. |

## OpenSubtitles

| Opción | Sección | Notas |
|---|---|---|
| Use OpenSubtitles | General | Busca en OpenSubtitles por huella digital y título del archivo. Predeterminado: Desactivado hasta que añadas una clave de API. |
| Use for automatic subtitles | Today's allowance | Permite que las búsquedas automáticas de subtítulos para videos nuevos usen tus descargas de OpenSubtitles, hasta tu límite diario. Predeterminado: Desactivado. |

## Power

| Opción | Sección | Notas |
|---|---|---|
| Charging only | General | Descarga solo mientras el teléfono está enchufado. Predeterminado: Desactivado. |
| Pause below | General | Pausa las descargas cuando la batería baja de este nivel. Predeterminado: 20%. Ponlo en Off para dejar que las descargas funcionen con cualquier nivel de batería. |

## Release notes

| Opción | Sección | Notas |
|---|---|---|
| Release notes | General | Las notas de versión de la versión instalada, una tarjeta por encabezado. Ábrelo después de una actualización para ver qué cambió. |

## Scheduling

| Opción | Sección | Notas |
|---|---|---|
| Use a schedule | General | Activa la programación, para que tus reglas pausen o ralenticen las descargas a horas concretas. Predeterminado: Desactivado. La línea de abajo muestra la regla activa o cuándo ocurre el próximo cambio. |
| Only download at night | General | Añade una regla que pausa las descargas de 07:00 a 01:00, para que solo se ejecuten entre 01:00 y 07:00. El botón desaparece una vez que existe esa regla. |
| Add rule | Rules | Abre una regla nueva, donde eliges los días, las horas y si pausa las descargas o limita su velocidad. La hoja se abre en Pausar de 09:00 a 17:00 todos los días; cambia lo que quieras antes de guardar. |

## Search sources

| Opción | Sección | Notas |
|---|---|---|
| Show adult sources | What sources to show | Enumera las fuentes para adultos en Off para que puedas activarlas; desactivarlo las apaga todas y quita la categoría Adult. Predeterminado: Desactivado. |
| Include adult results in All | What sources to show | Con las fuentes para adultos activadas, también mezcla sus resultados en Todos; desactivado los mantiene solo bajo la etiqueta Adult. Predeterminado: Desactivado. |
| Warn about risky sources | What sources to show | Marca los resultados de fuentes conocidas por subidas falsas o dañinas. Predeterminado: Activado. |
| Clear robot-check passes | What sources to show | Olvida las comprobaciones de robot superadas guardadas para cada sitio, para que te pregunte de nuevo. Solo aparece después de superar una. |
| Wait for slow sources | How search behaves | Cuánto espera Maglev a una fuente lenta antes de descartarla para esa búsqueda. Predeterminado: 8 s. |
| Results per source | How search behaves | El máximo de resultados que se toman de cada fuente en una búsqueda. Predeterminado: 50. |
| Trusted uploaders only | How search behaves | Oculta las subidas de The Pirate Bay de miembros normales. Predeterminado: Activado. |
| Hide dead torrents | How search behaves | Deja fuera los resultados que nadie comparte. Predeterminado: Activado. |
| Show sources for | Show sources for | Filtra las listas de activadas y desactivadas a las fuentes de un tipo de contenido, como Películas o TV. Predeterminado: Todos. |
| Result name lines | Results | Cuántas líneas puede ocupar un nombre de resultado largo en Buscar; Full name lo muestra entero. Predeterminado: 2 líneas. |
| Connect Jackett or Prowlarr | Your own indexer | Añade un servidor Jackett o Prowlarr que ya ejecutas como fuente Torznab, para que puedas buscar en los trackers que admite, incluidos los privados. |

## Settings

| Opción | Sección | Notas |
|---|---|---|
| Stop Maglev | General | Detiene todas las descargas y cierra Maglev después de que confirmes. Las descargas siguen detenidas hasta que vuelvas a abrir Maglev. |

## Sites that use your account

| Opción | Sección | Notas |
|---|---|---|
| Add a site | General | Añade un sitio cuyo inicio de sesión Maglev puede usar para descargas; escribe una dirección como youtube.com. |
| Use a cookies file | General | Despliega la importación de archivo de cookies: exporta cookies.txt en un ordenador, envíalo a tu teléfono e impórtalo aquí para sitios que no inician sesión en el navegador de Maglev. El archivo se guarda cifrado en este teléfono y nunca se incluye en copias de seguridad. |

## Speed and sharing

| Opción | Sección | Notas |
|---|---|---|
| Boost mode | Boost | Usa Wi-Fi y datos móviles juntos para acelerar las descargas. Predeterminado: Desactivado. Gasta más batería y datos móviles, y se detiene al llegar a tu límite, durante roaming o mientras hay una VPN activa. |
| Mobile data limit | Boost mode | Define cuántos datos móviles puede usar el modo Boost antes de detenerse. Predeterminado: 1 GB. Elige entre 50 MB y 1 TB, o desactiva el límite para No limit. |
| Count data used | Boost mode | Elige si el límite de datos móviles se cuenta por día o por mes. Predeterminado: Per day. Solo se muestra cuando hay un límite definido. |
| Month starts on | Boost mode | Define el día del mes en que se renueva tu plan, para que el recuento mensual se reinicie ese día. Predeterminado: 1. Solo se muestra cuando el límite se cuenta por mes. |
| Only while charging | Boost mode | Pausa el modo Boost mientras el teléfono no se está cargando. Predeterminado: Desactivado. |
| Download limit | Speed | Limita la velocidad de descarga, o la deja en No limit. Predeterminado: No limit. |
| Upload limit | Speed | Limita la velocidad de subida usada para compartir, o la deja en No limit. Predeterminado: No limit. |
| Connections per torrent | Speed | Define cuántas conexiones con pares puede usar un torrent. Predeterminado: 60. Escribe un número entero de 10 a 500. |
| Active downloads | Queue | Define cuántos torrents se descargan a la vez; los torrents adicionales esperan en la cola. Predeterminado: 3. Escribe un número de 1 a 100. |
| Stop a stuck torrent after | Queue | Detiene un torrent que no encuentra a nadie después de este tiempo y libera su lugar en la cola. Predeterminado: 10 min. Elige Never para esperar sin límite de tiempo. |
| Sharing at once | Queue | Define cuántos torrents terminados comparten a la vez. Predeterminado: 3. Escribe un número de 1 a 100. |
| Stop when done | Queue | Detiene un torrent terminado en lugar de compartirlo. Predeterminado: Desactivado. Los dos límites de abajo se siguen aplicando a torrents configurados para seguir compartiendo en sus propias opciones. |
| Share until I have uploaded this many times the size | Queue | Deja de compartir después de subir esta cantidad de veces el tamaño del torrent. Predeterminado: ×1.5. Unlimited desactiva el límite de ratio, y 1 significa una copia completa. |
| Share for at most | Queue | Deja de compartir un torrent después de este tiempo. Predeterminado: 6 hours. Unlimited desactiva el límite de tiempo. |

## Stats

| Opción | Sección | Notas |
|---|---|---|
| Stats | App | Abre Estadísticas: lo que descargaste por semana, mes, año o todo el tiempo, en Resumen, Carga, Guardado, Velocidad, Bloqueador y Récords. |
| Forget Stats history | App | Elimina cada descarga, día y mes registrados de Estadísticas; tus archivos descargados se quedan. No se puede deshacer. |
| Year in review | App | La tarjeta Año en revisión, que se ofrece del 1 de diciembre al 31 de enero, donde eliges qué muestra y la compartes. Necesita al menos una descarga terminada ese año. |
| Share year card | App | Comparte la tarjeta del año como imagen mediante la hoja de compartir de Android, después de elegir qué muestra. |
| Keep stats | App | Sigue contando descargas nuevas en Estadísticas en este teléfono; desactivado detiene el recuento nuevo, y lo guardado se queda hasta que lo olvides. Predeterminado: Activado. |

## Storage

| Opción | Sección | Notas |
|---|---|---|
| Download folder | General | Muestra dónde se guardan las descargas terminadas. Predeterminado: Download/Maglev. |
| Change folder | General | Abre el selector de carpetas de Android para elegir otra carpeta de descargas. Las descargas nuevas van allí; los archivos ya guardados se quedan donde están. |
| Use default folder | General | Vuelve a la carpeta de descargas predeterminada. Solo se muestra cuando has elegido una carpeta personalizada. |
| Sort by type | General | Pone las descargas nuevas en una carpeta de su tipo, como Videos o Music. Predeterminado: Activado. |
| Type folders | Type folders | Te permite renombrar la carpeta en la que se guarda cada tipo: Videos, Music, Documents, Archives, Apps, Images y Other. Las filas están desactivadas mientras Sort by type está desactivado. |
| Saved folders | General | Las carpetas que elegiste para una descarga, listas en la tarjeta Save to. Quitar una deja sus archivos donde están. Vuelve a elegir una o limpia la lista. |
| Hide from gallery | General | Mantiene las descargas de Maglev fuera de las apps de Fotos y videos del teléfono. Predeterminado: Desactivado. |

## Storage · Saved folders

| Opción | Sección | Notas |
|---|---|---|
| Clear all | General | Vacía la lista de carpetas guardadas después de que confirmes. Tus archivos se quedan donde están. |

## Subtitle sources

| Opción | Sección | Notas |
|---|---|---|
| Subtitle sources | General | Cada fuente de subtítulos con su interruptor, los idiomas que encuentra y una nota cuando Maglev la desactivó. |

## Subtitles

| Opción | Sección | Notas |
|---|---|---|
| Subtitles | General | Muestra Buscar subtítulos en los videos; desactivado atenúa todas las opciones de abajo y detiene las búsquedas. Predeterminado: Activado. |
| Get subtitles for new videos | General | Obtiene subtítulos para videos nuevos en tus idiomas mientras Maglev está abierto; activarlo pregunta primero, porque los nombres de los videos van a tus fuentes. Predeterminado: Desactivado. |
| Languages | Looking for | Los idiomas que Maglev busca, en orden, en la pantalla Languages. Predeterminado: Vacío, siguiendo el teléfono. |
| Hearing impaired | Looking for | Elige qué hacer con los subtítulos que describen sonidos: mostrarlos junto a los demás, preferirlos o evitarlos. Predeterminado: Show both. |
| Subtitle sources | Where from | Abre la lista de fuentes de subtítulos, donde se puede activar o desactivar cada una. |
| OpenSubtitles | Where from | Abre OpenSubtitles, donde añades una clave de API y puedes iniciar sesión para subir tu límite diario de descargas. |
| Subtitle privacy | General | Una nota de que una búsqueda de subtítulos envía el nombre de archivo del video y una huella digital del archivo a las fuentes que usas, y de que no se envía nada antes de tocar Buscar subtítulos. |

## Tips

| Opción | Sección | Notas |
|---|---|---|
| Tips | App | Abre el mazo de Consejos: tarjetas breves de cómo hacer las cosas por tema, de una en una, y recuerda dónde te quedaste. |

## Updates

| Opción | Sección | Notas |
|---|---|---|
| App version | App | Muestra la versión de Maglev en este teléfono, con una insignia Update available cuando se conoce una más nueva. |
| Check for updates | App | Busca ahora una versión más nueva en GitHub y muestra el resultado bajo la fila. Úsalo cuando no quieras esperar a la comprobación diaria. |
| When an update is found | App | Elige qué pasa cuando se encuentra una versión nueva: avisarte, descargarla por Wi-Fi y preguntar, o instalarla automáticamente. Predeterminado: Download on Wi-Fi, then ask. |
| Check for updates another way | App | Comprueba directamente la lista de versiones de GitHub cuando falla la comprobación firmada normal. Úsalo solo si falla la comprobación habitual; Maglev pregunta primero y no recuerda nada de lo que encuentra. |
| Check automatically | App | Pregunta a GitHub por la última versión una vez al día. Predeterminado: Activado. |
| Update lists automatically | Lists | Actualiza las listas de filtros, las fuentes de búsqueda y los trackers una vez al día. Predeterminado: Activado. |
| Filter lists | Lists | Muestra cuándo se actualizó por última vez la lista de filtros de anuncios y rastreadores, con un botón Check now. Toca Check now si pasan anuncios o una página se ve rota. |
| Search sources and trackers | Lists | Muestra cuándo se actualizó por última vez la lista de fuentes de búsqueda y trackers, con un botón Check now. Toca Check now si a las búsquedas les faltan fuentes o un torrent no encuentra pares. |
| Show new features after updates | App | Muestra una tarjeta breve sobre una función nueva después de una actualización. Predeterminado: Activado. |

## Video sites

| Opción | Sección | Notas |
|---|---|---|
| Update automatically | Video support | Actualiza el lector de sitios de video en segundo plano una vez al día por Wi-Fi. Predeterminado: Activado. Algunos sitios dejan de funcionar cuando el lector es antiguo. |
| Update on mobile data | Video support | Permite que la actualización diaria del lector use datos móviles además de Wi-Fi. Predeterminado: Desactivado. Déjalo desactivado para mantener las actualizaciones por Wi-Fi. |
| Video reader | Video support | Muestra la versión del lector y la última comprobación, con Check now para actualizarlo. La línea de debajo dice por qué la última comprobación no actualizó. |
| When you share a link | General | Elige qué hace compartir un enlace de video: mostrar la tarjeta o descargar enseguida. Predeterminado: Show the card. Con Ask each time para la calidad de video, los enlaces de video siguen abriendo la tarjeta. |
| Save as | General | Elige si los enlaces de video se guardan como Video o Audio. Predeterminado: Video. Los enlaces de sitios de música siempre empiezan en Audio. |
| Audio quality | General | Define la tasa de bits de audio más alta que toma Maglev; Best y Smallest están en los extremos. Predeterminado: Best. |
| Audio format | General | Define cómo se escriben los guardados de audio: Best quality, Original, Opus, M4A o MP3. Predeterminado: Best quality. |
| MP3 bitrate | General | Define la tasa de bits de los guardados en MP3, o Variable para adaptarse al sonido. Predeterminado: Variable. Solo se muestra cuando el formato de audio es MP3. |
| Lyrics | General | Guarda la letra de las canciones junto al archivo de audio y dentro de él cuando se encuentra. Predeterminado: Activado. Cuando el sitio no tiene letra, el nombre, artista, álbum y duración de la canción se envían a LRCLIB, nunca para videos privados. |
| Video quality | General | Define la altura de video más alta que toma Maglev, o Ask each time. Predeterminado: 1080p. Maglev toma esta altura o la más cercana por debajo; las versiones HDR nunca se eligen por ti. |
| Sound language | General | Elige la pista de sonido para videos con más de una: Original o el idioma de tu teléfono. Predeterminado: Original. Si no hay pista en tu idioma, recibes el original. |
| Save extras in the video | General | Pone el título, canal, fecha, carátula, capítulos y subtítulos elegidos dentro de los videos guardados. Predeterminado: Activado. Los subtítulos también se guardan como archivo propio. |
| Playlists get their own folder | General | Guarda una lista o álbum en una carpeta con su nombre. Predeterminado: Activado. |
| Number files in playlist order | General | Empieza cada archivo con su lugar en la lista, como 01 - Title. Predeterminado: Activado. |
| Sites that use your account | General | Abre los sitios en los que has iniciado sesión, para que Maglev pueda usar tu cuenta en videos que la necesitan. |
| Video sites | General | Los valores predeterminados para enlaces de sitios de video y música, desde compartir y calidad hasta listas y el lector. |

## Watches

| Opción | Sección | Notas |
|---|---|---|
| Download from risky sources | General | Permite que la notificación de una vigilancia ofrezca Download para una copia nueva que solo listan fuentes riesgosas. Desactivado abre Buscar en su lugar, donde la copia lleva su aviso, y el interruptor sigue desactivado salvo que Warn about risky sources esté activado. |
| Use mobile data | General | Permite que esta vigilancia compruebe con datos móviles; desactivado significa solo Wi-Fi. Predeterminado: Desactivado. |
| Check every | General | Con qué frecuencia se comprueba esta vigilancia en busca de copias nuevas del título. Predeterminado: 6 hours. |
| Watches | General | Tus vigilancias, cada una con sus filtros, última comprobación y última copia nueva, además de Pause y Delete. Busca un título y toca Watch para añadir una. |
