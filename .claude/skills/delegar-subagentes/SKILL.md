---
name: delegar-subagentes
description: Cómo delegar trabajo a subagentes en Nexus Soft una vez que el usuario lo autorizó explícitamente (reparto Opus/Sonnet, control del contexto y responsabilidad del agente principal). Úsala antes de invocar cualquier subagente. No autoriza delegar por sí misma.
---

# Delegar a subagentes

Esta skill solo aplica cuando el usuario ya pidió o autorizó la delegación en la conversación actual. La regla obligatoria de autorización vive en el `CLAUDE.md` raíz y prevalece sobre esto.

## Distribución de responsabilidades

- Opus puede investigar, analizar alternativas, identificar riesgos y elaborar planes de implementación.
- Sonnet debe implementar el código siguiendo los requisitos y las decisiones aprobadas.
- Opus puede revisar cambios existentes cuando el usuario solicite una revisión independiente.
- El agente investigador o revisor no debe modificar código, salvo autorización explícita del usuario.
- No ejecutes simultáneamente investigaciones redundantes sobre el mismo problema.
- No permitas que los subagentes deleguen trabajo a otros agentes, salvo autorización explícita.

## Control del contexto y consumo

- Antes de delegar, define un objetivo concreto, un alcance limitado y un resultado esperado.
- Proporciona únicamente el contexto necesario para realizar la tarea.
- No compartas el historial completo de la conversación si basta con un resumen de requisitos y decisiones.
- Solicita resultados concisos, verificables y accionables.
- No solicites informes extensos cuando una lista de hallazgos o un plan breve sea suficiente.
- No repitas investigaciones ya realizadas.
- No confundas reducir tokens con omitir verificaciones necesarias.

## Responsabilidad del agente principal

El agente principal conserva la responsabilidad de integrar los resultados, verificar su coherencia con el proyecto y comunicar las limitaciones.

La delegación no sustituye la validación del código ni autoriza a dar por ciertos los resultados de un subagente sin comprobarlos.
