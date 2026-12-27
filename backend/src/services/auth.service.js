const { resetCodeEmailHtml } = require('../utils/emailTemplates');
const { storedDay } = require('../utils/fechas');
const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const { generateToken, idleWindowMs } = require('../utils/tokenUtils');
const { UnauthorizedError, NotFoundError, BadRequestError } = require('../errors/AppError');
const emailService = require('../utils/emailService');
const { sendPasswordChangedNotice } = require('../utils/passwordNotice');
const { olvidarToken, olvidarUsuario } = require('../middleware/authCache');
const { conEmpresa } = require('../config/tenant');
const crypto = require('crypto');
const limits = require('../config/authLimits');
const { consumeAttempt, clearAttempts, clearAccount } = require('./authThrottle');

/**
 * Un hash con el que comparar cuando el correo no existe.
 *
 * Sin esto, un correo desconocido se resolvía sin llamar a bcrypt y respondía
 * en una fracción del tiempo que uno existente: la diferencia se mide desde
 * fuera, así que el login iba diciendo qué correos hay dados de alta aunque
 * el mensaje sea el mismo. Es el hash de una cadena aleatoria; nadie lo acierta.
 */
const HASH_SENUELO = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);

/** Un mensaje, dos casos. Ver `login`. */
const CREDENCIALES_MAL = 'Correo o contraseña incorrectos';

const CODIGO_VIGENCIA_MIN = 15;
const CODIGO_MAX_INTENTOS = 5;

// Fuera de la llamada: `check:prisma` lee un `select` anidado como si fuera del modelo de arriba.
const ROLE_NAME_ONLY = { select: { nombre: true } };

