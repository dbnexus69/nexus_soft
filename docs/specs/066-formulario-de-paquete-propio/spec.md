# Spec 066 — Formulario del paquete «Propio»

**Estado: completada (2026-11-27): `test:own-package-form`, `test:config-sections`, `tsc` y build correctos; confirmada en pantalla por el usuario.** · **Toca la base compartida:** no (ni migración ni cambio del contrato de `/config/packages`) · **Relacionadas:** 064 (interfaz sin adornos, fase 5), 065 (formulario «Por proveedor», `SupplierPackageForm`), 060 (origen del paquete), 041 (IVA opcional)

## Qué y por qué

El formulario «Nuevo paquete» del catálogo tiene dos versiones según el origen (spec 060). La versión «Por proveedor» se rediseñó en la spec 065 (2026-11-27) como un componente propio, `frontend/src/components/config/SupplierPackageForm.tsx`: un solo panel con secciones separadas por línea, títulos con `SectionHeading` y nada de tintes. La versión «Propio» sigue como estaba: la rama `origin !== 'supplier'` de `case 'packages'` en `frontend/src/components/config/ConfigForms.tsx` (líneas 402 a 776). El usuario pidió que se cuadre igual, en una spec aparte de la 064 porque, además del aspecto, arregla fallos de comportamiento y de accesibilidad.

Hoy ese formulario tiene:

- **Cajas dentro de cajas:** siete cajas con fondo (cinco `bg-gray-50`, una ámbar y una esmeralda), y dentro de la de transporte otras dos (`bg-white`, `bg-blue-50/30`) que a su vez contienen una caja por tramo (`bg-gray-50`): tres niveles, cuando la regla 3 de `docs/architecture/interfaz.md` admite dos.
- **Tintes y rótulos en mayúsculas:** títulos `text-xs font-bold uppercase tracking-widest` con icono de adorno en `text-accent`, `text-blue-600`, `text-emerald-600`, `text-amber-700`…; fondos `bg-blue-50/30`, `bg-amber-50/20` y `bg-emerald-50/20`; el selector Aéreo/Terrestre pinta el elegido en azul o en verde. Rótulos en Mayúscula Inicial («Nombre del Paquete», «Ruta Resumen», «Plan de Equipaje», «Régimen Alimenticio», opciones como «Solo Desayuno»). Un icono de `react-icons` (`LuIcons.LuFileText`), el único uso de ese paquete en `ConfigForms`.
- **Números que guardan `NaN`:** Noches, Monto de cobertura, Días de cobertura, Tarifa adulto y Tarifa menor son `type="number"` con `parseInt(e.target.value)`. Al vaciar el campo el estado queda en `NaN` (el navegador lo manda como `null` y el servidor lo toma como 0 o lo ignora, así que no corrompe la base, pero el estado del formulario miente). Además `parseInt` trunca decimales sin avisar («3,5» queda en 3), acepta negativos y las tarifas, que son pesos, no se formatean como en `SupplierPackageForm` (`CurrencyInput`).
- **Borrar un tramo solo con el ratón:** el botón de la papelera (líneas 513 a 524) está en `opacity-0 group-hover:opacity-100`; con el teclado recibe el foco pero no se ve, no tiene nombre accesible (solo un icono de 11 px) y se sale de la caja (`-top-2 -right-2`).
- **Sin marcas de obligatorio:** Nombre y Destino son obligatorios (`backend/src/schemas/config.schema.js`, esquema `packages`) y nada lo dice. `FormField` declara la prop `required`, pero la ignora: 15 usos en `ClientModal`, `UserModal`, `TicketForm` y `CheckinModals` la pasan sin efecto, y el resto del sistema marca a mano (`label="Cliente *"`, `<span className="text-red-500">*</span>`).
- **Errores del servidor que no llegan a su campo:** `Config.tsx` pinta cada `details[].field` en `errors[field]`, pero el formulario solo lee `errors.name`, `errors.destination` y `errors.nights`. Un 422 en `rates.adult`, `rates.child` (importe negativo o no numérico, spec 065), `flight.airline` o `accommodation.supplier` (nombre que no existe, `idPorNombre`) no se ve junto al campo.
- **Servicios sin rótulo:** los dos `textarea` de «Servicios Incluidos» y «No Incluye» no tienen etiqueta: el título de la caja no está conectado al campo.
- **Datos que se pierden en silencio:** las noches se guardan en la fila del hotel (`paquete_hotel.noches`, `config.service.js::reverseTransform`), que solo se crea si hay nombre de hotel; un paquete con noches y sin hotel las pierde. Los días de asistencia médica solo se guardan si hay monto de cobertura.

## Qué cambia

