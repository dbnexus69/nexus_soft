# Tareas — Spec 066

- [x] **T0 Revisión de la spec** con el usuario (2026-11-27): noches en Alojamiento, `required` en `FormField`, se conservan el asiento en la plantilla y el plan de equipaje con terrestre.
- [x] **T1 `FormField` con `required`.** Asterisco `aria-hidden` (`text-red-600`, `red-400` en oscuro) y `aria-required` en el control conectado; `Combobox` acepta `aria-required`. Con un envoltorio, «(obligatorio)» solo para el lector. Cómo se ven los 15 usos existentes queda para la revisión en pantalla (T10).
- [x] **T2 Selector segmentado común:** `components/ui/SegmentedControl.tsx`, con el aspecto de `PlanTypePicker`, que pasa a usarlo sin cambiar su bloqueo; también `PackageOriginPicker` y Aéreo/Terrestre. Fuera `dark:text-accent`. `PACKAGE_ORIGINS` queda tipado como `PackageOrigin`.
- [x] **T3 `OwnPackageForm.tsx`.** Panel único con Paquete, Transporte, Alojamiento, Servicios, Asistencia médica y Tarifas; `SectionHeading`; textos en minúscula; mismas claves de `formData`. De paso: el primer «Añadir tramo» de un paquete nuevo no añadía nada (el tramo vacío que se pintaba no estaba en el estado); ahora añade el segundo.
- [x] **T4 Números.** `toWholeNumber`: vacío a `null`, solo dígitos; tarifas con `CurrencyInput`; ningún `type="number"` ni `parseInt` en el formulario.
- [x] **T5 Tramos.** Botón «Quitar tramo N» siempre visible y con nombre; el primero de ida no se quita; el foco pasa a «Agregar tramo» al quitar.
- [x] **T6 Errores y obligatorios.** `required` en Nombre y Destino (también en `SupplierPackageForm`); errores de `rates.adult`, `rates.child`, `flight.airline` y `accommodation.supplier` en su campo.
- [x] **T7 `ConfigForms`** reducido a elegir el formulario; fuera `react-icons` y los iconos de Lucide de las cajas.
- [x] **T8 Prueba jsdom** `test:own-package-form` (comprobada rompiendo el foco y la conversión: falla en los dos casos) y `test:config-sections` en verde; `tsc` y `pnpm build` correctos. Recuento en los archivos tocados: solo queda `hover:bg-red-50` en el botón de quitar tramo, un estado al pasar el puntero, no un fondo de panel.
- [x] **T9 Documentación:** `frontend/CLAUDE.md`, `docs/architecture/interfaz.md` y `ventas.md`, `.claude/rules/testing.md`, índice de specs y nota en la fase 5 de la 064.
- [x] **T9b Equipaje del detalle** (pedido por el usuario tras la spec): el formulario manda solo `baggagePlan` y el detalle lee cabina y bodega del catálogo con `describeBaggage`; cubierto en `test:own-package-form`.
- [x] **T10 Revisión del usuario en pantalla** (confirmada el 2026-11-27) (claro, oscuro, escritorio y móvil), junto al formulario «Por proveedor» y en los formularios que ahora muestran la marca de obligatorio (`ClientModal`, `UserModal`, `TicketForm`, `CheckinModals`).
