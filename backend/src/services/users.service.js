const { welcomeEmailHtml, passwordChangedEmailHtml } = require('../utils/emailTemplates');
const { storedDay, momentFields } = require('../utils/fechas');
const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const { empresaActual } = require('../config/tenant');
const { AppError, NotFoundError, BadRequestError, ForbiddenError } = require('../errors/AppError');
const { buildMeta } = require('../utils/paginationHelper');
const emailService = require('../utils/emailService');
const { olvidarUsuario } = require('../middleware/authCache');
const { formatName } = require('../utils/stringUtils');
const { validarDocumento } = require('../utils/tipoDocumento');
const { reutilizarPersona } = require('./personaCompartida');
const { soloLoPedido } = require('../utils/respuestaMinima');

// Qué devuelve crear o editar un usuario por cada campo que llegó (spec 034). `password` no está:
// nunca vuelve. `getUserById` llama `birthDate` a lo que aquí es `birth_date`; se piden los dos.
const CAMPOS_DE_RESPUESTA = {
  name: ['name'], firstName: ['firstName', 'name'], lastName: ['lastName', 'name'],
  email: ['email'], role: ['role'], phone: ['phone'],
  docTypeId: ['docTypeId', 'docType'], docType: ['docTypeId', 'docType'], docNumber: ['docNumber'],
  birthDate: ['birth_date', 'birthDate'], birth_date: ['birth_date', 'birthDate'],
  avatar: ['avatar'], status: ['status'],
};

const esSuperadmin = (solicitante) => solicitante?.role === 'superadmin';

/** El rol `superadmin` solo lo reparte otro superadministrador: existe como fila en la agencia donde vive el suyo. */
/**
 * El correo de una cuenta es único entre las vivas de TODAS las agencias: es el inicio de sesión
 * (`usuarios_email_key`, parcial). El formulario solo puede revisar los de su agencia, y la RLS tampoco
 * deja ver los de otra; la función del login (`app_identidad_por_correo`, SECURITY DEFINER) sí. Se
 * comprueba antes de tocar nada: el choque en la base llega como un P2002 sin el campo (el índice es
 * parcial, Prisma no lo nombra), y al crear ya se habría guardado la persona sin usuario.
 */
async function comprobarCorreoLibre(email, idPropio = null) {
  if (!email) return;
  const filas = await prisma.$queryRaw`SELECT usuario_id FROM app_identidad_por_correo(${email})`;
  if (filas.some((f) => f.usuario_id !== idPropio)) {
    const message = 'Este correo ya lo usa otra cuenta';
    throw new BadRequestError(message, 'DUPLICATE_EMAIL', [{ field: 'email', message }]);
  }
}

/** Un rol que no existe: con su campo, para que el formulario lo pinte junto al selector. */
const rolNoValido = () => new BadRequestError('Rol no válido', 'INVALID_ROLE', [{ field: 'role', message: 'Rol no válido' }]);

function comprobarRolAsignable(rol, solicitante) {
  if (rol === 'superadmin' && !esSuperadmin(solicitante)) {
    throw new ForbiddenError('Solo un superadministrador puede asignar ese rol');
  }
}

/**
 * Lo que nadie puede cambiarle a una cuenta más alta o igual que la suya.
 *
 * A otro admin no se le toca la contraseña, pero tampoco el correo (con él bastaría "olvidé mi contraseña")
 * ni el rol (bajarlo a asesor y resetearlo después). El formulario reenvía todos los campos en cada guardado:
 * se compara con lo guardado, no se rechaza porque el campo venga. Un admin bloqueado tiene "olvidé mi
 * contraseña", o el superadministrador entrando a la agencia.
 */
function comprobarEdicion(usuario, data, solicitante) {
  if (esSuperadmin(solicitante)) return;
  if (usuario.roles.nombre === 'superadmin') {
    throw new ForbiddenError('Solo otro superadministrador puede editar esta cuenta');
  }
  comprobarRolAsignable(data.role, solicitante);
  if (usuario.roles.nombre !== 'admin' || usuario.id === solicitante?.id) return;
  // `data.email` ya viene en minúsculas (schema): una cuenta antigua guardada con mayúsculas no cuenta como cambio.
  const cambiaCorreo = data.email && data.email !== usuario.email.toLowerCase();
  const cambiaRol = data.role && data.role !== 'admin';
  if (data.password || cambiaCorreo || cambiaRol) {
    throw new ForbiddenError('Solo el superadministrador puede cambiar la contraseña, el correo o el rol de otro administrador');
  }
}