/**
 * El token de sesión se guarda hasheado.
 *
 * La columna se llama `token_hash` desde el principio, pero se guardaba el JWT
 * entero: cualquiera con acceso de lectura a `sesiones` —una copia de
 * seguridad, un panel de Supabase, una fuga— tenía la sesión de todo el que
 * hubiera entrado, lista para usar. Con el hash, la tabla sirve para
 * comprobar y revocar, y para nada más.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

class AuthService {
  /**
   * Resuelve a qué empresa pertenece un correo.
   *
   * Es el único punto del sistema que mira a través de las empresas, y por eso
   * no lo hace con una consulta normal sino con `app_identidad_por_correo`, una
   * función de la base que corre con los permisos de su dueño y devuelve
   * exactamente dos números: el id del usuario y el de su empresa. Ni nombre,
   * ni correo, ni contraseña.
   *
   * Hace falta porque quien entra solo dice su correo: hasta resolverlo no se
   * sabe de qué agencia es, y sin empresa las políticas de la base no dejan ver
   * ninguna fila. La alternativa —dejar `usuarios` sin proteger— convertiría la
   * tabla de usuarios en la única sin aislamiento del sistema.
   */
  async _identidadPorCorreo(email) {
    const [fila] = await prisma.$queryRaw`SELECT * FROM app_identidad_por_correo(${email.toLowerCase()})`;
    return fila || null;
  }

  async login({ email, password, remember, userAgent, ip }) {
    if (!email || !password) throw new BadRequestError('Correo y contraseña requeridos');

    // Antes de mirar el correo: en espera no se comprueba nada, exista o no la cuenta (spec 077).
    await consumeAttempt(email, ip);

    const identidad = await this._identidadPorCorreo(email);

    // Todo lo demás ocurre ya dentro de la empresa de quien entra, incluida la
    // lectura del propio usuario: a partir de aquí manda la política.
    const usuario = identidad && await conEmpresa(identidad.empresa_id, () => prisma.usuarios.findFirst({
      where: { id: identidad.usuario_id },
      include: {
        personas: { include: { tipos_documento: true } },
        roles: ROLE_NAME_ONLY,
      }
    }));

    // Correo que no existe y contraseña que no es: el mismo error.
    //
    // Antes eran dos mensajes distintos, "Usuario no encontrado" y
    // "Contraseña incorrecta", así que el formulario de entrada valía como
    // buscador de correos dados de alta: se prueba una lista y los que
    // contestan lo segundo existen. Y con la contraseña de uno de ellos ya se
    // sabe a quién atacar.
    const valida = await bcrypt.compare(password, usuario?.password_hash || HASH_SENUELO);
    if (!usuario || !valida) throw new UnauthorizedError(CREDENCIALES_MAL);

    // La contraseña es la buena: no cuenta como fallo, aunque el usuario o la agencia no puedan entrar.
    await clearAttempts(email, ip);

    if (usuario.status === 'inactive') throw new UnauthorizedError('Usuario inactivo. Contacte al administrador');

    // Una agencia suspendida no deja entrar a nadie. Se comprueba después de la
    // contraseña a propósito: antes, el mensaje distinto convertiría el login en
    // un detector de qué agencias están suspendidas para quien solo prueba
    // correos.
    const empresa = await conEmpresa(usuario.empresa_id, () => prisma.empresas.findFirst({
      where: { id: usuario.empresa_id }, select: { estado: true, slug: true },
    }));
    if (!empresa || empresa.estado !== 'activa') {
      throw new UnauthorizedError('Esta agencia está suspendida. Contacte con el administrador del sistema');
    }

    const token = generateToken({ userId: usuario.id, role: usuario.roles.nombre, empresaId: usuario.empresa_id }, remember);
    const expiresAt = new Date(Date.now() + idleWindowMs(remember));

    await conEmpresa(usuario.empresa_id, async () => {
      // Las sesiones vencidas no las borraba nadie: solo cerrar sesión o una
      // revocación quitan filas, y quien cierra el navegador sin salir deja la
      // suya para siempre. Se limpian las del propio usuario al entrar, que es
      // cuando se va a escribir una nueva; así no hace falta un proceso aparte.
      await prisma.sesiones.deleteMany({ where: { usuario_id: usuario.id, expires_at: { lte: new Date() } } });
      await prisma.sesiones.create({
        data: { id: crypto.randomUUID(), usuario_id: usuario.id, token_hash: hashToken(token), expires_at: expiresAt, user_agent: userAgent || null }
      });
      await prisma.usuarios.update({
        where: { id: usuario.id },
        data: { ultimo_login: new Date() }
      });
    });

    return {
      token,
      user: {
        id: usuario.id,
        email: usuario.email,
        role: usuario.roles.nombre,
        firstName: usuario.personas.nombres,
        lastName: usuario.personas.apellidos,
        name: `${usuario.personas.nombres} ${usuario.personas.apellidos}`,
        docType: usuario.personas.tipos_documento?.abreviatura || null,
        docNumber: usuario.personas.documento,
        phone: usuario.personas.telefono,
        status: usuario.status,
        avatar: usuario.personas.avatar_url,
        birth_date: storedDay(usuario.personas.birth_date),
        empresaId: usuario.empresa_id,
        // El identificador que va en la URL del navegador. Se manda aquí para
        // que la interfaz componga la dirección sin una segunda llamada.
        empresaSlug: empresa.slug,
      }
    };
  }

  /**
   * Cierra la sesión de verdad.
   *
   * `logout` respondía "Logout exitoso" con la llamada al servicio comentada:
   * la fila de `sesiones` se quedaba y el token seguía valiendo hasta caducar.
   * Ahora se borra la fila y se olvida la entrada de la caché de auth, que es
   * lo que hace que el middleware deje de aceptar ese token en el momento.
   */
  async logout(token) {
    if (!token) return { message: 'Sesión cerrada' };
    const hash = hashToken(token);
    await prisma.sesiones.deleteMany({ where: { token_hash: hash } });
    olvidarToken(hash);
    return { message: 'Sesión cerrada' };
  }

  /**
   * Paso 1 de recuperación: manda un código de seis cifras al correo.
   *
   * Devolvía 200 con "Instrucciones enviadas" sin mirar el cuerpo ni enviar
   * nada. Quien perdía la contraseña se quedaba esperando un correo que no
   * existía.
   *
   * La respuesta es la misma exista el correo o no, y también si el usuario
   * está inactivo. Si contestara distinto, este endpoint —que no pide
   * credenciales— sería un buscador de correos dados de alta.
   *
   * El código se guarda hasheado con bcrypt, no en claro: son seis cifras, o
   * sea un millón de posibilidades, que con un hash rápido se recorren en
   * segundos si la tabla se filtra. Los códigos anteriores que siguieran vivos
   * se invalidan, para que pedir uno nuevo no deje dos válidos a la vez.
   */
  async forgotPassword({ email }) {
    // Sin `await`: si la respuesta esperara a la búsqueda o al envío, lo que tarda diría qué correos existen.
    // El registro no lleva el mensaje del error: puede traer el correo o el código.
    this._sendRecoveryCode(email).catch((err) => {
      console.error('[RECOVERY_CODE_FAILED]', err?.code || err?.name || 'unknown');
    });
    return { message: 'Si el correo está registrado, recibirás un código para restablecer la contraseña' };
  }

  async _sendRecoveryCode(email) {
    // Igual que el login: el correo no dice de qué empresa es hasta resolverlo.
    const identidad = await this._identidadPorCorreo(email);
    if (!identidad) return;
    const usuario = await conEmpresa(identidad.empresa_id, () => prisma.usuarios.findFirst({
      where: { id: identidad.usuario_id },
      select: { id: true, status: true, personas: { select: { nombres: true } } },
    }));
    if (!usuario || usuario.status === 'inactive') return;

    const codigo = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const expira = new Date(Date.now() + CODIGO_VIGENCIA_MIN * 60 * 1000);

    const codigoHash = await bcrypt.hash(codigo, 10);
    const created = await conEmpresa(identidad.empresa_id, () => prisma.transaccion(async (tx) => {
      // Se bloquea al usuario para que dos peticiones a la vez no pasen el tope ni dejen dos códigos vivos (spec 077).
      // El recuento va en otra sentencia, que así ya ve lo que confirmó la petición anterior.
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuario.id} FOR UPDATE`;
      // Con `NOW()`, como se rellena `creado_at`, que no lleva zona: una fecha de JS podría desplazarse.
      const [recent] = await tx.$queryRaw`
        SELECT COUNT(*)::int AS total,
               BOOL_OR(creado_at > NOW() - make_interval(secs => ${limits.RECOVERY_CODE_COOLDOWN_SECONDS}::int)) AS cooling
          FROM codigos_recuperacion
         WHERE usuario_id = ${usuario.id}
           AND creado_at > NOW() - make_interval(hours => ${limits.RECOVERY_CODES_WINDOW_HOURS}::int)`;
      if (recent.cooling || recent.total >= limits.RECOVERY_CODES_MAX) return false;
      // Un solo código vivo por usuario.
      await tx.$executeRaw`UPDATE codigos_recuperacion
                              SET usado_at = NOW()
                            WHERE usuario_id = ${usuario.id} AND usado_at IS NULL`;
      await tx.$executeRaw`INSERT INTO codigos_recuperacion (id, usuario_id, codigo_hash, expires_at)
                           VALUES (${crypto.randomUUID()}, ${usuario.id}, ${codigoHash}, ${expira})`;
      return true;
    }));
    if (!created) return;

    // El envío va DENTRO del contexto de la empresa, no fuera: es de ahí de donde
    // `sendEmail` saca el remitente. Fuera, el correo saldría con la marca por
    // defecto y quien lo recibe no reconocería de quién es.
    const envio = await conEmpresa(identidad.empresa_id, async () => {
      const { nombre: agencia } = await emailService.marcaDeCorreo();
      return emailService.sendEmail({
        to: email,
        // El código va solo en el cuerpo: el asunto se ve en notificaciones y registros de correo.
        subject: `${agencia} · tu código para restablecer la contraseña`,
        html: resetCodeEmailHtml({ agency: agencia, firstName: usuario.personas?.nombres || '', code: codigo, minutes: CODIGO_VIGENCIA_MIN }),
      });
    });
    // `sendEmail` no lanza, devuelve { success }. Si el correo falla se anota
    // en el log del servidor; la respuesta al cliente ya salió.
    if (!envio.success) console.error('[RECOVERY_EMAIL_FAILED]', 'usuario', usuario.id);
  }

  /**
   * Busca el código vivo de un correo y lo compara.
   *
   * Devuelve la fila o null, y cuenta el intento fallido. Sin ese contador,
   * seis cifras se adivinan a base de peticiones; con él, el código muere al
   * quinto fallo aunque siga en plazo.
   *
   * La fila se lee con `FOR UPDATE`: sin el bloqueo, varios intentos a la vez leían
   * el mismo contador y contaban como uno solo.
   */
  async _codigoValido(email, code) {
    // Sin código que comparar se compara igual con el señuelo, para no responder antes (ver `HASH_SENUELO`).
    const rechazar = async () => {
      await bcrypt.compare(code, HASH_SENUELO);
      return null;
    };
    const identidad = await this._identidadPorCorreo(email);
    if (!identidad) return rechazar();
    const usuario = await conEmpresa(identidad.empresa_id, () => prisma.usuarios.findFirst({
      where: { id: identidad.usuario_id },
      select: { id: true, status: true },
    }));
    if (!usuario || usuario.status === 'inactive') return rechazar();

    // El código vive en la empresa del usuario, así que leerlo y quemarlo va
    // dentro de su contexto. Se devuelve la empresa para que `resetPassword`
    // escriba dentro de la misma.
    return conEmpresa(identidad.empresa_id, async () => {
      return prisma.transaccion(async (tx) => {
        const [fila] = await tx.$queryRaw`
          SELECT id, codigo_hash, intentos
            FROM codigos_recuperacion
           WHERE usuario_id = ${usuario.id}
             AND usado_at IS NULL
             AND expires_at > NOW()
           ORDER BY creado_at DESC
           LIMIT 1
             FOR UPDATE`;
        if (!fila) return rechazar();
  
        if (await bcrypt.compare(code, fila.codigo_hash)) {
          return { usuarioId: usuario.id, codigoId: fila.id, empresaId: identidad.empresa_id };
        }
  
        const intentos = Number(fila.intentos) + 1;
        // Al llegar al tope el código se marca usado: quemarlo es más seguro que
        // dejarlo en plazo con un contador alto.
        await tx.$executeRaw`
          UPDATE codigos_recuperacion
             SET intentos = ${intentos},
                 usado_at = CASE WHEN ${intentos} >= ${CODIGO_MAX_INTENTOS} THEN NOW() ELSE usado_at END
           WHERE id = ${fila.id}`;
        return null;
      });
    });
  }

  /**
   * Paso 2: comprueba el código sin gastarlo.
   *
   * No lo marca usado porque el paso 3 lo necesita: la pantalla verifica
   * primero y pide la contraseña nueva después. Devolvía "Código verificado"
   * a cualquier cosa, incluso a un cuerpo vacío.
   */
  async verifyCode({ email, code }) {
    const valido = await this._codigoValido(email, code);
    if (!valido) throw new BadRequestError('El código no es válido o ha caducado');
    return { message: 'Código verificado' };
  }

  /**
   * Paso 3: cambia la contraseña y cierra todas las sesiones.
   *
   * Devolvía "Contraseña actualizada" sin tocar nada, así que la recuperación
   * terminaba con un mensaje de éxito y la contraseña vieja intacta.
   *
   * Al cambiarla se borran las sesiones del usuario: si alguien había entrado
   * con la contraseña anterior, su token deja de valer. Es lo que espera quien
   * restablece la contraseña precisamente porque cree que se la han robado.
   */
  async resetPassword({ email, code, password }) {
    const valido = await this._codigoValido(email, code);
    if (!valido) throw new BadRequestError('El código no es válido o ha caducado');

    const password_hash = await bcrypt.hash(password, 10);
    const usuario = await conEmpresa(valido.empresaId, () => prisma.transaccion(async (tx) => {
      // Primero se gasta el código, y solo si sigue vivo: dos cambios a la vez con el mismo código pasan los
      // dos la comprobación de arriba, y aquí solo uno lo encuentra sin usar.
      const gastados = await tx.$executeRaw`UPDATE codigos_recuperacion SET usado_at = NOW() WHERE id = ${valido.codigoId} AND usado_at IS NULL`;
      if (!gastados) throw new BadRequestError('El código no es válido o ha caducado');
      const fila = await tx.usuarios.update({
        where: { id: valido.usuarioId },
        data: { password_hash },
        select: { id: true, email: true, personas: { select: { nombres: true } } },
      });
      await tx.sesiones.deleteMany({ where: { usuario_id: valido.usuarioId } });
      return fila;
    }));
    olvidarUsuario(valido.usuarioId);
    // Se espera para que pueda entrar ya; si falla, el cambio está confirmado y la espera termina sola.
    await clearAccount(usuario.email).catch((err) => console.error('[AUTH_THROTTLE_CLEAR_FAILED]', err.code || err.name));
    // Sin `await`: el cambio ya está confirmado y el correo no debe demorarlo ni hacerlo fallar.
    conEmpresa(valido.empresaId, () => sendPasswordChangedNotice(usuario)).catch((err) => {
      console.error('[PASSWORD_NOTICE_FAILED]', 'usuario', valido.usuarioId, err?.code || err?.name || 'unknown');
    });

    return { message: 'Contraseña actualizada. Ya puedes entrar con ella' };
  }

  async me(userId) {
    const usuario = await prisma.usuarios.findUnique({
      where: { id: userId },
      include: {
        personas: { include: { tipos_documento: true } },
        roles: ROLE_NAME_ONLY,
      }
    });

    if (!usuario) throw new NotFoundError('Usuario no encontrado');

    return {
      user: {
        id: usuario.id,
        email: usuario.email,
        role: usuario.roles.nombre,
        firstName: usuario.personas.nombres,
        lastName: usuario.personas.apellidos,
        name: `${usuario.personas.nombres} ${usuario.personas.apellidos}`,
        docType: usuario.personas.tipos_documento?.abreviatura || null,
        docNumber: usuario.personas.documento,
        phone: usuario.personas.telefono,
        status: usuario.status,
        avatar: usuario.personas.avatar_url,
        birth_date: storedDay(usuario.personas.birth_date)
      }
    };
  }

  /**
   * La agencia en la que se está trabajando.
   *
   * Se lee aparte de `me` porque no son la misma empresa al suplantar: la ficha
   * del usuario vive en su empresa de origen y esta es la visitada. Quien llama
   * la invoca en el contexto de la petición, que ya es el de la empresa activa.
   */
  async empresaActiva(empresaId) {
    if (empresaId == null) return null;
    return prisma.empresas.findFirst({ where: { id: empresaId }, select: { slug: true, nombre: true } });
  }
}

module.exports = new AuthService();
