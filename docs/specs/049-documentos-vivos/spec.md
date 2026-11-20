# 049 — Separar los documentos vivos del historial

Estado: completada (2026-11-20) · 2026-11-20 · origen: conversación con el usuario sobre el costo de leer la documentación.

## Por qué

Hay 48 specs (unos 1,5 MB, 384 KB solo en `tasks.md`) y casi todo lo que el sistema hace hoy está repartido entre ellas: para saber cómo funciona algo hay que leer varias specs y sus registros, y reconstruir qué decisión sigue vigente. `docs/decisions/` tiene un solo documento y `docs/architecture/` solo una visión general.

## Objetivos

1. **Índice** `docs/specs/README.md`: una fila por spec con título, estado (copiado de su `spec.md`) y área.
2. **Documentos vivos por área** en `docs/architecture/<área>.md`: cómo funciona hoy cada parte, con la spec de origen citada en cada regla.
3. **Decisiones** en `docs/decisions/`, una por archivo, cuando una decisión duradera hoy solo vive en un registro de `tasks.md`.
4. **Por fases**, un área a la vez; el usuario revisa cada documento antes de pasar a la siguiente. Orden: multitenencia y permisos primero.

## Reglas (decisión del usuario: no romper ni cambiar ninguna decisión)

- Un documento vivo solo **traslada** lo que dicen las specs y el código; no decide nada nuevo. Cada regla lleva la spec de donde sale.
- Si dos specs se contradicen o una regla de la spec no coincide con el código, **no se elige**: se anota como pregunta para el usuario.
- Las specs **no se mueven ni se editan** en esta spec: los enlaces entre ellas y desde `CLAUDE.md` siguen funcionando. Resumir specs cerradas, si se hace, será otra decisión después.
- Las specs de Darío (rama `feat-dbmoon`) se leen, nunca se editan.

## No objetivos

- Cambiar código, reglas de `.claude/rules/` o `CLAUDE.md` (salvo, al final, un enlace al índice).
- Borrar o resumir historial.