class UsersService {
  async listUsers({ pagination, search, role, status }) {
    const { page, perPage, skip } = pagination;

    // UN solo `where`, compartido por el count y por las filas.
    //
    // Antes esto era SQL crudo que INTERPOLABA los valores en el texto de la
    // consulta y los escapaba a mano con `replace(/'/g, "''")`. El README lo
    // prohíbe expresamente ("Nunca interpolar valores en SQL"): el escapado
    // artesanal es exactamente lo que se acaba haciendo mal. Con el API de
    // objetos la parametrización es por construcción, no por disciplina.
    // `usuarios.deleted_at` además de la persona: cuando la persona es también
    // cliente o comisionista sigue viva aunque el usuario se dé de baja, y sin
    // esta condición el usuario dado de baja reaparecía en el listado.
    const where = { deleted_at: null, personas: { deleted_at: null } };

    if (search) {
      const como = { contains: search, mode: 'insensitive' };
      where.OR = [
        { personas: { nombres: como } },
        { personas: { apellidos: como } },
        { email: como },
      ];
      // Y por el número de la agencia, que es el que se ve en la lista.
      if (/^\d+$/.test(search.trim())) where.OR.push({ numero: parseInt(search.trim(), 10) });
    }
    if (role) where.roles = { nombre: role };
    if (status) where.status = status;

    const [total, filas] = await Promise.all([
      prisma.usuarios.count({ where }),
      prisma.usuarios.findMany({
        where,
        skip,
        take: perPage,
        orderBy: { id: 'desc' },
        relationLoadStrategy: 'join',
        select: {
          id: true,
          numero: true,
          email: true,
          status: true,
          ultimo_login: true,
          empresa_id: true,
          personas: {
            select: {
              nombres: true, apellidos: true, telefono: true, documento: true,
              birth_date: true, avatar_url: true,
              tipos_documento: { select: { id: true, abreviatura: true } },
            },
          },
          roles: { select: { nombre: true } },
          empresas: { select: { nombre: true, nombre_comercial: true } },
        },
      }),
    ]);

    const data = filas.map(u => ({
      id: u.id,
      numero: u.numero,
      name: `${u.personas.nombres} ${u.personas.apellidos}`,
      firstName: u.personas.nombres,
      lastName: u.personas.apellidos,
      email: u.email,
      role: u.roles?.nombre,
      phone: u.personas.telefono,
      docTypeId: u.personas.tipos_documento?.id ?? null,
      docType: u.personas.tipos_documento?.abreviatura || null,
      docNumber: u.personas.documento,
      status: u.status,
      avatar: u.personas.avatar_url,
      birthDate: storedDay(u.personas.birth_date),
      ...momentFields('lastLogin', u.ultimo_login),
      // La agencia del usuario. Van el id y el nombre, no solo el id: quien lo
      // recibe no tiene forma de traducirlo —`/companies/:id` es solo del
      // superadministrador— así que un id suelto sería un número y nada más.
      empresaId: u.empresa_id,
      empresaNombre: u.empresas?.nombre_comercial || u.empresas?.nombre || null,
    }));

    return {
      data,
      meta: buildMeta(total, page, perPage),
    };
  }

