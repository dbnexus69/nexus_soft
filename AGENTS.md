# Repository Guidelines

## Estructura del proyecto
Nexus Soft es un sistema multiempresa para agencias de viaje. `backend/` y `frontend/` son paquetes pnpm independientes, sin workspace raíz.

- `backend/src/`: Express 5, JavaScript CommonJS; rutas, controladores, servicios, esquemas y middleware. `backend/prisma/`: esquema PostgreSQL, migraciones y semillas. `backend/tests/`: pruebas.
- `frontend/src/`: React 19, TypeScript, Vite y Tailwind; componentes por dominio, páginas, contextos, hooks y API. Recursos en `frontend/public/` y `frontend/src/assets/`.
- `docs/specs/`, `docs/decisions/`, `docs/architecture/`: requisitos y arquitectura; `docker/`: infraestructura local.

## Comandos y pruebas
Usa Node.js 22 y pnpm 10 desde cada paquete:

- Ambos: `pnpm install --frozen-lockfile`; `pnpm dev` inicia el servidor y requiere permiso expreso.
- Frontend: `pnpm build` comprueba TypeScript y genera el build.
- Backend: `pnpm local:up` inicia Docker; `pnpm local:preparar` aplica migraciones y prepara Storage y semillas. Ambos requieren permiso.
- Sin servicios ni BD: backend `pnpm check:prisma`, `pnpm test:validaciones`, `pnpm test:voucher-plantilla` y `pnpm test:reglas-espejo`.

Las suites son scripts Node (`validaciones.js`, `*-api.js`), sin runner compartido ni umbral de cobertura. No hay linter configurado. Ejecuta solo la comprobación mínima pertinente; no repitas pruebas sin motivo. Las suites con BD requieren permiso y Docker local. Cambios exclusivamente documentales no requieren pruebas.

## Estilo y nombres
Respeta el formato existente: normalmente dos espacios, comillas simples y punto y coma. Componentes en PascalCase; funciones y variables en camelCase. Identificadores y archivos de código nuevos en inglés. Al modificar un archivo de código con nombre en español, renómbralo al inglés y actualiza sus imports, exports, pruebas, scripts y documentación vigente que lo referencien; usa `git mv` para archivos versionados. Dentro del archivo, renombra solo los identificadores españoles cuyo código se modifica, con todas sus referencias; no hagas renombres masivos ni reescribas registros históricos de specs. Respeta las excepciones explícitas acordadas con el usuario (en la spec 044 se conservan `tests/validaciones.js` y `pnpm test:validaciones`). Conserva contratos de BD, Prisma, API y localStorage. Comentarios, documentación e interfaz en español.

## Reglas de trabajo
Lee `README.md`, `CLAUDE.md`, las guías de cada paquete y las reglas aplicables en `.claude/rules/`. Preserva el aislamiento por agencia; consulta specs y decisiones antes de modificar multitenencia, permisos o transacciones. Los adjuntos van al bucket privado `adjuntos`, nunca al disco local del despliegue.

Aclara ambigüedades relevantes y declara supuestos menores. Cuestiona complejidad innecesaria y prioriza cambios mínimos. Para funcionalidades complejas, usa `docs/specs/<número>-<nombre>/{spec,plan,tasks}.md`; no instales `specify` ni crees `specs/` o `.specify/` en la raíz. No edites specs de Darío (`feat-dbmoon`) sin solicitud expresa. Usa skills cuando aporten valor; Superpowers bajo demanda y `ui-ux-pro-max` de `.claude/skills/` para interfaces. Informa cambios, verificación y pendientes; no afirmes resultados sin comprobarlos.

## Permisos y delegación
No inicies aplicaciones, contenedores, navegadores ni operaciones de BD sin permiso expreso. Desarrollo y pruebas usan BD y Storage locales; producción en Supabase (`backend/.env.produ`) exige una orden específica para cada caso. No expongas secretos ni hagas commit, push o merge sin solicitud.

No uses subagentes salvo solicitud explícita en la conversación actual; la autorización no se extiende a futuras tareas ni permite delegación adicional. Con autorización, limita objetivo y contexto, evita investigaciones duplicadas y verifica resultados; investigadores/revisores no modifican código sin permiso. Ninguna skill ni subagente concede permisos adicionales: prevalecen seguridad, aislamiento y autorización.

## Commits y pull requests
Sigue el historial: `feat:`, `fix:`, `docs(specs):`, generalmente con descripción en español. Mantén cambios enfocados. En PRs, explica el comportamiento, enlaza issues/specs, indica comprobaciones y añade capturas para cambios visuales.