1. **Componente propio.** La versión «Propio» pasa a `frontend/src/components/config/OwnPackageForm.tsx`, con la misma firma que `SupplierPackageForm` (`formData`, `setFormData`, `errors`, y los catálogos que usa: aerolíneas, aeropuertos, equipaje, proveedores). `ConfigForms` conserva el selector de origen y elige uno u otro; `case 'packages'` queda en pocas líneas.
2. **Un solo panel con secciones separadas por línea,** como la referencia: `rounded-xl border border-gray-border bg-white divide-y divide-gray-border`, cada sección `p-4` con `SectionHeading as="h4"`. Sin iconos de adorno, sin tintes y sin `uppercase tracking-*`. Las secciones, en este orden:
   - **Paquete:** Nombre y Destino, los dos obligatorios.
   - **Transporte:** el selector Aéreo/Terrestre va en las acciones del título; debajo, aerolínea (o empresa de transporte), ruta resumen y plan de equipaje. Luego dos subtítulos de texto, no cajas: «Ida», con «Agregar tramo» a su derecha y un renglón por tramo, y «Regreso», con un renglón. Cada renglón es la rejilla de cuatro campos de hoy (origen, destino, número de vuelo o placa, asiento o puesto), sin caja propia; entre tramos, espacio y, si hace falta, una línea fina.
   - **Alojamiento:** hotel, proveedor, tipo de hotel, régimen y noches (decisión 2).
   - **Servicios:** «Incluye» y «No incluye» lado a lado desde `md`, cada uno con su etiqueta (`FormField` + `Textarea`, `rounded-lg`).
   - **Asistencia médica:** cobertura (USD) y días de cobertura, lado a lado, con la descripción de que es opcional y de que los días se guardan junto con el monto (decisión 6).
   - **Tarifas:** adulto y menor, por persona, con `CurrencyInput` como el precio de `SupplierPackageForm`.
3. **Selectores segmentados sin tinte.** Aéreo/Terrestre y el selector de origen (`PackageOriginPicker`) usan el aspecto de `PlanTypePicker` (`frontend/src/components/sales/forms/PlanForm.tsx`, ya revisado en la fase 2 de la 064): grupo con borde `gray-border`, la opción elegida en `bg-highlight-soft text-highlight-ink`, `role="radiogroup"` con nombre y `role="radio"` con `aria-checked`. Corrige de paso el `dark:text-accent` del selector de origen (texto de 14 px en acento, regla 2).
4. **Números sin `NaN`.** Un campo vacío guarda `null`, nunca `NaN`. Noches y días de cobertura son enteros no negativos; cobertura en USD, un entero no negativo; las tarifas, `CurrencyInput` (enteros en pesos, hasta 8 cifras como el resto). Los enteros dejan de ser `type="number"` (que acepta «e», «-» y decimales y cambia con la rueda del ratón): son texto con `inputMode="numeric"` que solo admite dígitos. La conversión es una sola función, no cinco `parseInt`.
5. **Quitar un tramo con el teclado.** El botón de quitar está siempre visible al final del renglón, dentro del panel, con nombre accesible («Quitar tramo 2») y el foco visible de los demás botones. El primer tramo de ida no se quita, como hoy. Al quitar uno, el foco pasa a «Agregar tramo», para que no se pierda.
6. **Marcas de obligatorio.** Nombre y Destino llevan la marca. `FormField` respeta su prop `required` (decisión 3): pinta un asterisco tras la etiqueta, oculto al lector (`aria-hidden`), y pasa `aria-required` al control como ya pasa `aria-invalid`. `SupplierPackageForm` marca también su Nombre y su Destino, que son los mismos campos obligatorios.
7. **Cada error en su campo.** El formulario lee `errors['rates.adult']`, `errors['rates.child']`, `errors['flight.airline']` y `errors['accommodation.supplier']`, además de `name`, `destination` y `nights`.
8. **Textos en minúscula normal:** «Nombre», «Ruta resumen», «Plan de equipaje», «Régimen alimenticio», «Agregar tramo», «Cobertura (USD)», «Días de cobertura», «Tarifa adulto», «Tarifa menor», y las opciones de los selectores («Solo desayuno», «Media pensión», «Hotel turístico»…). Solo cambian las etiquetas: los `value` guardados (`solo_desayuno`, `resort`, `Aereo`, `Terrestre`…) no cambian. Los ejemplos de los campos sin «Ej.», como en la referencia («Cancún, México»).

El contrato con el servidor no cambia: mismas claves en `formData` (`name`, `destination`, `nights`, `flight.{transportType, airline, route, flightMode, legs, returnLeg, baggagePlan}`, `accommodation.{hotel, supplier, hotelType, mealPlan}`, `includedServices`, `notIncluded`, `medicalAssistance.{amountUsd, coverageDays}`, `rates.{adult, child}`) y la misma forma de cada tramo (`{ origin, destination, flightNumber, seat }`), que lee la venta al elegir un paquete del catálogo (`PlanForm.tsx`, `apply` del paquete propio).

