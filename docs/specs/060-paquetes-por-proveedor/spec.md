# Spec 060 — Paquetes armados desde un documento de proveedor

**Estado: completada (2026-11-27): migración aplicada en la base local de Darío (cada uno usa su base local desde la spec 038; ver T10); `pnpm check:prisma` y
`pnpm build` correctos; confirmada en pantalla por el usuario, con ajustes tras probarla (T8) y tras el
merge con `feat-bayrol` (T9, 2026-11-28).** · **Toca
la base:** sí (tabla `documentos_proveedor`, `paquetes.documento_proveedor_id` y el bloque financiero en `paquete_tarifas`; `paquetes.origen` la crea `20261126110000_origen_del_paquete`, T10) ·
**Relacionadas:** 015 (paquete como servicio principal), 043 (envío de cotización por correo, por donde
sale el documento)

**Nota de historial:** en la rama `feat-bayrol` existe otra spec 060 (y 061-063) que implementó una
versión más amplia de esta misma idea, incluyendo el flujo de Ventas (`prod_planes`, el voucher de una
venta real). Se probó, el usuario la vio confusa en la práctica y pidió una versión más acotada — esta
spec es esa versión, pensada de cero para esta rama, y deliberadamente no toca Ventas.

## Qué y por qué

Hoy, un paquete del catálogo de Configuración (`paquetes`) solo se puede armar llenando a mano cada
sección (hotel, vuelo, tarifas, asistencia médica). El usuario quiere que, cuando un proveedor ya le
manda la cotización hecha en su propio formato (PDF, imagen, Word — cada proveedor con el suyo), no
haya que transcribir esa información de nuevo: el documento se sube una vez, se guarda, y sirve de base
para el paquete.

## Alcance: solo Configuración y Cotizaciones, nunca Ventas

Esta es la decisión que más acota el diseño. Todo lo de esta spec vive en el catálogo de Paquetes y en
el flujo de cotizar; **no toca `prod_planes`, `saleProducts.js` ni el voucher de una venta real**. Si una
cotización con un paquete "Por proveedor" se convierte en venta, el asesor llena esa línea a mano, como
hoy — un automatismo para ese paso de conversión es un tema aparte, a futuro, fuera de esta spec. La
única excepción, que sí toca el formulario de venta pero solo para *ver*, está en la última sección.

## Decisiones (de la conversación con el usuario, `/brainstorming`)

1. **Sin lectura automática del documento.** El sistema no intenta extraer datos del PDF/imagen (OCR o
   similar): no existe esa capacidad hoy en el proyecto, los proveedores de una misma agencia mandan
   formatos distintos entre sí, y construirla sería un proyecto aparte con resultado incierto. El
   documento es solo respaldo/referencia para quien cotiza.
2. **Dos orígenes por paquete:** `Propio` (como hoy, todo a mano) o `Por proveedor` (nace de un
   documento). El formulario de Configuración cambia según cuál se elija.
3. **El bloque financiero se llena a mano siempre**, sin importar el origen — costo del proveedor, TA e
   IVA mueven la comisión y la contabilidad en todo el sistema; no hay documento que lo reemplace.
4. **En `Por proveedor`, el resto de las secciones de detalle no se llenan** (hotel, vuelo, itinerario,
   incluido/no incluido, asistencia médica) — esa información vive en el documento adjunto, no
   duplicada en campos. Nombre y destino se siguen pidiendo igual que hoy, en los dos orígenes. El
   proveedor no es un campo nuevo en `paquetes`: se deriva del documento elegido (cada documento ya
   pertenece a uno), así que un paquete `Propio` simplemente no tiene esa referencia.
5. **El documento se liga a un proveedor ya existente** del catálogo de Proveedores (obligatorio al
   subirlo), y queda guardado para reutilizarse: un mismo documento (ej. la hoja de tarifas de un hotel)
   puede ser la base de varios paquetes distintos, sin volver a subirlo cada vez.
6. **Un paquete se liga a un único documento**, nunca a varios.
7. **La subida ocurre dentro del mismo flujo de crear/editar el paquete** (no hay una pantalla aparte de
   "biblioteca de documentos" ni vive dentro de la ficha de Proveedores) — eligiendo el proveedor, se
   puede subir uno nuevo o elegir uno que ya estaba guardado para ese proveedor.
