---
title: "Contribuir a la documentación"
description: "Cómo informar de un error en Maglev Docs, editar una página Markdown o MDX, ejecutar los generadores y la comprobación de estilo, y compilar la web localmente."
sidebar:
  order: 2
---

La documentación de Maglev vive en `docs-site/` dentro del [repositorio de Maglev](https://github.com/Kaos599/Maglev). Está escrita en Markdown y MDX, se compila con Astro y Starlight y se publica en [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs).

## Informar de un error

Abre un issue en [GitHub](https://github.com/Kaos599/Maglev/issues) con la dirección de la página, la frase que está mal y lo que esperabas que dijera. Una captura ayuda. Si ya conoces la corrección, puedes ir directamente a un pull request.

## Editar una página

Cada página tiene un enlace **Editar página** que la abre en GitHub. Edita el archivo allí y abre un pull request contra `dev`. Mantén un cambio en una página y un motivo, para que sea fácil de revisar.

## No edites páginas generadas

Algunas páginas se generan, y empiezan con un comentario que nombra el script que las escribe. Tu edición se sobrescribiría en el siguiente `npm run gen`. Edita la fuente en su lugar:

- `docs-site/data/settings-notes.yaml` para las descripciones, valores predeterminados y consejos de Ajustes
- `docs-site/data/error-notes.yaml` para los mensajes de error y qué hacer
- `docs-site/data/sites-extra.yaml` para las notas de sitios compatibles

Las demás páginas generadas siguen a la app: sus ajustes, códigos de error, hosts compatibles, consejos y notas de versión. Cuando la app cambie, ejecuta `npm run gen` y confirma el resultado.

## Voz y estilo

Escribe en un español claro y sereno dirigido a una persona, en presente. Nombra los botones y ajustes exactamente como aparecen, en **negrita**. Mantén las frases cortas y pon una idea en cada una. Di qué pasó y qué hacer después. Sin signos de exclamación, sin palabras de marketing, sin relleno y sin jerga como detalles internos del motor u hashes sin procesar en las páginas de usuario. Mantén las declaraciones legales neutrales: Maglev no aloja nada, y que una descarga sea legal depende del contenido y de tu país.

## Compilar y comprobar en local

Necesitas Node 22.23.4 o posterior. Desde la raíz del repositorio:

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci` instala las dependencias fijadas.
- `npm run gen` regenera las páginas generadas. Ejecútalo otra vez después de cambiar un archivo de notas.
- `npm run lint:voice` comprueba las páginas escritas a mano en busca de palabras prohibidas y reglas de estilo.
- `npm run build` comprueba que las páginas generadas están al día, ejecuta la comprobación de voz y luego compila el sitio y sus enlaces.

`npm run dev` sirve el sitio mientras escribes, y `npm run preview` sirve la copia compilada. Si solo cambias texto, `npm run lint:voice` es la comprobación rápida.

## Contribuir a la app

Para cambios de código en Maglev, lee [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md) y el manual público, empezando por [handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md). Cubre la arquitectura, las pruebas, las máquinas de estados y qué hace que un pull request sea fácil de fusionar.