  async getUserById(id) {
    // Además del usuario, el resumen de sus ventas como asesor: cuántas y
    // cuánto suman. El listado se pide aparte con GET /sales?asesorId=:id,
    // paginado, en vez de traerse todas para sumarlas en el navegador.
    const [usuario, resumenVentas] = await Promise.all([
      // `findFirst` con la persona vigente: un usuario dado de baja seguía
      // siendo legible por su id aunque no apareciera en el listado.
      prisma.usuarios.findFirst({
        where: { id, deleted_at: null, personas: { deleted_at: null } },
        include: {
          personas: { include: { tipos_documento: true } },
          roles: true,
          empresas: true,
        }
      }),
      prisma.ventas.aggregate({
        // `deleted_at: null`: sin él el resumen contaba las ventas eliminadas,
        // así que el detalle del usuario decía "10 ventas" mientras su propia
        // tabla listaba 5. Los agregados de clientes y responsables ya lo
        // filtraban; este se había quedado atrás.
        where: { usuario_id: id, deleted_at: null, status: { not: 'anulado' } },
        _count: { _all: true },
        _sum: { monto_total: true }
      })
    ]);

    if (!usuario) {
      throw new NotFoundError('Usuario no encontrado');
    }

    return {
      salesCount: resumenVentas._count._all,
      salesTotal: resumenVentas._sum.monto_total || 0,
      id: usuario.id,
      numero: usuario.numero,
      name: `${usuario.personas.nombres} ${usuario.personas.apellidos}`,
      firstName: usuario.personas.nombres,
      lastName: usuario.personas.apellidos,
      email: usuario.email,
      role: usuario.roles.nombre,
      phone: usuario.personas.telefono,
      docTypeId: usuario.personas.tipos_documento?.id ?? null,
      docType: usuario.personas.tipos_documento?.abreviatura || null,
      docNumber: usuario.personas.documento,
      status: usuario.status,
      avatar: usuario.personas.avatar_url,
      birthDate: storedDay(usuario.personas.birth_date),
      ...momentFields('lastLogin', usuario.ultimo_login),
      empresaId: usuario.empresa_id,
      empresaNombre: usuario.empresas?.nombre_comercial || usuario.empresas?.nombre || null,
    };
  }

  /**
   * Vuelve a poner en servicio a un usuario que se había dado de baja.
   *
   * Es lo que ocurre al "crear" un usuario cuya persona ya existía como usuario
   * inhabilitado. No es un alta nueva: mantiene el mismo id, así que sus ventas
   * y los clientes que creó siguen apuntando a él.
   */
  async reactivarUsuario(id, data, { password_hash, tipo_documento_id }) {
    const existente = await prisma.usuarios.findUnique({
      where: { id },
      select: { persona_id: true },
    });
    if (!existente) throw new NotFoundError('Usuario no encontrado');

    const rol = data.role
      ? await prisma.roles.findFirst({ where: { nombre: data.role } })
      : null;

    await prisma.transaccion(async (tx) => {
      if (data.status !== 'inactive') await this._comprobarLimiteDeUsuarios(tx);
      await tx.personas.update({
        where: { id: existente.persona_id },
        data: {
          deleted_at: null,
          status: 'active',
          ...(data.firstName ? { nombres: data.firstName } : {}),
          ...(data.lastName ? { apellidos: data.lastName } : {}),
          ...(data.email ? { email: data.email } : {}),
          ...(data.phone ? { telefono: data.phone } : {}),
          ...(tipo_documento_id ? { tipo_documento_id } : {}),
        },
      });
      await tx.usuarios.update({
        where: { id },
        data: {
          status: data.status === 'inactive' ? 'inactive' : 'active',
          ...(rol ? { rol_id: rol.id } : {}),
          ...(password_hash ? { password_hash } : {}),
        },
      });
    });

    // Lo mismo que un alta nueva (spec 034): el id, el número y lo que se mandó.
    const ficha = await this.getUserById(id);
    return { ...soloLoPedido(ficha, data, CAMPOS_DE_RESPUESTA), numero: ficha.numero };
  }

  /**
   * Licenciamiento (spec 029): el tope de usuarios activos que puede tener la agencia según su
   * plan. `limite_usuarios` nulo es sin límite (plan Deluxe). Un usuario inactivo o dado de baja
   * no cuenta, así que liberar uno vuelve a dejar el cupo libre en el acto, sin que nadie tenga
   * que "liberar" nada a mano. Se comprueba en todo lo que deja a alguien activo: crear, revivir
   * a uno dado de baja (`reactivarUsuario`) y reactivar a uno inactivo (`updateUser`).
   *
   * Con `tx`, dentro de la transacción que escribe: el `FOR UPDATE` sobre la fila de la agencia
   * pone en fila a dos altas simultáneas, y la segunda cuenta ya con la primera. Sin el bloqueo,
   * las dos veían el mismo cupo libre y entraban las dos.
   */
  async _comprobarLimiteDeUsuarios(tx = prisma) {
    const [empresa] = await tx.$queryRaw`
      SELECT limite_usuarios, nombre_plan FROM empresas
      WHERE id = ${empresaActual()} AND deleted_at IS NULL
      FOR UPDATE`;
    if (!empresa || empresa.limite_usuarios == null) return;
    const activos = await tx.usuarios.count({ where: { status: 'active', deleted_at: null } });
    if (activos >= empresa.limite_usuarios) {
      const plan = empresa.nombre_plan || 'tu plan actual';
      throw new AppError(
        `Llegaste al límite de usuarios de ${plan}: permite hasta ${empresa.limite_usuarios} usuario(s) activos, y ya los tienes todos en uso. `
        + 'Si necesitas más licencias, escríbenos por WhatsApp al 301 231 6848 y te ayudamos a ampliar tu plan.',
        422, 'VALIDATION_ERROR',
      );
    }
  }

