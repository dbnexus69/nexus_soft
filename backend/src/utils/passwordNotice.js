const emailService = require('./emailService');
const { passwordChangedEmailHtml } = require('./emailTemplates');

/** Quien no lo hizo tiene que enterarse. Va dentro de la empresa del usuario: de ahí sale el remitente. */
async function sendPasswordChangedNotice(user) {
  const { nombre: agencia } = await emailService.marcaDeCorreo();
  // `sendEmail` no lanza: un correo que falla no deshace el cambio.
  const envio = await emailService.sendEmail({
    to: user.email,
    subject: `${agencia} · se cambió la contraseña de tu cuenta`,
    html: passwordChangedEmailHtml({ agency: agencia, firstName: user.personas?.nombres || '' }),
  });
  if (!envio.success) console.error('[PASSWORD_NOTICE_FAILED]', 'usuario', user.id);
}

module.exports = { sendPasswordChangedNotice };
