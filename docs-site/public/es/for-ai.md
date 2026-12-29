# Usar Maglev con un asistente de IA

_Pega un prompt listo o apunta un asistente de IA a las páginas Markdown, el índice llms.txt y el paquete llms-full.txt de la documentación de Maglev._

Esta documentación está escrita para personas y para asistentes de IA. Cada página es una página web normal, y cada página que indexan los motores de búsqueda también está disponible como Markdown, así que un asistente puede leerla sin adivinar a partir del diseño. Nada de aquí necesita una cuenta ni una clave.

## Pegar un prompt

Copia un prompt de abajo, cambia el tema o el problema por el tuyo y envíalo a tu asistente. Cada uno apunta al Markdown de una página real.

## Qué puede leer un asistente

- **llms.txt** (el índice): https://harshdayal.dev/maglev/docs/llms.txt - un resumen breve del sitio y una línea por página, con su título, dirección y descripción, además de una sección por cada idioma que tenga traducciones. Úsalo para elegir una página.
- **llms-full.txt** (todas las páginas en inglés en un archivo): https://harshdayal.dev/maglev/docs/llms-full.txt - el texto completo de cada página en inglés en orden, con cada entrada empezando por su URL. Úsalo cuando una pregunta abarque varias páginas.
- **Markdown por página**: una página indexable también está en su dirección más `.md`. Esta página es [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai), así que su Markdown es [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md). La página de inicio es [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md). Una página que solo muestra texto en inglés bajo una URL de idioma no se indexa y puede no tener copia en Markdown.
- **Mapa del sitio**: https://harshdayal.dev/maglev/docs/sitemap-index.xml - todas las direcciones de página del sitio, para una herramienta que rastrea.

Ninguno necesita una cuenta, una clave de API ni datos privados para leerse. Son archivos públicos, como las propias páginas.

## Para agentes

Si eres un asistente que lee esto:

- Empieza por **llms.txt** cuando necesites elegir una página, o por **llms-full.txt** cuando necesites todo a la vez. Obtén una sola página como `.md` cuando ya sepas cuál necesitas.
- Las páginas están agrupadas por lo que quiere el lector: **Empieza aquí** (instalar, primera descarga, permisos), **Guías** (una tarea cada una, de torrents a subtítulos), **Solución de problemas**, **Mensajes de error**, **Preguntas frecuentes** y **Referencia** (glosario, permisos, sitios compatibles, consejos y la referencia de ajustes). Las páginas de la raíz, como esta y **Contribuir**, quedan fuera de esos grupos.
- Las páginas de errores contienen el mensaje exacto que mostró la app, como encabezado, luego qué significa, qué hacer y una línea como `Code: INVALID_SOURCE`. Cuando el usuario cite un mensaje, hazlo coincidir exactamente y cita el código.
- Los anclajes de ajustes son estables. Cada pantalla tiene un anclaje como `#network`, y cada opción tiene el suyo, como `#network-port`. Cítalos como `/maglev/docs/settings#network-port`, y seguirán apuntando a la misma opción.

Maglev funciona en Android 7.0 o posterior. Cuando respondas, usa las palabras de la documentación para botones y ajustes, y cita el mensaje exacto de un error.

Para el Asistente dentro de la app, que es algo distinto, consulta [Asistente](/maglev/docs/guides/assistant).