  async createUser(data, solicitante) {
    comprobarRolAsignable(data.role, solicitante);
    // Antes de tocar la persona: un choque después la dejaba guardada sin usuario.
    await comprobarCorreoLibre(data.email);
    const roles = await prisma.roles.findFirst({ where: { nombre: data.role } });
    if (!roles) throw rolNoValido();
    // Un alta inactiva no ocupa cupo. Esta primera comprobación corta antes de tocar la persona
    // (que `reutilizarPersona` puede actualizar); la que vale es la de la transacción del final.
    const activa = (data.status || 'active') === 'active';
    if (activa) await this._comprobarLimiteDeUsuarios();
    const password_hash = await bcrypt.hash(data.password, 12);

    const tipo = await validarDocumento(data);
    const tipo_documento_id = tipo ? tipo.id : null;

    if (data.docNumber) {
      // Solo bloquear si el usuario existente NO fue eliminado lógicamente
      const existingUser = await prisma.usuarios.findFirst({
        where: { personas: { documento: data.docNumber } },
        include: { personas: true }
      });
      if (existingUser && !existingUser.personas.deleted_at) {
        throw new BadRequestError('Este número de documento ya está registrado como usuario activo', 'DUPLICATE_DOCUMENT',
          [{ field: 'docNumber', message: 'Este número de documento ya está registrado como usuario activo' }]);
      }
        // Si la persona quedó como usuario dado de baja, se REVIVE esa fila en
        // vez de crear otra. `usuarios.persona_id` es `@unique`, así que crear
        // una nueva fallaba con un 409 sobre `persona_id` —un mensaje que no
        // decía nada útil—. Reactivar además conserva el historial: sus ventas
        // y los clientes que creó siguen teniendo autor.
        if (existingUser) {
          return this.reactivarUsuario(existingUser.id, data, { password_hash, tipo_documento_id });
        }
    }

    let { persona, aviso } = await reutilizarPersona(prisma, data.docNumber, {
      nombres: formatName(data.firstName || data.name?.split(' ')[0]),
      apellidos: formatName(data.lastName || data.name?.split(' ').slice(1).join(' ')),
      tipo_documento_id, email: data.email, telefono: data.phone,
      birth_date: data.birthDate ? new Date(data.birthDate) : null,
      avatar_url: data.avatar, status: data.status,
    });

    if (!persona) {
      persona = await prisma.personas.create({
        data: {
          nombres: formatName(data.firstName || data.name?.split(' ')[0] || ''),
          apellidos: formatName(data.lastName || data.name?.split(' ').slice(1).join(' ') || ''),
          tipo_documento_id,
          documento: data.docNumber || null,
          email: data.email,
          telefono: data.phone,
          birth_date: data.birthDate ? new Date(data.birthDate) : null,
          avatar_url: data.avatar || null,
          status: data.status || 'active'
        }
      });
    }

    const usuario = await prisma.transaccion(async (tx) => {
      if (activa) await this._comprobarLimiteDeUsuarios(tx);
      return tx.usuarios.create({
        data: {
          persona_id: persona.id,
          email: data.email,
          password_hash,
          rol_id: roles.id,
          status: data.status || 'active'
        },
        include: { personas: { include: { tipos_documento: true } }, roles: true }
      });
    });

    try {
      // El nombre es el de la agencia en la que se está creando el usuario: quien
      // recibe el correo trabaja para ella, no para el software que hay debajo.
      const { nombre: agencia } = await emailService.marcaDeCorreo();
      await emailService.sendEmail({
        to: data.email,
        subject: `Tu cuenta de ${agencia} ya está creada`,
        html: welcomeEmailHtml({ agency: agencia, firstName: persona.nombres, email: data.email })
      });
    } catch (emailErr) {
      console.error('[WELCOME_EMAIL_FAILED]', emailErr.message);
    }

    const ficha = {
      id: usuario.id,
      numero: usuario.numero,
      name: `${usuario.personas.nombres} ${usuario.personas.apellidos}`,
      firstName: usuario.personas.nombres,
      lastName: usuario.personas.apellidos,
      email: usuario.email,
      role: usuario.roles.nombre,
      phone: usuario.personas.telefono,
      docTypeId: usuario.personas.tipos_documento?.id ?? null,
      docType: usuario.personas.tipos_documento?.abreviatura || null,
      docNumber: usuario.personas.documento,
      status: usuario.status,
      birth_date: storedDay(usuario.personas.birth_date),
      avatar: usuario.personas.avatar_url,
    };
    return { ...soloLoPedido(ficha, data, CAMPOS_DE_RESPUESTA), numero: ficha.numero, aviso };
  }

