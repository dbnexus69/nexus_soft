const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const prisma = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const { AppError } = require('./errors/AppError');
const { error } = require('./utils/apiResponse');
const { hasOriginSecret, originGuard } = require('./middleware/originGuard');
const { ipKey } = require('./services/authThrottle');
const limits = require('./config/authLimits');
const routes = require('./routes');

const app = express();

// Detrás del proxy de Render: sin esto `req.ip` es la del proxy y los límites por IP valen para todos a la vez.
// En producción están Vercel, que reenvía `/api` (spec 035), Cloudflare y los de Render: `render.yaml` fija
// TRUST_PROXY=4, medido en la spec 077. Vercel sobrescribe el X-Forwarded-For del cliente y `originGuard` rechaza lo
// que no pasa por Vercel, así que no se falsea.
// Por defecto uno: en local y en las pruebas no hay proxy.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// Seguridad
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// Antes de CORS, de los límites y de leer el cuerpo (spec 077). Solo en producción: en local no hay Vercel.
if (env.nodeEnv === 'production') app.use(originGuard(env.originSecrets));

// CORS: solo los orígenes de FRONTEND_URL (una URL o varias separadas por comas). Antes había además
// cinco localhost escritos aquí, que valían también en producción, y un `*` en la variable abría la API
// a cualquier sitio con la sesión del usuario (`credentials: true`).
if (!env.frontendOrigins.length || env.frontendOrigins.includes('*')) {
  console.error('[INVALID_FRONTEND_URL] Refusing to start: FRONTEND_URL must list the allowed origins (comma-separated, no "*").');
  process.exit(1);
}

// Sin clave no se firma ni se verifica ninguna sesión, y un valor por defecto en el repo lo conoce cualquiera.
if (!env.jwtSecret) {
  console.error('[MISSING_JWT_SECRET] Refusing to start: JWT_SECRET must be set.');
  process.exit(1);
}

app.use(cors({
  origin: (origin, callback) => {
    // Permitir solicitudes sin origen (como curl, postman o apps de celular)
    if (!origin) return callback(null, true);
    
    // Normalizar eliminando barras diagonales al final (trailing slashes)
    const cleanOrigin = origin.replace(/\/$/, '');

    // Se retiró el comodín `.endsWith('.vercel.app')`.
    //
    // Con `credentials: true`, ese comodín dejaba que CUALQUIER sitio
    // alojado en vercel.app —no solo los nuestros— hiciera peticiones
    // autenticadas desde el navegador de un usuario con la sesión abierta.
    // Cuando haya un dominio de despliegue, va en FRONTEND_URL, explícito.
    const isAllowed = env.frontendOrigins.includes(cleanOrigin);
    
    if (isAllowed) {
      callback(null, true);
    } else {
      // 403 previsto, no un 500: se registra como `[REQUEST_REJECTED]` sin traza.
      callback(new AppError('Origen no permitido por CORS: ' + origin, 403, 'CORS_ORIGIN_DENIED'));
    }
  },
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1000,
  message: { success: false, error: { message: 'Demasiadas solicitudes, intente de nuevo' } }
});
app.use('/api/', limiter);

// Lo que prueba credenciales tiene además su límite estrecho por IP, uno por paso para que no compartan cuenta (spec
// 077): `verify-code` y `reset-password` comprueban un código de seis cifras y `forgot-password` manda un correo.
// El límite por cuenta va aparte, en la base (`services/authThrottle.js`).
const authLimiter = (windowMinutes, max, options) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  // La variable es para las pruebas, que necesitan muchas peticiones seguidas.
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || max,
  keyGenerator: (req) => ipKey(req.ip),
  // Sin sugerir restablecer la contraseña: eso no levanta el límite por IP.
  message: { success: false, error: { message: 'Demasiados intentos desde tu conexión, espera unos minutos', code: 'TOO_MANY_ATTEMPTS' } },
  ...options,
});
// Al entrar solo cuentan los fallos: una oficina entera sale por la misma IP.
app.use('/api/v1/auth/login', authLimiter(limits.LOGIN_IP_WINDOW_MINUTES, limits.LOGIN_IP_MAX_FAILURES, {
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => ![401, 429].includes(res.statusCode),
}));
for (const step of ['forgot-password', 'verify-code', 'reset-password']) {
  app.use(`/api/v1/auth/${step}`, authLimiter(limits.RECOVERY_IP_WINDOW_MINUTES, limits.RECOVERY_IP_MAX_REQUESTS));
}

