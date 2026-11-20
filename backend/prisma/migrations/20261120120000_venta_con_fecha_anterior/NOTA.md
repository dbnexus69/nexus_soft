# Antes de aplicar en producción

La migración ya aplicada en local se conserva sin modificar su SQL ni su checksum.

- El `UPDATE ventas SET registrada_at = creado_at` recorre todas las ventas, incluso las anuladas o borradas lógicamente, de todas las agencias. El disparador incrementa `version` en todas ellas: las correcciones abiertas responderán 409 y deberán recargarse.
- El trabajo crece con el número de ventas y depende de los disparadores, índices, E/S, WAL y carga concurrente. Los cambios de estructura también pueden esperar por bloqueos y bloquear operaciones sobre `ventas`.
- **Duración estimada: pendiente de medir.** No hay una medición representativa ni un volumen de producción verificado en esta revisión; el tiempo de una base local pequeña no permite prometer segundos o minutos en Supabase.
- Antes de programar la aplicación, medir una ejecución de la misma migración en una copia local representativa del volumen e índices de producción, contando también la espera por bloqueos. Registrar volumen, tamaño de tabla, duración y condiciones de la prueba; reservar una ventana acorde y avisar que habrá que recargar las correcciones abiertas.

Esta nota no autoriza consultar producción, extraer datos, levantar contenedores ni ejecutar migraciones o pruebas con BD. Cada operación necesita el permiso correspondiente del repositorio. La migración en producción sigue pendiente de orden expresa.