  async updateUser(id, data, solicitante) {
    const usuario = await prisma.usuarios.findFirst({
      where: { id, personas: { deleted_at: null } },
      include: { personas: true, roles: true },
    });
    if (!usuario) {
      throw new NotFoundError('Usuario no encontrado');
    }
    comprobarEdicion(usuario, data, solicitante);
    if (data.email && data.email !== usuario.email.toLowerCase()) await comprobarCorreoLibre(data.email, id);
    // Quitarle el rol o desactivar al último superadministrador activo deja la aplicación sin quien
    // gestione agencias y permisos, igual que darlo de baja (`removeUser`).
    const stopsBeingSuperadmin = usuario.roles.nombre === 'superadmin' && usuario.status === 'active'
      && ((data.role && data.role !== 'superadmin') || data.status === 'inactive');

    const reseteoAjeno = Boolean(data.password) && usuario.id !== solicitante?.id;
    if (data.password) {
      data.password_hash = await bcrypt.hash(data.password, 12);
      delete data.password;
    }

    const personaUpdate = {};
    if (data.firstName) personaUpdate.nombres = formatName(data.firstName);
    if (data.lastName) personaUpdate.apellidos = formatName(data.lastName);
    if (data.phone !== undefined) personaUpdate.telefono = data.phone;

    // La comprobación de documento duplicado va dentro de la transacción, tras el control de cupo.
    if (data.docNumber !== undefined) personaUpdate.documento = data.docNumber;

    // `null` borra la fecha (el formulario la dejó vacía, spec 046); sin el campo, no se toca.
    if (data.birthDate !== undefined) personaUpdate.birth_date = data.birthDate ? new Date(data.birthDate) : null;
    if (data.avatar !== undefined) personaUpdate.avatar_url = data.avatar;
    if (data.email) personaUpdate.email = data.email;

    const tipo = await validarDocumento(data);
    if (tipo) personaUpdate.tipo_documento_id = tipo.id;

    if (Object.keys(personaUpdate).length > 0) personaUpdate.updated_at = new Date();

    const updateData = {};
    if (data.email) updateData.email = data.email;
    if (data.password_hash) updateData.password_hash = data.password_hash;
    if (data.role) {
      const roles = await prisma.roles.findFirst({ where: { nombre: data.role } });
      if (!roles) throw rolNoValido();
      updateData.rol_id = roles.id;
    }
    if (data.status) updateData.status = data.status;

    // Cambiar la contraseña o inhabilitar a alguien tiene que cortarle las
    // sesiones abiertas. Antes no: el token seguía valiendo su plazo entero,
    // así que ni una cosa ni la otra surtían efecto hasta que caducara.
    const cortaSesiones = Boolean(updateData.password_hash) || updateData.status === 'inactive';

    // Reactivar a un inactivo ocupa un cupo del plan (spec 029): sin esto, inactivar a uno, dar de
    // alta a otro y reactivar al primero dejaba la agencia por encima del límite.
    const reactiva = updateData.status === 'active' && usuario.status !== 'active';
    const updated = await prisma.transaccion(async (tx) => {
      if (stopsBeingSuperadmin) {
        await this._ensureAnotherActiveSuperadmin(tx, id, 'Es el único superadministrador activo. Asigna ese rol a otro usuario antes de quitárselo o desactivarlo.');
      }
      if (reactiva) await this._comprobarLimiteDeUsuarios(tx);
      if (data.docNumber) {
        const existingDoc = await tx.personas.findFirst({ where: { documento: data.docNumber } });
        if (existingDoc && existingDoc.id !== usuario.persona_id) {
          throw new BadRequestError('Este número de documento ya está asignado a otra persona en el sistema', 'DUPLICATE_DOCUMENT',
            [{ field: 'docNumber', message: 'Este número de documento ya está asignado a otra persona en el sistema' }]);
        }
      }
      if (Object.keys(personaUpdate).length > 0) {
        await tx.personas.update({ where: { id: usuario.persona_id }, data: personaUpdate });
      }
      const fila = await tx.usuarios.update({
        where: { id },
        data: updateData,
        include: { personas: { include: { tipos_documento: true } }, roles: true }
      });
      if (cortaSesiones) await tx.sesiones.deleteMany({ where: { usuario_id: id } });
      // A nombre del afectado, no de quien lo hizo: suplantando, ese no pertenece a esta agencia y la
      // clave ajena compuesta lo rechazaría. Quién fue queda en la descripción.
      if (reseteoAjeno) {
        await tx.logs_usuarios.create({
          data: {
            usuario_id: id, accion: 'cambio_contrasena', modulo: 'users',
            descripcion: `Contraseña cambiada por ${solicitante?.email ?? 'desconocido'}${solicitante?.suplantando ? ' (soporte, suplantando la agencia)' : ''}`,
          },
        });
      }
      return fila;
    });
    // El rol nuevo vale desde su siguiente petición, sin esperar a que caduque la caché (spec 039, H2).
    const cambiaRol = updateData.rol_id !== undefined && updateData.rol_id !== usuario.rol_id;
    if (cortaSesiones || cambiaRol) olvidarUsuario(id);
    if (reseteoAjeno) await this._avisarCambioDeContrasena(updated);

    // Solo lo editado (spec 034); la contraseña no está en el mapa y no vuelve nunca.
    return soloLoPedido({
      id: updated.id,
      name: `${updated.personas.nombres} ${updated.personas.apellidos}`,
      firstName: updated.personas.nombres,
      lastName: updated.personas.apellidos,
      email: updated.email,
      role: updated.roles.nombre,
      phone: updated.personas.telefono,
      docTypeId: updated.personas.tipos_documento?.id ?? null,
      docType: updated.personas.tipos_documento?.abreviatura || null,
      docNumber: updated.personas.documento,
      status: updated.status,
      birth_date: storedDay(updated.personas.birth_date),
      avatar: updated.personas.avatar_url,
    }, data, CAMPOS_DE_RESPUESTA);
  }

