/** Plantillas de correo puras; los datos se escapan al entrar al HTML (spec 044). */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function voucherEmailHtml({ agency, clientName }) {
  return `<p>Hola <strong>${escapeHtml(clientName)}</strong>,</p><p>Adjunto encontrarás el voucher de tu reserva.</p><p>${escapeHtml(agency)}</p>`;
}

function quoteEmailHtml({ agency, clientName }) {
  return `<p>Hola <strong>${escapeHtml(clientName)}</strong>,</p><p>Adjunto encontrarás tu cotización.</p><p>${escapeHtml(agency)}</p>`;
}

function welcomeEmailHtml({ agency, firstName, email }) {
  return `
          <div style="font-family: Arial, sans-serif; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #eaeaec; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #0f172a; padding: 20px; text-align: center;">
              <h1 style="color: #ffffff; margin: 0; font-size: 24px;">Bienvenido a ${escapeHtml(agency)}</h1>
            </div>
            <div style="padding: 30px;">
              <p style="font-size: 16px;">Hola <strong>${escapeHtml(firstName)}</strong>,</p>
              <p style="font-size: 16px;">Tu cuenta ha sido creada exitosamente en nuestro sistema.</p>
              <p style="font-size: 16px;"><strong>Tu correo de acceso es:</strong></p>
              <ul style="font-size: 16px; background: #f8fafc; padding: 15px 30px; border-radius: 6px;">
                <li><strong>Correo:</strong> ${escapeHtml(email)}</li>
              </ul>
              <p style="font-size: 16px; margin-top: 20px;">Entra con este correo y la contraseña que te dio tu administrador. Si no la tienes, usa «¿Olvidaste tu contraseña?» en la pantalla de inicio de sesión para crear una.</p>
            </div>
          </div>
        `;
}

function passwordChangedEmailHtml({ agency, firstName }) {
  return `
        <p>Hola ${escapeHtml(firstName)},</p>
        <p>Se cambió la contraseña de tu cuenta en ${escapeHtml(agency)}, y las sesiones que tenías abiertas se cerraron.</p>
        <p>Si no fuiste tú ni lo esperabas, comunícate con tu agencia de inmediato.</p>`;
}

function resetCodeEmailHtml({ agency, firstName, code, minutes }) {
  return `
          <p>Hola ${escapeHtml(firstName)},</p>
          <p>Tu código para restablecer la contraseña en ${escapeHtml(agency)} es:</p>
          <p style="font-size:28px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p>
          <p>Caduca en ${escapeHtml(minutes)} minutos y solo se puede usar una vez.</p>
          <p>Si no has pedido este cambio, ignora este correo: tu contraseña sigue siendo la misma.</p>`;
}

function checkinEmailHtml({ travelerName, flight, date, time, pnr, hasAttachments }) {
  return `
        <p>Hola <strong>${escapeHtml(travelerName)}</strong>,</p>
        <p>Hemos realizado el check-in de tu vuelo:</p>
        <ul>
          ${flight ? `<li><strong>Vuelo:</strong> ${escapeHtml(flight)}</li>` : ''}
          ${date ? `<li><strong>Fecha:</strong> ${escapeHtml(date)} ${escapeHtml(time)}</li>` : ''}
          ${pnr ? `<li><strong>Reserva:</strong> ${escapeHtml(pnr)}</li>` : ''}
        </ul>
        ${hasAttachments ? '<p>Adjuntamos tus documentos de check-in.</p>' : ''}
      `;
}

module.exports = { escapeHtml, voucherEmailHtml, quoteEmailHtml, welcomeEmailHtml, passwordChangedEmailHtml, resetCodeEmailHtml, checkinEmailHtml };
