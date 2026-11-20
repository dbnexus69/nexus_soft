# Interfaz

Documento vivo: describe las reglas transversales de la interfaz que siguen vigentes. Las reglas de cada pantalla están en el documento de su área. Cada regla cita la spec de donde sale. Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [006](../specs/006-calendario-y-modales/spec.md), [008](../specs/008-accesibilidad-ui/spec.md), [010](../specs/010-calidad-y-rendimiento/spec.md) y [035](../specs/035-sesion-en-el-navegador/spec.md). Para diseñar o revisar pantallas se usa la skill `ui-ux-pro-max` (ver `CLAUDE.md`).

## Estilo

- La interfaz tiene siempre los mismos colores en todas las agencias; solo cambian el nombre y el logo. Los colores de la agencia van al voucher (001).
- Las modales usan tarjetas planas con una franja de color, sin degradados ni iconos gigantes de fondo (006).
- El pie de una modal agrupa los botones por lo que hacen y, si no caben, pasan a una segunda línea en lugar de salirse (006).
- El modo oscuro se resuelve de forma global en `index.css`. En superficies claras, el texto gris secundario es como mínimo `-500`, y el tamaño mínimo de texto es 12 px (`text-xs`) (010 T9).
- Las tablas tienen ancho mínimo y desplazamiento horizontal en móvil (010 T11).

## Accesibilidad e interacción

- Cada campo anuncia qué es y su error, cada botón tiene nombre (también los de solo icono), el foco del teclado se ve y quien pide «reducir movimiento» no recibe animaciones (008).
- No se usan `alert()` ni `window.prompt()`: los errores y las preguntas van en la propia app (avisos o modales). Los avisos de error duran 10 s (010 T4).

## Componentes compartidos

- Los calendarios de fecha (`DatePicker`, `DateTimePicker`) se dibujan en un portal, para que el scroll de una modal no los recorte, y abren hacia el lado con más espacio. Una dirección forzada (`popoverDirection`) se respeta (006, 042 T9).
- `DateTimePicker` tiene campos separados de día y hora (048; ver [fechas](fechas.md)).

## Carga

- Cada pantalla se carga al entrar en ella (`React.lazy` con `Suspense`), y las imágenes del asistente y del login van en WebP (010 T3).
- Las imágenes que se pintan cumplen la CSP: del propio sitio, `data:`, DiceBear o Supabase (035).