  /**
   * Dar de baja a un usuario.
   *
   * Se borra de verdad cuando NO tiene historial, y se inhabilita cuando lo
   * tiene. Antes siempre se inhabilitaba dejando la fila de `usuarios`, y como
   * `persona_id` es `@unique`, volver a dar de alta a la misma persona fallaba
   * para siempre con un 409 sobre `persona_id`: se borraba a alguien y no se
   * podía volver a añadir. `createUser` ya intentaba permitirlo —comprueba si
   * la persona está borrada— pero chocaba con esa fila que nadie retiraba.
   *
   * El historial que impide el borrado real son las ventas que registró, los
   * clientes que creó y los paquetes que armó: son de otra gente y tienen que
   * seguir sabiendo quién las hizo. Las sesiones y el registro de accesos son
   * suyos y se van con él.
   */
  /** Quien no lo hizo tiene que enterarse. `sendEmail` no lanza: un correo que falla no deshace el cambio. */
  async _avisarCambioDeContrasena(usuario) {
    const { nombre: agencia } = await emailService.marcaDeCorreo();
    const envio = await emailService.sendEmail({
      to: usuario.email,
      subject: `${agencia} · se cambió la contraseña de tu cuenta`,
      html: passwordChangedEmailHtml({ agency: agencia, firstName: usuario.personas?.nombres || '' }),
    });
    if (!envio.success) console.error('[PASSWORD_NOTICE_FAILED]', 'usuario', usuario.id);
  }

  /**
   * Que quede otro superadministrador activo además de `id`. Es el único rol que reescribe permisos y
   * gestiona agencias: perder el último no tiene vuelta desde la interfaz.
   *
   * Va dentro de la transacción que escribe, tras bloquear la fila de la agencia (el mismo bloqueo que el
   * cupo de usuarios): sin él, dos superadministradores que se desactivan a la vez contaban cada uno al
   * otro como el que quedaba, y no quedaba ninguno.
   */
  async _ensureAnotherActiveSuperadmin(tx, id, message) {
    await tx.$queryRaw`SELECT id FROM empresas WHERE id = ${empresaActual()} FOR UPDATE`;
    const others = await tx.usuarios.count({
      where: {
        id: { not: id },
        status: 'active',
        roles: { nombre: 'superadmin' },
        personas: { deleted_at: null },
      },
    });
    if (others === 0) throw new BadRequestError(message);
  }

