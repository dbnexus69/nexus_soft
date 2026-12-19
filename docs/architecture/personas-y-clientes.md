# Personas y clientes

Documento vivo: describe cómo se guardan y validan hoy los datos de una persona (cliente, usuario, comisionista, responsable o pasajero) y lo propio de los clientes. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. Quién puede ver o editar cada registro va en [multitenencia y permisos](multitenencia-y-permisos.md). Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [003](../specs/003-validacion-de-datos-de-personas/spec.md), [009](../specs/009-sin-tabla-personas/spec.md) (archivada), [017](../specs/017-destinos-de-preferencia/spec.md), [024](../specs/024-persona-compartida-sin-sobrescribir/spec.md), [039](../specs/039-revision-de-logica-y-permisos/spec.md) y [046](../specs/046-campos-opcionales-de-personas/spec.md). Las reglas viven en `backend/src/utils/datosPersona.js` y su copia `frontend/src/utils/datosPersona.ts`.

## Una persona, varios roles

- Hay una sola fila de `personas` por documento y agencia (`@@unique([empresa_id, documento])`). Clientes, usuarios, comisionistas y responsables apuntan a ella con `persona_id` (001, 024).
- La tabla `personas` se queda: quitarla se diseñó y se archivó por decisión del usuario (009).
- Dar de alta un rol con un documento que ya tiene una persona en uso la enlaza sin cambiar sus datos ni su estado: solo llena los campos que tenga vacíos, y el 201 trae `meta.aviso` («Este documento ya estaba registrado en la agencia; se conservaron los datos de esa persona»), que la pantalla muestra (024).
- Si la persona estaba dada de baja (sin ningún rol vivo), el alta la revive con los datos del formulario (024).
- Editar los datos personales desde un rol los cambia en todos, porque es la misma persona (024). Desde una venta no se cambia el nombre de una persona existente (045).
- Desactivar un responsable (o cualquier rol con solo `{ status }`) no reescribe los datos de la persona (033).
- El avatar es una URL del selector (DiceBear) de hasta 300 caracteres; no se suben archivos de avatar (031, 036).
- El estado de un cliente vive en `personas.status`; los otros roles tienen su propio `status` (009, 024).

## Reglas de los datos

Las impone el servidor; el formulario las repite para avisar mientras se escribe. Valen para clientes, usuarios, comisionistas, responsables y pasajeros del asistente de venta (003, T4), y también para el NIT, el teléfono y el correo de la agencia en «Mi empresa», que usan la misma regla (`companyProfile.schema.js`; confirmado por el usuario, 2026-11-20, sobre lo que decía la 011).

| Campo | Regla |
|---|---|
| Cédula de ciudadanía (`CC`) | Solo números, 6 a 10 dígitos |
| Tarjeta de identidad (`TI`) | Solo números, 10 u 11 dígitos |
| Cédula de extranjería (`CE`) | Solo números, 6 a 10 dígitos |
| `NIT` | 9 o 10 números; el dígito de verificación, con o sin guion, es opcional y no se comprueba |
| Pasaporte (`PA`) | Letras y números, 5 a 15 caracteres |
| Tipo sin regla propia | Letras y números, 4 a 20 caracteres |
| Todo documento | Sin espacios ni puntos; se guarda en mayúsculas |
| Nombres y apellidos | Letras (con tildes, ñ, ü), espacios, guion y apóstrofe; 2 a 40; sin números ni símbolos |
| Teléfono | 7 a 15 dígitos; admite `+` al inicio, espacios y guiones |
| Correo | Formato válido, hasta 180 caracteres; se guarda en minúsculas |
| Fecha de nacimiento | No futura ni anterior a 120 años |

De dónde sale: 003; el NIT por su base, 003 T8, que dejó de comprobar el módulo 11 de la DIAN porque rechazaba NIT que la agencia usa.

- Un tipo de documento que no existe da 422; tipo y número se envían juntos al editar, y el número se valida contra el tipo (003 C4, C5).
- Un documento repetido da 400 `DUPLICATE_DOCUMENT`, con el error en `docNumber` (003 C6).
- Cada error vuelve con su campo (`error.details = [{ field, message }]`) y la pantalla lo pinta junto a él (003 C3).
- El servidor guarda lo normalizado y descarta del cuerpo lo que no conoce, como `empresa_id` o `rol` (003 C7).
- Las dos copias de las reglas (backend y frontend) se comparan con `pnpm test:reglas-espejo`, sobre 785 entradas (003 T6). Cambiar una obliga a cambiar la otra.
- Un tipo de documento nuevo creado en Gestión Interna cae en la regla genérica hasta que se le añada una en el código (003).

## Qué es obligatorio

| Campo | Clientes | Usuarios |
|---|---|---|
| Nombres y apellidos | obligatorios | obligatorios |
| Tipo y número de documento | obligatorios | obligatorios, también en el backend al crear |
| Correo | opcional | obligatorio: es el login, la bienvenida y la recuperación |
| Teléfono | opcional | opcional |
| Fecha de nacimiento | opcional | opcional |

