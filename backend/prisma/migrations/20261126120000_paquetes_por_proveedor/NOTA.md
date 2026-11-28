# Nota sobre `20261126120000_paquetes_por_proveedor`

Corrección del 2026-11-28 (spec 060, T10). La migración no se edita: cambiaría su checksum.

La nota de la migración dice que «esta base compartida ya tenía `paquetes.origen`». Esa base compartida ya no existe: desde la spec 038 cada uno trabaja con su base local en Docker, y producción va aparte. La columna venía, en la base local de quien la escribió, de `20261125120000_paquetes_por_proveedor` (de `feat-bayrol`), que el merge de `feat-dario` con `feat-bayrol` retiró.

Por eso, en una base nueva, esta migración fallaba con «column "origen" does not exist». Desde el 2026-11-28 la crea `20261126110000_origen_del_paquete`, que va antes por nombre y no hace nada si la columna ya existe.
