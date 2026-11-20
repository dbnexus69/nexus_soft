# Plan — Spec 049

## Estructura

- `docs/specs/README.md`: índice del historial.
- `docs/architecture/<área>.md`: un documento vivo por área (multitenencia y permisos, ventas, dinero e IVA, fechas, cotizaciones y voucher, personas y clientes, infraestructura y calidad). `overview.md` sigue siendo la visión general y enlaza a cada área.
- `docs/decisions/`: una decisión por archivo, con contexto, decisión, consecuencias y spec de origen.

## Forma de cada documento vivo

Reglas en presente («el asesor ve solo sus ventas»), agrupadas por tema, cada una con su spec entre paréntesis. Al final, «Preguntas abiertas»: contradicciones entre specs o entre spec y código, sin resolver.

## Método por área

1. Leer el `spec.md` de cada spec del área y, de su `tasks.md`, solo las decisiones del usuario y los cambios de decisión; no el detalle de ejecución.
2. Seguir el orden de las specs: una spec posterior que cambia una regla anterior manda, y el documento cita las dos.
3. Contrastar con el código solo las reglas que se puedan comprobar con una búsqueda; lo que no coincida va a preguntas abiertas.
4. El usuario revisa el documento antes de pasar a la siguiente área.
