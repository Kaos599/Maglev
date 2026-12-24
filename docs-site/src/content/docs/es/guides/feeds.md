---
title: "Feeds y descarga automática"
description: "Suscríbete a feeds RSS en Maglev para Android, filtra elementos con reglas de título y pon en cola automáticamente los episodios o lanzamientos que coincidan."
sidebar:
  order: 14
---

**Feeds** sigue direcciones RSS o Atom, como el feed de lanzamientos de una serie, y añade lo que coincide con tus reglas. Sigue funcionando después de cerrar la app.

## Configurar un feed

1. Activa la pestaña **Feeds** en **Ajustes → Apariencia → Pestañas** si está oculta.
2. Abre **Ajustes → Descarga automática** y añade una dirección de feed.
3. Añade una regla: una regla coincide con palabras como el nombre de una serie o una resolución.
4. Elige el intervalo de **Comprobar cada** y si Maglev descarga los elementos nuevos automáticamente.
5. Toca **Comprobar ahora** para ejecutar una comprobación al momento.

La pestaña **Feeds** enumera cada feed con su estado, y **Abrir Feeds** te lleva allí desde Ajustes.

## Las reglas deciden qué se añade

Una regla tiene palabras de coincidencia. Un elemento que coincide con todas las reglas se añade como cualquier otro torrent; un elemento que no coincide con ninguna se enumera pero no se añade. Usa una regla para el nombre de la serie y otra para una calidad si quieres solo 1080p.

**Omitir episodios que ya tengo** impide que el mismo número de episodio se añada dos veces. Una serie nombrada solo por un año, como `1923`, conserva su nombre.

## Qué se incluye en una copia de seguridad

Las direcciones de feeds, sus reglas y la lista de elementos ya vistos se guardan en **Feeds, reglas y títulos vigilados** cuando exportas una copia de seguridad. Consulta [Copia de seguridad y restauración](/maglev/docs/guides/backup-and-restore).

## Si un feed deja de funcionar

- Abre la pestaña Feeds y lee su línea de estado.
- Comprueba que la dirección se abre en un navegador.
- Toca **Comprobar ahora** una vez.
- Algunos feeds necesitan otra dirección (el enlace RSS, no la web).
