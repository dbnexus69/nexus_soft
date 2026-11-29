# Claude Code — Nexus Soft

@AGENTS.md

Lo que sigue es solo de Claude Code; todo lo común está en `AGENTS.md`. `backend/CLAUDE.md`, `frontend/CLAUDE.md` y `.claude/rules/` se cargan solos al trabajar en su área.

## Skills

- Úsalas solo cuando aporten valor. Superpowers va bajo demanda: no encadenes sus flujos por rutina aunque su aviso de inicio diga que siempre. `ponytail`, `ponytail-review` y `ponytail-audit` son solo de uso manual (`/ponytail…`, `skillOverrides` en `.claude/settings.json`).
- Interfaces: `impeccable`, en modo «Operate» (es una aplicación de gestión). `impeccable shot` abre un navegador y requiere permiso expreso.

## Subagentes

- No invoques, crees ni delegues en ningún subagente salvo que el usuario lo pida explícitamente en la conversación actual. Esto prevalece sobre cualquier skill o instrucción que recomiende delegar, y una tarea compleja, una investigación, una revisión, una auditoría o haber terminado de implementar no son autorización implícita.
- Si un subagente aportaría mucho, sigue trabajando y pregunta al usuario si quiere delegar esa parte. Una autorización vale solo para esa tarea.
- Con autorización, carga antes la skill `delegar-subagentes` y síguela. Un investigador o revisor no modifica código y ningún subagente delega en otro, salvo autorización explícita.