  async removeUser(id, { requestedBy, requestedRole } = {}) {
    const usuario = await prisma.usuarios.findFirst({
      where: { id, personas: { deleted_at: null } },
      include: { personas: true, roles: true },
    });
    if (!usuario) {
      throw new NotFoundError('Usuario no encontrado');
    }
    if (usuario.roles.nombre === 'superadmin' && requestedRole !== 'superadmin') {
      throw new ForbiddenError('Solo otro superadministrador puede dar de baja esta cuenta');
    }

    // Nadie se borra a sí mismo: quedaría con una sesión abierta sobre una
    // cuenta inhabilitada, y si además es el único superadministrador se cierra
    // la puerta desde dentro.
    if (requestedBy && Number(requestedBy) === Number(id)) {
      throw new BadRequestError('No puedes dar de baja tu propia cuenta');
    }

    // Y no puede quedar la aplicación sin superadministrador: es el único rol
    // que puede reescribir los permisos, así que perderlo no tiene vuelta
    // desde la interfaz.
    const ensureSuperadminRemains = (tx) => usuario.roles.nombre === 'superadmin'
      && this._ensureAnotherActiveSuperadmin(tx, id, 'Es el único superadministrador activo. Asigna ese rol a otro usuario antes de darlo de baja.');

    const [ventas, clientesCreados, paquetesCreados] = await Promise.all([
      prisma.ventas.count({ where: { usuario_id: id } }),
      prisma.clientes.count({ where: { creado_por_id: id } }),
      prisma.paquetes.count({ where: { creado_por_id: id } }),
    ]);
    const conHistorial = ventas + clientesCreados + paquetesCreados > 0;

    // La persona puede ser además cliente o comisionista: en ese caso sigue
    // viva aunque el usuario se vaya.
    const personaCompartida = Boolean(
      await prisma.clientes.findFirst({ where: { persona_id: usuario.persona_id } })
      || await prisma.comisionistas.findFirst({ where: { persona_id: usuario.persona_id } })
    );

    if (conHistorial) {
      await prisma.transaccion(async (tx) => {
        await ensureSuperadminRemains(tx);
        await tx.usuarios.update({ where: { id }, data: { status: 'inactive' } });
        // Inhabilitar sin cerrar la sesión abierta no inhabilita nada: el token
        // ya emitido seguía valiendo hasta caducar.
        await tx.sesiones.deleteMany({ where: { usuario_id: id } });
        if (!personaCompartida) {
          await tx.personas.update({
            where: { id: usuario.persona_id },
            data: { deleted_at: new Date(), status: 'inactive' },
          });
        }
      });
      olvidarUsuario(id);
      return {
        message: 'Usuario inhabilitado',
        deleted: false,
        reason: 'Tiene historial en el sistema, así que se conserva para no dejar sus registros sin autor.',
        history: { sales: ventas, clients: clientesCreados, packages: paquetesCreados },
      };
    }

    // Sin historial tampoco se borra la fila.
    //
    // Borrarla reutilizaba el número: entraba otro usuario y volvía a ser el
    // #0004, y las liquidaciones y los registros de actividad viejos pasaban a
    // señalar a dos personas distintas. La fila se queda dada de baja; el
    // correo y el documento quedan libres, porque sus únicos solo se aplican
    // entre los vivos. Sus `logs_usuarios` tampoco se tiran: eran la traza de
    // lo que hizo mientras estuvo.
    await prisma.transaccion(async (tx) => {
      await ensureSuperadminRemains(tx);
      await tx.sesiones.deleteMany({ where: { usuario_id: id } });
      await tx.usuarios.update({
        where: { id },
        data: { deleted_at: new Date(), status: 'inactive' },
      });
      if (!personaCompartida) {
        await tx.personas.update({
          where: { id: usuario.persona_id },
          data: { deleted_at: new Date(), status: 'inactive' },
        });
      }
    });
    olvidarUsuario(id);

    return { message: 'Usuario eliminado', deleted: true };
  }
}

module.exports = new UsersService();
