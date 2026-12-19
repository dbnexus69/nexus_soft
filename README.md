# Nexus Soft

Sistema de gestión multiempresa para agencias de viaje. Cada agencia trabaja con sus propios datos, aislados del resto, y
gestiona desde un mismo lugar sus ventas, clientes, cobros y comisiones.

## Funcionalidades

- **Ventas:** asistente de venta con 16 categorías de servicio (tiquetes, hoteles, paquetes, seguros, cruceros, entre
  otras), borradores, venta con fecha anterior y corrección de servicios con historial.
- **Cobros y cartera:** abonos repartidos por servicio, crédito, saldos sin aplicar, préstamos entre ventas y
  devoluciones.
- **Cotizaciones:** mismos formularios que una venta, PDF con la marca de la agencia, envío por correo y conversión en venta.
- **Vuelos y check-in:** calendario de vuelos, check-in por tramo y avisos de los check-ins próximos.
- **Clientes, deudores y comisionistas:** fichas, comisiones con liquidación y bloqueos que impiden dar de baja a quien
  tiene pendientes.
- **Voucher:** PDF con logo, colores, términos y datos de contacto de la agencia.
- **Estadísticas y dashboard:** indicadores del periodo, comparación con el anterior y rankings.
- **Usuarios y permisos:** roles por agencia con alcance por módulo (todos, solo los suyos o ninguno) y un
  superadministrador que gestiona las agencias.

## Tecnologías

| Paquete | Stack |
|---|---|
| `backend/` | Node.js 22, Express 5, Prisma 6 y PostgreSQL, en JavaScript (CommonJS) |
| `frontend/` | React 19, Vite, TypeScript y Tailwind CSS |

Son dos paquetes pnpm independientes, sin workspace raíz: cada comando se ejecuta desde su paquete.

El aislamiento entre agencias lo aplica la propia base de datos con seguridad a nivel de fila (RLS), y los archivos
(logos, vouchers, PDF y adjuntos) se guardan en buckets privados con una carpeta por agencia.

## Requisitos

- Node.js 22
- pnpm 10
- Docker Desktop, abierto mientras se trabaja

## Puesta en marcha

Todo el entorno de desarrollo es local: base de datos, almacenamiento de archivos y datos de prueba corren en Docker en
tu máquina. No hace falta ninguna cuenta ni clave externa.

```bash
# Backend
cd backend
pnpm install --frozen-lockfile
cp .env.example .env        # funciona tal cual: todo es local y de prueba
pnpm local:up               # levanta los contenedores
pnpm local:preparar         # migraciones, cliente de Prisma, buckets, catálogos y datos de prueba
pnpm dev                    # API en http://localhost:3000

# Frontend (en otra terminal)
cd frontend
pnpm install --frozen-lockfile
pnpm dev                    # aplicación en http://localhost:5173
```

### Cuentas de prueba

| Correo | Contraseña | Rol |
|---|---|---|
| `super@nexus.local` | `Local-nexus-1!` | Superadministrador |
| `admin@nexus.local` | `Admin123*` | Administrador |
| `admin@casa.local` | `Local-nexus-1!` | Administrador de la agencia «Nexus Casa» |
| `admin@demo.local` | `Local-nexus-1!` | Administrador de la agencia «Agencia Demo» |

Solo existen en la base local que crea `pnpm local:preparar`.

### Entorno local

Los contenedores (`docker-compose.yml`) escuchan solo en `127.0.0.1`:

| Servicio | Puerto | Uso |
|---|---|---|
| PostgreSQL 17 | `54329` | Base de datos |
| Storage API | — | Almacenamiento de archivos, detrás de la pasarela |
| Pasarela (nginx) | `54321` | Punto de entrada del almacenamiento |
| Mailpit | `54325` (SMTP), `54326` (web) | Bandeja de correo de prueba (opcional) |

En local los correos no salen: con `EMAIL_SIMULADO=1` el backend los da por enviados.

| Comando (desde `backend/`) | Qué hace |
|---|---|
| `pnpm local:up` / `pnpm local:down` | Levanta o apaga los contenedores; los datos se conservan en sus volúmenes |
| `pnpm local:preparar` | Deja la base lista para usar. Se puede repetir sin riesgo |
| `pnpm storage:buckets` | Crea o ajusta los buckets de archivos, sin borrar nada |
| `pnpm db:studio` | Abre Prisma Studio sobre la base local |
| `docker compose down -v` (desde la raíz) | Borra los datos locales; después, `local:up` y `local:preparar` |

`local:preparar` y las pruebas con base de datos se niegan a ejecutarse si la base o el almacenamiento no apuntan a esta
máquina (`backend/scripts/localOnly.js`). En reposo, los contenedores consumen unos 165–230 MB de memoria y sus imágenes
ocupan unos 1,9 GB de disco.

### Conectarse con un cliente SQL

Los datos de conexión están en las variables `DBEAVER_*` de `backend/.env` (host `127.0.0.1`, puerto `54329`, base
`nexus`, usuario `postgres`). Se usa `postgres` a propósito: el rol de la aplicación, `app_nexus`, no ve ninguna fila de
negocio sin el contexto de una agencia. Las tablas del almacenamiento están en otra base, `nexus_storage`.

## Pruebas

No hay un runner único: cada suite es un script de Node que se ejecuta desde su paquete con `pnpm test:<nombre>`.

```bash
cd backend && pnpm check:prisma && pnpm test:deactivation-guards
cd frontend && pnpm build
```

- **Sin base de datos:** todas las suites del frontend (jsdom) y buena parte de las del backend. Cuando una prueba del
  backend necesita consultas, sustituye la conexión por una base de mentira con datos de prueba.
- **Con base de datos:** lo que solo la base real puede comprobar (aislamiento entre agencias, funciones SQL,
  migraciones y concurrencia) corre contra la base local en Docker.

Qué cubre cada suite: [`backend/tests/README.md`](backend/tests/README.md) y
[`frontend/tests/README.md`](frontend/tests/README.md).

## Estructura

```
backend/
  src/
    routes/  controllers/  services/  schemas/  middleware/   ruta → middleware → controlador → servicio → Prisma
    catalog/  utils/  config/  errors/
  prisma/      esquema, migraciones, SQL tipado y semillas
  scripts/     preparación del entorno local y comprobaciones
  tests/       suites de prueba
frontend/
  src/
    pages/  components/  hooks/  context/  api/  types/  utils/
  tests/       suites de prueba (jsdom)
docs/
  architecture/  cómo funciona hoy cada área
  specs/         especificaciones numeradas: spec, plan y tareas
  decisions/     decisiones de arquitectura
  designs/       decisiones de diseño con sus mediciones
docker/        configuración de los contenedores locales
```

## Documentación

- [`docs/architecture/overview.md`](docs/architecture/overview.md): punto de partida para entender el sistema.
- [`docs/specs/README.md`](docs/specs/README.md): índice de especificaciones.
- [`docs/designs/consultas-y-rendimiento.md`](docs/designs/consultas-y-rendimiento.md): convenciones de la API y de
  las consultas, con las mediciones que las justifican.
- [`AGENTS.md`](AGENTS.md): convenciones de trabajo del repositorio.

## Convenciones

- Código nuevo con identificadores en inglés; comentarios, documentación e interfaz en español.
- Tablas, columnas y campos de Prisma en español, sin renombrar.
- Commits con prefijo (`feat:`, `fix:`, `docs(specs):`) y descripción en español.
- Antes de subir cambios que toquen consultas: `pnpm check:prisma` en `backend/`.