8. **Sin marca de "apto para el cliente" en el documento.** Se consideró (un documento de proveedor
   puede traer la tarifa neta de la agencia) pero el usuario decidió no agregarla: confía en que cada
   agencia sabe qué documento sube y para qué.
9. **La lista de "Paquetes" se filtra por proveedor** — así se ven de un vistazo todos los paquetes
   cargados de un proveedor en particular, sin necesidad de pestañas separadas por origen.
10. **Al enviar la cotización por correo** (spec 043, botón "Enviar" → "Por correo"), si alguna línea es
    un paquete "Por proveedor", su documento va **adjunto aparte** del PDF de la cotización — nunca
    fusionado en el mismo archivo. Mismo criterio que ya se descartó para el voucher: sirve para
    cualquier formato sin convertir nada.
11. **Borrar un documento en uso se bloquea.** Si algún paquete todavía lo tiene asignado, el sistema no
    deja borrarlo — hay que quitarlo del paquete primero (o editarlo a `Propio`). Mismo patrón que una
    clave foránea `ON DELETE RESTRICT`.
12b. **En Cotizaciones, un paquete "Por proveedor" no pide nada para llenar — solo muestra lo que el
    catálogo ya tiene** (nombre, destino, costo/ganancia/IVA y el documento). Se reemplaza el
    formulario completo de Paquete por una ficha de solo lectura con un selector para cambiar de
    paquete si el elegido no era el correcto. El bloque financiero (costo/ganancia/IVA) se copia del
    catálogo a la línea de la cotización al elegirlo — no hay doble digitación, pero sigue siendo un
    valor normal de la línea (no una referencia en vivo al catálogo). En una venta real (ajuste de una
    cotización convertida, o un paquete creado directo en la venta) esto no aplica: sigue el formulario
    completo, a mano, como ya dice la decisión 12.

**Nota aparte, encontrada al implementar esto:** ya existe en el código un mecanismo distinto y sin
terminar para "paquete por proveedor" (`PlanData.packageType: 'own' | 'supplier'`, con su propia
validación en `validateStep.ts` — proveedor, voucher, costo, ganancia y medio de pago, sin fechas ni
números de vuelo) que nunca llegó a tener una interfaz en `PlanForm.tsx`. Es anterior a esta spec y no
se tocó ni se usó aquí, para no mezclar dos ideas — pero conviene que el usuario decida en algún momento
si se termina, se retira, o se junta con esta.

12. **Excepción de solo lectura en Ventas.** Al convertir una cotización con un paquete "Por proveedor"
    en venta, la línea de `plan` resultante conserva la referencia al paquete de catálogo del que salió
    (`packageId`, que ya viaja hoy cuando se usa "Importar desde Catálogo de Paquetes" en `PlanForm.tsx`).
    Si esa referencia existe y el paquete de origen tiene un documento, el formulario de Paquete dentro
    de Ventas muestra un botón "Ver documento del paquete" que abre/descarga el archivo — **sin
    prellenar ni transferir ningún dato**, solo para que el asesor lo consulte sin salir de la pantalla
    mientras llena los campos a mano. No aplica si el paquete se creó directo en la venta sin pasar por
    el catálogo.

## Tipos de archivo y tamaño

Mismo patrón que ya existe en `VoucherField.tsx`: pdf, jpg, jpeg, png, doc, docx — mismo límite de
tamaño que ese componente, sin inventar uno nuevo.

## Cómo se comprobaría

- Crear un paquete `Por proveedor`: el formulario no pide hotel/vuelo/tarifas de texto, solo nombre,
  proveedor, destino, documento y el bloque financiero.
- El mismo documento, subido una vez, aparece disponible al crear un segundo paquete distinto para el
  mismo proveedor, sin subirlo de nuevo.
- Filtrar la lista de Paquetes por un proveedor muestra solo los suyos.
- Borrar un documento que un paquete todavía usa, falla con un mensaje claro; borra sin problema uno que
  ningún paquete use.
- Cotizar con ese paquete y enviar la cotización "Por correo": el documento llega adjunto aparte, junto
  al PDF de la cotización.
- Convertir esa cotización en venta: la línea de paquete llega vacía (como hoy), y el formulario muestra
  el botón para ver el documento original sin prellenar nada.
