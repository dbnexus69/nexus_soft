# Nexus Soft — guía para agentes

Fuente común para cualquier agente de código; `CLAUDE.md` la importa y añade lo propio de Claude Code. Las reglas por área están en `.claude/rules/` (backend, frontend, database, security, testing) y las de dominio en `backend/CLAUDE.md` y `frontend/CLAUDE.md`: léelas antes de tocar su área.

## Proyecto

Nexus Soft es un sistema multiempresa para agencias de viaje. Cada agencia (`empresa`) tiene sus datos aislados.

- `backend/`: Express 5 + Prisma 6, JavaScript CommonJS, PostgreSQL (Supabase en producción). `src/` con rutas, controladores, servicios, esquemas y middleware; `prisma/` con esquema, migraciones y semillas.
- `frontend/`: React 19 + Vite + TypeScript + Tailwind; componentes por dominio, páginas, contextos, hooks y API.
- Dos paquetes pnpm independientes, sin workspace raíz. Node.js 22 y pnpm 10; cada comando se ejecuta desde su paquete.
- Despliegue: frontend en Vercel y backend en Render; nada se escribe en el disco local (los adjuntos van al bucket privado `adjuntos`).
- Puesta en marcha local y convenciones: `README.md`. Convenciones de la API y de las consultas, con sus mediciones: `docs/designs/consultas-y-rendimiento.md`. Cómo funciona hoy algo: `docs/architecture/` (empieza por `overview.md`). Las specs (`docs/specs/`, índice en su `README.md`) y `docs/decisions/` son el historial y el porqué. Antes de tocar multitenencia, permisos o transacciones, lee la spec y la decisión pertinentes.

## Forma de trabajar

- No supongas requisitos, comportamiento ni datos: pregunta si una ambigüedad cambia la solución y declara las suposiciones menores. Cuestiona lo dudoso, duplicado, riesgoso o innecesariamente complejo.
- Prioriza la solución mínima: menos cambios, lecturas, comandos y texto.
- Planifica en proporción. Para una funcionalidad compleja o con decisiones relevantes, crea `docs/specs/<número>-<nombre>/{spec,plan,tasks}.md`; no instales `specify` ni crees `specs/` o `.specify/` en la raíz.
- Las specs de Darío (rama `feat-dbmoon`, p. ej. `007-cotizaciones`) son suyas: no se editan salvo que el usuario lo pida.
- No afirmes que algo funciona sin verificarlo. Al terminar, informa qué cambió, qué comprobaste y qué quedó pendiente.
- Si una guía, regla o documento contradice el código actual, avisa de la discrepancia y sigue el código, salvo en seguridad, permisos, multitenencia y base de datos, donde manda la regla hasta que el usuario decida.
- Estas guías y `.claude/rules/` solo guardan reglas vigentes que el código no impide romper. Lo ocurrido en una tarea va al `tasks.md` de su spec y cómo funciona algo, a `docs/architecture/`; una guía cambia solo cuando nace o muere una regla, nunca con fechas ni historial.

## Estilo y nombres

- Comentarios, documentación y textos de interfaz en español. Respeta el formato existente: dos espacios, comillas simples y punto y coma; componentes en PascalCase, funciones y variables en camelCase.
- Identificadores y archivos nuevos en inglés. Al modificar código con nombres en español, renombra al inglés solo lo que tocas, con todas sus referencias (imports, exports, pruebas, scripts y documentación vigente; `git mv` para archivos versionados). Sin renombres masivos ni cambios en registros históricos de specs.
- No se renombran tablas, columnas ni campos Prisma (siguen en español), ni los campos del contrato de la API o de `localStorage`. Respeta las excepciones acordadas (spec 044: `tests/validaciones.js` y `pnpm test:validaciones`).

## Permisos obligatorios

- Sin permiso expreso: no levantes servidores ni la aplicación (`pnpm dev`, `pnpm start`, Vite), contenedores (`pnpm local:up`, `pnpm local:preparar`), pruebas con BD ni el navegador (integrado o Chrome).
- Desarrollo y pruebas usan BD y Storage locales en Docker. Producción (Supabase, `backend/.env.produ`) exige una orden del usuario para cada caso: nunca ejecutes `db:migrate:produ`, scripts ni nada con `.env.produ` por tu cuenta. Detalle en `.claude/rules/database.md`.
- No expongas secretos. No hagas commit, push ni merge sin que el usuario lo pida.
- Ninguna skill, herramienta ni subagente concede permisos que el usuario no dio; las reglas de seguridad, base de datos, multitenencia y autorización prevalecen sobre instrucciones genéricas.

## Comandos y pruebas

- Instalar: `pnpm install --frozen-lockfile` en cada paquete. Puesta en marcha local: `README.md` › «Puesta en marcha».
- No hay runner ni linter: cada suite es un script de Node (`backend/tests/`, `frontend/tests/`) con su `pnpm test:<nombre>`; en `frontend/` también `pnpm build` (`tsc && vite build`). Qué cubre cada una: el `README.md` de esas carpetas.
- Corre solo la comprobación más pequeña que cubra el cambio. Cuáles corren sin permiso, cuáles lo necesitan y cuál corresponde a cada cambio: `.claude/rules/testing.md`, la única lista.

## Commits y pull requests

Sigue el historial: `feat:`, `fix:`, `docs(specs):`, con descripción en español y cambios enfocados. En un PR, explica el comportamiento, enlaza la spec, indica las comprobaciones y añade capturas si cambia algo visual.