## Decisiones

1. **Componente aparte, no rama dentro de `ConfigForms`.** Es lo que hizo la 065 con la otra versión y deja los dos formularios uno al lado del otro. Los ayudantes que hoy se repiten en cada `onChange` (copiar `flight.legs`, poner `flightMode: 'round_trip'`) se juntan en el componente.
2. **Noches en Alojamiento** (elegido por el usuario, 2026-11-27). Se guardan con el hotel, así que el campo va junto al nombre del hotel, y la descripción de la sección dice que las noches se guardan con el hotel. Se descartó dejarlo en Paquete y que el servidor guarde las noches aunque no haya hotel: cambia `reverseTransform` y queda fuera de una spec solo de interfaz.
3. **`required` en `FormField`** (elegido por el usuario, 2026-11-27). La prop ya existe y sus 15 usos la pasan con esa intención: se hace funcionar en vez de marcar a mano. Efecto: `ClientModal`, `UserModal`, `TicketForm` y `CheckinModals` empiezan a mostrar la marca donde ya la pedían. Los `label="… *"` y los `<span>*</span>` existentes no se tocan aquí (fase 6 de la 064, barrido de rótulos).
4. **La marca es un asterisco**, no la palabra «obligatorio» ni una nota al pie: es lo que ya usa el resto del sistema. No se marca lo opcional.
5. **Vacío es `null`.** Para las tarifas el servidor ya convierte `null` en 0 (`Number(d.rates.adult) || 0`); no se cambia. La función de conversión vive en `OwnPackageForm` mientras solo la use él.
6. **Días de asistencia sin monto.** El servidor los descarta en silencio. Se avisa con la descripción de la sección, sin bloquear el guardado: validar en el cliente obliga a tocar el guardado común de `Config.tsx`, y el caso es poco probable.
7. **Sin resumen de precio.** A diferencia de «Por proveedor», aquí no hay nada que calcular: las tarifas son el precio por persona tal cual.
8. **El asiento o puesto se conserva en la plantilla** (usuario, 2026-11-27), aunque la venta solo copia del catálogo el número de vuelo del primer tramo (`PlanForm.tsx`): esta spec no quita campos.
9. **El plan de equipaje se muestra siempre** (usuario, 2026-11-27), también con transporte terrestre, como hoy.

## Equipaje del detalle (2026-11-27)

Al implementar se corrigió lo que esta spec había dejado fuera: el formulario copiaba la cabina y la bodega del plan de equipaje en `flight.cabinBaggage` y `flight.checkedBaggage`, el servidor guarda solo el nombre del plan (`paquete_vuelo.plan_equipaje`) y la ventana de detalle del paquete mostraba siempre «Equipaje: - / -». El usuario eligió leerlo del catálogo en vez de guardar una copia: el formulario manda solo `baggagePlan`, los dos campos salen del tipo `TravelPackage` y el detalle muestra el nombre del plan con la cabina y la bodega de hoy en el catálogo de Equipaje (`describeBaggage` en `OwnPackageForm.tsx`), o solo el nombre si el plan ya no está. Es como lo hacen las ventas, que guardan una referencia al plan. No toca el servidor.

## Fuera de alcance

- El servidor, el esquema y la base: ni migración ni cambio del contrato.
- Filtrar los planes de equipaje por la aerolínea elegida.
- La ventana de detalle del paquete y el resto de catálogos de Configuración (fase 5 de la 064).
- El barrido de `label="… *"` y la retirada de `react-icons` fuera de este formulario (fase 6 de la 064).

## Cómo se comprobaría

- En `OwnPackageForm.tsx` y en la rama de paquetes de `ConfigForms.tsx`: cero `uppercase tracking-*`, `rounded-2xl`, `bg-gradient-*`, fondos `bg-*-50`, `text-accent` en texto, `react-icons` y `type="number"`.
- `pnpm build` en `frontend/`.
- Una prueba jsdom (`pnpm test:own-package-form`, sin servidor ni BD, con el mismo montaje que `test:config-sections`): vaciar cada número deja `null` y nunca `NaN`; escribir letras o «-» en un entero no cambia el valor; «Quitar tramo 2» es un botón con nombre, alcanzable con el teclado, quita ese tramo y deja el foco en «Agregar tramo»; Nombre y Destino llevan `aria-required`; un error en `rates.adult` se pinta en su campo. `test:config-sections` sigue en verde.
- Revisión del usuario en pantalla, en tema claro y oscuro, en escritorio y en móvil, junto a «Por proveedor» para ver que los dos se leen igual.