De dónde sale: 046, que reemplaza el correo y teléfono obligatorios en el formulario de clientes de la 003.

- Al editar, un campo opcional enviado vacío (`''`) borra el dato; uno que no viene no se toca (046). Al crear, un opcional vacío es «no puesto».
- El correo de un usuario es único entre las cuentas vivas de todas las agencias (índice parcial `usuarios_email_key`): un repetido da 400 `DUPLICATE_EMAIL` en el campo `email`, comprobado antes de escribir nada (con `app_identidad_por_correo`, la función del login), al crear y al cambiarlo. El documento repetido y el rol inválido de un usuario también llegan con su campo (2026-11-28).
- En los responsables (deudores), documento, teléfono y correo son opcionales; al editar, vaciar teléfono o correo los borra, y el documento vacío no se toca porque la persona es compartida (2026-11-28).
- La dirección de un cliente o un deudor vive en `personas.direccion`: opcional, recortada, hasta 200 caracteres y sin saltos de línea; al editar, vacía la borra, y al reutilizar una persona solo se rellena si estaba vacía (2026-11-29).
- En las respuestas, `docType` es la abreviatura («CC») en todos los módulos; el nombre lo pinta la pantalla desde el catálogo. El tipo viaja como `docTypeId` para usuarios, comisionistas y responsables; clientes aún aceptan `docType`.
- Activar o desactivar un cliente (`PATCH /clients/:id/toggle-status`) recibe el estado pedido (`{ status }`); sin cuerpo invierte el guardado, por compatibilidad. Desactivar (nunca activar) da 400 si el cliente debe algo en sus propias ventas (`credito`, `abonado` o `prestamo`, con `app_sale_pending_balance`, más lo que recibieron prestado y aún no reponen), igual que un deudor; lo comprueban los dos con `services/pendingDebt.js::ensureNoDebt`, que no usa `saldosCliente` porque ese da saldo a favor y dinero prestado, no deuda (075). Un cliente inactivo no recibe ventas nuevas ni pasa a ser el cliente de una venta al editarla (400); editar otra cosa de una venta suya sí se puede. Desactivar bloquea la fila del cliente (`FOR UPDATE`) y decide con el estado releído bajo ese bloqueo, no con el leído antes y la venta que lo usa la comparte (`FOR SHARE`, `sales.service.js::lockActiveParties`), así que nunca entra una venta entre la suma de la deuda y la desactivación. Con un deudor (`responsables`) es igual: inactivo no se asigna a una venta nueva ni al editarla, sigue en las ventas que ya tenía, y desactivarlo (`setStatus` o `updateResponsable`) bloquea su fila antes de sumar la deuda. Desactivar solo exige no deber en ese momento: corregir los servicios de una venta antigua, revertir un abono o revertir un préstamo siguen permitidos con el cliente o el deudor inactivo, aunque suban lo pendiente; esa deuda queda a la vista en su ficha y en Deudores (decisión del usuario, 2026-12-19).
- El administrador inicial de una agencia nueva (`POST /companies`) no pide documento (046).

## Destinos de preferencia del cliente

- Cada cliente tiene hasta 5 destinos en texto libre, en el orden en que se añadieron; el último es el reciente (`clientes.destino_reciente`, copia que escribe el servicio en la misma transacción que `cliente_destinos`) (017).
- Cada destino tiene de 2 a 60 caracteres, sin espacios de sobra, y se guarda como se escribió. Uno repetido en el mismo cliente (sin distinguir mayúsculas) no se duplica: pasa a ser el reciente. Un destino que la agencia ya tiene, escrito con otras mayúsculas, toma la escritura más antigua. Más de 5 da 422 (017).
- Las sugerencias son los destinos de toda la agencia, aunque el asesor solo vea sus clientes: solo se ve el nombre del destino, nunca el cliente (017).
- El filtro de la lista busca por defecto en el destino reciente; con «Incluir destinos anteriores», en los 5. Es parcial y sin mayúsculas, pero las tildes cuentan: «Bogota» no encuentra «Bogotá» (017).
- El detalle muestra el reciente con una insignia «+N» que despliega todos, del más nuevo al más viejo (017).
- Solo los escribe `clients.service.js::escribirDestinos`, con la regla de `utils/destinos.js::normalizarDestinos`. `PUT /clients/:id` con `destinations` reemplaza la lista y sin él la deja; `GET /clients?destination=` (con `&destinationAll=true` para los 5) usa el mismo `where` para filas y conteo, y `GET /clients/destinations?search=` sugiere hasta 10 (017).

## Preguntas abiertas

Ninguna. Las dos que salieron al escribirlo las respondió el usuario el 2026-11-20 y están incorporadas arriba o en el estado de las specs.
