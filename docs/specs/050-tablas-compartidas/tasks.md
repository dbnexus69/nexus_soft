# Tareas — Tablas compartidas

- [x] Componente `DataTable` sobre las piezas compartidas existentes.
- [x] Integrar Ventas, Cobros, Clientes, Usuarios, Deudores y Cotizaciones.
- [x] Integrar tablas de Configuración y pagos realizados a Comisionistas.
- [x] Pruebas de carga, vacío, recarga, ordenación, paginación y permisos de los envoltorios de Ventas, Clientes y Usuarios.
- [x] Build del frontend.
- [ ] Revisión visual y de interacción en navegador, pendiente de autorización.

## Verificación

2026-11-20: `pnpm test:data-table` y `pnpm build`, correctos. El build conserva el aviso de chunks mayores de 500 kB. No se ejecutaron servicios ni pruebas con BD. Hay otros cambios simultáneos de fechas en el árbol de trabajo que no forman parte de esta tarea.

- [x] `ListToolbar` con la propuesta «Búsqueda protagonista» elegida por el usuario, aplicada en los siete módulos.
- [x] `test:list-toolbar`: composición, escritura, límite de longitud, limpieza personalizada, foco y vista sin buscador.

- [x] Ajuste visual solicitado: probar «Superficie suave» en el componente compartido, con búsqueda de 40 px, texto e icono de 16 px, fondo tenue sin subrayado y botón de creación sin cambios. Pendiente revisión visual del usuario.

- [x] Prueba posterior solicitada: «Búsqueda al frente», con título y búsqueda agrupados a la izquierda, acción a la derecha, filtros debajo y diseño apilado en móvil. Se mantienen las medidas compactas y los callbacks.

- [x] Ajuste final solicitado: búsqueda y filtros con fondo transparente y línea inferior fina persistente, con énfasis al recibir foco. Se corrige la precedencia de los estilos globales del modo oscuro dentro de `ListToolbar`.

Verificación final: `pnpm test:data-table`, `pnpm test:list-toolbar`, `pnpm build` y `git diff --check`, correctos. Sigue pendiente la revisión visual en navegador; el build conserva el aviso de chunks mayores de 500 kB.
