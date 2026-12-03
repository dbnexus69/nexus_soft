# Spec 067 — Política de equipaje estructurada

**Estado: completada (2026-12-03): migración aplicada en local, `test:baggage-api`, `test:baggage-form`, `test:config-sections` y build correctos; confirmada en pantalla por el usuario.** · **Toca la base compartida:** sí (tres columnas nuevas y un enum en `politicas_equipaje`, sin tocar datos existentes) · **Rama:** `feat-bayrol` · **Relacionadas:** 064 (interfaz sin adornos), 066 (`required` en `FormField`, `SegmentedControl`), 039 (catálogos comunes solo los escribe el superadministrador)

## Qué y por qué

El formulario «Nueva política de equipaje» (`case 'baggage'` en `frontend/src/components/config/ConfigForms.tsx`) se revisó con `/impeccable critique` el 2026-12-03. Es el más débil de los catálogos de Configuración y el que más se propaga: es un catálogo común a todas las agencias y cada plan se elige como «Aerolínea - Tarifa» al vender un tiquete, en cada tramo y al armar un paquete.

Hoy tiene:

- **Lo importante en texto libre.** Lo que el asesor necesita saber de una tarifa es si cada pieza (artículo personal, equipaje de mano, equipaje en bodega) va incluida, cuesta aparte o no se permite. Eso se escribe a mano dentro de un texto de 120 caracteres (`articulo_personal`, `equipaje_mano`, `equipaje_bodega`), y el formato solo se sugiere en el placeholder («10 kg (55 x 35 x 25 cm) Incluido o No incluido»), que desaparece al escribir. Las filas salen inconsistentes («10kg», «Incluido 10 kg», «No») en la tabla, en la ficha y en lo que ven todas las agencias.
- **Sin jerarquía ni contexto.** Seis campos iguales apilados en una modal `lg`; identidad, lo que incluye y notas al mismo nivel. Nada dice dónde se usa el plan ni cómo se va a ver en los selectores. «Tipo de Tarifa / Cabina» es ambiguo.
- **Detalles rotos.** El `Combobox` de aerolínea no recibe `error` (el campo no se marca en rojo); Notas admite 1000 caracteres en un `Input` de una línea; los textos de 120 no tienen `maxLength`; un plan repetido (aerolínea + tarifa) solo se descubre con el 409 al guardar, cuando Formas de cobro ya avisa antes de enviar; rótulos en Mayúscula Inicial y sin marca de obligatorio (regla 9 de `docs/architecture/interfaz.md`).

En la misma crítica salieron dos fallos de `frontend/src/pages/Config.tsx` que el usuario pidió incluir aquí:

- **La modal de eliminar.** El icono rebota (`animate-bounce`, contra la regla 8 de `interfaz.md`); el texto es alarmista («¿Estás absolutamente seguro?»); identifica el elemento por `#ID`, que en los catálogos del sistema no le dice nada a nadie (lo dice el propio `catalogs.tsx`); una nota ámbar genérica repite lo que el servidor ya impide con el 409; colores fijos sin modo oscuro.
- **Acciones invisibles en táctil.** En la vista de fichas, ver, editar y eliminar están en `opacity-0` y solo aparecen con el puntero encima o con el foco: en una tablet no se ven.

## Qué cambia

1. **Estado por pieza en la base.** Un enum nuevo y tres columnas nulas en `politicas_equipaje`, una por pieza. Los textos actuales se quedan y pasan a ser solo el detalle (peso y medidas). Las filas existentes quedan con el estado en `null` (decisión 1).
2. **El contrato de `/config/baggage`** añade `personalItemStatus`, `carryOnStatus` y `checkedBagStatus` (`'included' | 'extra_cost' | 'not_included' | null`) en la lectura (`transform`), la escritura (`reverseTransform`) y el esquema (`config.schema.js`). Los campos de texto conservan su nombre y su límite de 120.
3. **Componente propio** `frontend/src/components/config/BaggageForm.tsx`, con el helper `set` de `PaymentSourceForm` (cambia el valor y limpia su error). `ConfigForms` solo lo elige. La modal es `lg` (con `form` quedaba estrecha, ajuste del usuario del 2026-12-03).
4. **Formulario en tres partes**, en un solo panel con secciones separadas por línea y `SectionHeading`, como la 066:
   - **Contexto:** una línea arriba: «Común a todas las agencias. Se elige al vender un tiquete o armar un paquete».
   - **Plan:** Aerolínea y Tarifa en dos columnas desde `sm`, las dos obligatorias (`required` de `FormField`). Debajo, «Se verá como: Avianca - Classic» con lo escrito, y el aviso de plan repetido antes de enviar (decisión 4).
   - **Qué incluye la tarifa:** una fila por pieza con su rótulo, un `SegmentedControl` Incluido · Con costo · No incluido y, debajo, el campo «Peso y medidas». Con «No incluido», el campo se deshabilita y se vacía (decisión 2).
   - **Notas:** `Textarea` de 3 filas con `maxLength` 1000.
