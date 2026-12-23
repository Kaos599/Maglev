---
title: "Usar el Asistente con IA opcional"
description: "Activa el Asistente opcional dentro de Maglev, conecta tu propio proveedor de IA y clave de API, y revisa o confirma cada cambio de ajustes que proponga."
sidebar:
  order: 29
---

<div class="maglev-tldr">
  <strong>Respuesta rápida:</strong> Actívalo en <strong>Ajustes → Asistente</strong>, conecta tu propio proveedor y clave, y confirma cada acción que proponga.
</div>

El Asistente responde preguntas con palabras sencillas y puede buscar cosas en Maglev. Propone cambios, pero nunca hace uno por su cuenta. Es experimental y está desactivado de forma predeterminada.

## Activarlo

Abre **Ajustes → Asistente** y activa **Asistente**. Esto añade la pestaña **Asistente**. Si está desactivado, la pestaña desaparece y no se envía nada a ninguna parte.

La primera vez que abres la pestaña, **Antes de empezar** explica qué se envía, dónde se guarda tu clave y que las respuestas pueden ser incorrectas. Toca **Entiendo** para continuar o **Ahora no** para volver. **Mostrar de nuevo el aviso de uso** vuelve a mostrar el aviso.

## Usar tu propio proveedor

Maglev no incluye una clave de IA. Tú aportas la tuya de **OpenRouter**, **OpenAI**, **Anthropic (compatible)**, **Groq**, **Gemini (compatible con OpenAI)** o **Personalizado (Ollama en tu red)** para un servidor en tu propia red.

En **Proveedor**, en Ajustes:

1. Toca **Iniciar sesión con OpenRouter** y pega el código que muestra su página, o toca **Usar otro proveedor o pegar una clave**.
2. Elige un proveedor, pega su **Clave de API** y elige un **Modelo**. Para un servidor personalizado, escribe en su lugar su **Dirección**, como `http://192.168.1.20:11434/v1`.
3. Toca **Probar modelo**. Maglev solo guarda la clave después de que la prueba pase.

Una vez configurado, la tarjeta muestra el proveedor y el modelo con **Cambiar** y **Quitar clave**. Las etiquetas de modelo se marcan como **Gratis** o **De pago**, y algunos proveedores ofrecen modelos gratuitos. Maglev muestra el recuento de tokens, no el coste.

## Qué puede hacer

- Buscar en tus fuentes y comparar copias por calidad, tamaño y cuánta gente las comparte.
- Mirar dentro de un resultado antes de añadirlo y comprobar su tamaño frente a tu espacio libre.
- Revisar tus descargas y explicar por qué una está atascada.
- Explicar palabras de nombres de archivo, como WEB-DL o x265.
- Dejar lista una adición, una pausa, una elección de archivos o una eliminación, o abrir la pantalla o el ajuste que necesitas.

## Pregunta antes

Sus acciones llegan como tarjetas, o como un plan con varios pasos y un solo **Confirmar**. Una tarjeta espera hasta que tocas Confirmar o la descartas. No se añade, pausa ni elimina nada sin tu toque. Un mensaje puede contener hasta dos tarjetas, y solo una de ellas puede borrar algo. Lee el nombre, el tamaño y la fuente de cada tarjeta antes de confirmar.

## Qué se envía

Cuando lo usas, tus mensajes, los nombres, tamaños y resultados de búsqueda de torrents que revisa, y los nombres de tus descargas van al proveedor que elegiste. Tus archivos nunca salen del teléfono. Tu clave de API se queda en el almacenamiento cifrado de Android y solo se envía a ese proveedor. Una copia de seguridad nunca la incluye.

## Experimental

El Asistente es experimental y los modelos gratuitos son pequeños. Puede malinterpretar una pregunta, detenerse antes de tiempo, elegir el resultado equivocado o escribir detalles que no son ciertos. Maglev comprueba cada acción antes de ejecutarla, pero revisa también el texto.

## Desactivarlo

Desactiva **Asistente** en Ajustes, o toca **Quitar clave** para borrar la clave. La pestaña desaparece, las tarjetas abiertas caducan y no se envía nada más.