// Parsing. Eran 50 MB por el voucher que el navegador subía en base64; ahora lo genera el servidor (spec 011).
// Los archivos van por multipart con su propio límite; en JSON solo quedan los avatares en data URL.
// ponytail: 5 MB cubre un avatar; si se mueven a Storage, bajar a 1 MB.
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());

// Logging
if (env.nodeEnv === 'development') {
  app.use(morgan('dev'));
}

// Ya no hay `/uploads` (spec 061): vivía fuera de `/api` y ninguna pantalla podía alcanzarlo. Los vouchers del
// proveedor y los documentos de proveedor se bajan con URL firmada bajo `/api/v1`; los de check-in, por ahora, no.

// Rutas
// La API se sirve en /api/v1 y en /api.
//
// No estaba versionada: cualquier cambio incompatible —el que hizo falta en
// PUT /sales/:id, por ejemplo, que ya no acepta el total ni el estado— rompe a
// la vez a todos los clientes, sin forma de fijar una versión. /api/v1 es el
// camino nuevo; /api se mantiene como alias del actual para no romper nada de
// lo que ya hay desplegado, y el frontend apunta ya a /api/v1.
// Solo `/api/v1` (spec 036): el frontend no usa otra cosa. `/api/health` se declara aparte.
app.use('/api/v1', routes);

// Health check
app.get('/api/health', (req, res) => {
  // `viaProxy` dice si la petición trajo la clave de Vercel; sin ella solo se ve `false` (spec 077).
  res.json({ success: true, data: { status: 'ok', uptime: process.uptime(), viaProxy: hasOriginSecret(req, env.originSecrets) } });
});

// Una ruta de la API que no existe responde en el formato de la API, no con la
// página HTML de Express ("Cannot PUT …"). Importa sobre todo con las rutas
// retiradas, como el PUT y el PATCH de productos: quien las llame tiene que
// poder leer el error igual que cualquier otro.
app.use('/api', (req, res) => {
  error(res, `No existe la ruta ${req.method} ${req.originalUrl}`, 404, 'ROUTE_NOT_FOUND');
});

// Error handler
app.use(errorHandler);

// Sin este chequeo, un rol con BYPASSRLS arranca sin error y ninguna política filtra.
async function comprobarAislamiento() {
  // Reintenta solo si no llega a la base (un corte de red de un segundo no debe tumbar el arranque); un rol que salta la RLS aborta a la primera.
  let ultimoError;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const [rol] = await prisma.$queryRaw`
        SELECT current_user AS usuario, (rolbypassrls OR rolsuper) AS salta
        FROM pg_roles WHERE rolname = current_user`;
      if (rol?.salta === false) return;
      console.error(
        `\nNo arranco: DATABASE_URL conecta con el rol "${rol?.usuario ?? '?'}", que se salta la RLS.\n` +
        'Con ese rol las políticas de aislamiento no filtran nada y todas las agencias se ven entre sí.\n' +
        'Usa el rol app_nexus (ver backend/.env.example).\n'
      );
      process.exit(1);
    } catch (err) {
      ultimoError = err;
      if (intento < 3) await new Promise(r => setTimeout(r, 2000));
    }
  }
  console.error(`\nNo arranco: no pude comprobar con qué rol conecta la base (${ultimoError.message}).\n`);
  process.exit(1);
}

// Iniciar servidor
comprobarAislamiento().then(() => {
  app.listen(env.port, () => {
    console.log(`🚀 Servidor corriendo en puerto ${env.port}`);
    console.log(`🌐 Orígenes CORS: ${env.frontendOrigins.join(', ')}`);
    console.log(`⚙️  Modo: ${env.nodeEnv}`);
  });
});