5. **Errores en su campo:** el `Combobox` recibe `error`; los tres estados nuevos pintan el error del 422 bajo su fila.
6. **Tabla y ficha.** Las columnas de mano, bodega y artículo personal y la ficha (`catalogs.tsx`, `detalle` y `columnas` de `baggage`) muestran el estado como texto corto seguido del detalle («Incluido · 10 kg»); sin estado, solo el detalle, como hoy. Sin chips de color (regla 3 de `interfaz.md`).
7. **Textos en minúscula normal:** «Aerolínea», «Tarifa», «Artículo personal», «Equipaje de mano», «Equipaje en bodega», «Peso y medidas», «Notas». Ejemplos sin «Ej.».
8. **Modal de eliminar** (`Config.tsx`): título «Eliminar <singular>»; el cuerpo nombra el elemento («Se eliminará «Avianca - Classic» del catálogo de equipaje. No se puede deshacer.»); sin icono que rebota, sin la nota ámbar y con los colores del tema en claro y oscuro. El 409 del servidor sigue mostrándose como hoy (`avisoBorrado`).
9. **Acciones de las fichas visibles sin puntero:** con `[@media(hover:none)]:opacity-100` (variante de Tailwind, sin CSS aparte) los botones se ven siempre; con puntero, siguen apareciendo al pasar o con el foco.

## Decisiones

1. **Las filas existentes quedan sin estado** (usuario, 2026-12-03). No se deduce el estado del texto: en un catálogo que usan todas las agencias, adivinar podría guardar datos falsos. El superadministrador las corrige a mano al editarlas; el formulario abre una fila sin estado con ninguna opción marcada y su texto en «Peso y medidas».
2. **Con «No incluido» se borra el detalle,** como `PaymentSourceForm` borra los cuatro dígitos al elegir efectivo: no se guarda un texto que ya no se ve. El servidor lo hace cumplir (con `not_included`, el detalle se guarda `null`).
3. **Columnas nuevas, no texto compuesto** (usuario, 2026-12-03). Se descartaron guardar el estado dentro del texto («Incluido · 10 kg») y dejar solo texto con atajos.
4. **Aviso de repetido en el cliente**, con `data.config.baggage` y la misma comparación que el servidor (aerolínea por id y tarifa sin distinguir mayúsculas), siguiendo `findDuplicatePaymentMethod`. El índice único y el 422 del servidor siguen siendo la garantía.
5. **El estado es obligatorio solo al crear** (usuario, 2026-12-03). `POST` valida con `ESQUEMAS_ALTA` (el esquema de equipaje con los tres estados obligatorios); `PUT` y `PATCH` con `ESQUEMAS`, que los acepta en `null` por las políticas anteriores a la spec. El formulario marca las piezas como obligatorias solo al crear.
6. **Nombres:** enum `BaggageAllowance` con `included`, `extra_cost` y `not_included`; columnas `estado_articulo_personal`, `estado_equipaje_mano` y `estado_equipaje_bodega` (la base sigue en español; el enum es nuevo y va en inglés, como `ProductCategory`).

## Fuera de alcance

- El voucher, el asistente de venta y el formulario de paquete: siguen mostrando y eligiendo el plan por su nombre «Aerolínea - Tarifa». Mostrar el estado ahí sería otra spec.
- Deducir el estado de los textos existentes (decisión 1).
- Los demás formularios de la generación vieja (aerolíneas, proveedores, aeropuertos); el resto de la modal de eliminar fuera de lo descrito.
