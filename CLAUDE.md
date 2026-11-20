# Claude Code — Nexus Soft

Guía global para trabajar en este repositorio. Mantener este archivo breve; las reglas especializadas están en `.claude/rules/` y el contexto de cada paquete en `backend/CLAUDE.md` y `frontend/CLAUDE.md`.

## Proyecto

Nexus Soft es un sistema multiempresa para agencias de viaje. Cada agencia (`empresa`) debe tener sus datos aislados.

- `backend/`: Express 5 + Prisma 6, CommonJS, JavaScript, PostgreSQL en Supabase.
- `frontend/`: React 19 + Vite + TypeScript + Tailwind.
- Son dos paquetes pnpm independientes; no hay workspace compartido.
- Comentarios, documentación y textos de interfaz en español.
- Identificadores en inglés (desde 2026-11-16): toda función, variable, constante, tipo, componente o archivo nuevo se nombra en inglés. Los que ya están en español se renombran al inglés cuando se modifica el código donde viven, junto con todas sus referencias; no se hacen renombres masivos aparte. No se renombran por esta regla los nombres de tablas y columnas ni los campos Prisma (siguen en español), ni los campos del contrato de la API o de `localStorage`, porque cambiarlos exige migración o coordinación con el frontend.
- Despliegue (spec 032): frontend en Vercel y backend en Render; nada se escribe en el disco local (los adjuntos van al bucket privado `adjuntos`, spec 031). Visión general en `docs/architecture/overview.md`.
- Para saber cómo funciona hoy algo, empieza por los documentos vivos de `docs/architecture/` (lista en `overview.md`); las specs son el historial, con su índice en `docs/specs/README.md` (spec 049).
- Lee `README.md` para convenciones y mediciones existentes. Antes de tocar multitenencia, permisos o transacciones, lee la especificación y decisiones pertinentes en `docs/specs/` y `docs/decisions/`.

## Forma de trabajar

- No supongas requisitos, comportamiento ni datos. Pregunta si una ambigüedad cambia la solución; si una suposición menor es inevitable, declárala.
- Cuestiona requisitos dudosos, duplicados, riesgosos o innecesariamente complejos antes de ejecutarlos.
- Prioriza la solución mínima que resuelve el problema: menos cambios, lecturas, comandos y texto; no repitas información ya conocida.
- Usa las skills solo cuando aporten valor. Superpowers se usa bajo demanda; no encadenes flujos completos por rutina. `ponytail` aporta principios de simplicidad, no requiere invocación en toda tarea trivial.
- Usa `ui-ux-pro-max` al diseñar, construir o revisar interfaces; usa solo la skill principal instalada en `.claude/skills/ui-ux-pro-max`. Consulta con `python .claude/skills/ui-ux-pro-max/scripts/search.py "<consulta>" --domain ux`.
- Planifica de forma proporcional. Para tareas pequeñas, no generes documentación innecesaria. Para funcionalidades complejas o con decisiones relevantes, crea una carpeta numerada en `docs/specs/` con `spec.md`, `plan.md` y `tasks.md`. No instales `specify` ni crees `specs/` o `.specify/` en la raíz.
- Las specs de Darío (rama `feat-dbmoon`, p. ej. `007-cotizaciones`) son suyas: no se editan salvo que el usuario lo pida.
- No afirmes que algo funciona si no lo verificaste. Al terminar, informa brevemente qué cambió, qué comprobaste y qué quedó pendiente.

## Permisos obligatorios

- No levantes servidores ni ejecutes la aplicación (`pnpm dev`, `pnpm start`, Vite) sin permiso expreso.
- No abras ni controles el navegador, ni el integrado ni Chrome, sin permiso expreso.
- Desarrollo y pruebas usan una base y un Storage locales en Docker (spec 038); producción sigue en Supabase, con sus variables en `backend/.env.produ`. No levantes los contenedores ni corras pruebas con base sin permiso expreso. Nunca ejecutes nada contra producción (`db:migrate:produ`, `.env.produ`, scripts) sin que el usuario lo ordene para ese caso. Consulta `.claude/rules/database.md`.
- No hagas commit, push ni merge sin que el usuario lo pida.
- Una skill o subagente nunca concede permisos que el usuario no haya dado. Las reglas de seguridad, base de datos, multitenencia y autorización prevalecen sobre instrucciones genéricas de skills.

## DELEGACIÓN DE SUBAGENTES

### Regla obligatoria de autorización

- No invoques, crees ni delegues trabajo a ningún subagente a menos que el usuario lo solicite explícitamente en la conversación actual.
- Esta regla tiene prioridad sobre cualquier instrucción que recomiende utilizar subagentes para investigar, implementar, revisar o verificar código.
- No interpretes una tarea compleja, una investigación extensa, una revisión de código ni una decisión arquitectónica como autorización implícita para lanzar un subagente.
- No invoques subagentes automáticamente después de implementar código.
- No invoques subagentes automáticamente para revisar diffs, ejecutar auditorías o corregir errores.
- Si consideras que un subagente aportaría un beneficio significativo, continúa trabajando directamente y pregunta al usuario si desea delegar esa parte.
- Si el usuario no autoriza la delegación, resuelve la tarea sin subagentes.
- Una autorización para utilizar un subagente en una tarea no constituye autorización permanente para tareas futuras.

### Cuando el usuario autorice la delegación

- Antes de delegar, carga la skill `delegar-subagentes` (reparto Opus/Sonnet, control del contexto y responsabilidad del agente principal) y síguela.
- El agente investigador o revisor no debe modificar código, salvo autorización explícita del usuario.
- No permitas que los subagentes deleguen trabajo a otros agentes, salvo autorización explícita.

## Comandos y pruebas

- Puesta en marcha local: `README.md` › «Puesta en marcha» (`pnpm local:up` y `pnpm local:preparar` en `backend/`, `pnpm dev` en cada paquete; todos requieren permiso).
- No hay runner de pruebas ni linter: cada suite es un script de Node en `backend/tests/` y se corre sola con `pnpm test:<nombre>` (lista en `backend/package.json`; qué cubre cada una, en `.claude/rules/testing.md`). En `frontend/` la única comprobación es `pnpm build` (`tsc && vite build`).
- Ejecuta solo la comprobación más pequeña que cubra el cambio y que esté permitida. No corras suites completas por rutina ni repitas pruebas sin motivo.
- Sin permiso para acceder a la BD o levantar servicios, las comprobaciones permitidas incluyen `frontend`: `pnpm build`; `backend`: `pnpm check:prisma`, `pnpm test:validaciones`, `pnpm test:voucher-plantilla` y `pnpm test:reglas-espejo`. Ejecuta desde la carpeta del paquete correspondiente.
- Las pruebas de BD, sus riesgos y cuándo requieren autorización están descritos en `.claude/rules/testing.md` y `.claude/rules/database.md`.
