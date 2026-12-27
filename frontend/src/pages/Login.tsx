import { useState, useEffect } from 'react';
import { REQUISITOS_CONTRASENA } from '../utils/contrasena';
import { useNavigate } from 'react-router-dom';
import { Loader2, ChevronRight, Info, ArrowLeft, Check, X, Mail, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthField } from '../components/auth/AuthField';
import { forgotPassword, verifyCode, resetPassword } from '../api/auth';

const EMAIL_MAX = 180;
const RESEND_WAIT_MS = 60_000;

type Notice = { tone: 'error' | 'success' | 'info'; text: string };

const NOTICE_STYLES = {
  error: { box: 'bg-rose-50 border-rose-200 text-rose-800', Icon: X },
  success: { box: 'bg-emerald-50 border-emerald-200 text-emerald-800', Icon: Check },
  info: { box: 'bg-slate-50 border-slate-200 text-slate-700', Icon: Info },
};

function NoticeBox({ tone, text }: Notice) {
  const { box, Icon } = NOTICE_STYLES[tone];
  return (
    <div className={`mb-5 flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm ${box}`}>
      <Icon size={16} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const { login, avisoSesion, limpiarAvisoSesion } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  const [isLoading, setIsLoading] = useState(false);

  // Password Recovery States
  const [view, setView] = useState<'login' | 'forgot' | 'verify' | 'reset'>('login');
  const [resetEmail, setResetEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [notice, setNotice] = useState<Notice | null>(null);
  const [isResending, setIsResending] = useState(false);
  // Hasta cuándo no se puede volver a pedir un código, por correo.
  const [resendAt, setResendAt] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now);

  // Live Password Validation Criteria
  const passwordCriteria = REQUISITOS_CONTRASENA.map((r) => ({ label: r.etiqueta, met: r.cumple(newPassword) }));
  const allCriteriaMet = passwordCriteria.every(c => c.met);

  // El largo máximo es el del servidor (`auth.schema.js`): con uno menor, quien tiene un correo largo entraba
  // pero no podía recuperar su contraseña.
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  const isEmailValid = emailRegex.test(resetEmail) && resetEmail.length <= EMAIL_MAX;

  const emailKey = resetEmail.trim().toLowerCase();
  const waitSeconds = Math.max(0, Math.ceil(((resendAt[emailKey] ?? 0) - now) / 1000));
  const isCounting = Object.values(resendAt).some(deadline => deadline > now);

  useEffect(() => {
    if (!isCounting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isCounting]);

  const showError = (text: string) => setNotice({ tone: 'error', text });

  const goTo = (next: typeof view) => {
    setNotice(null);
    setView(next);
  };

  const sendCode = async () => {
    await forgotPassword(resetEmail);
    const sentAt = Date.now();
    setNow(sentAt);
    setResendAt(current => ({ ...current, [emailKey]: sentAt + RESEND_WAIT_MS }));
    setNotice({ tone: 'info', text: 'Si el correo está registrado, te enviamos un código. Vence en 15 minutos.' });
  };

  // Si se llegó aquí porque la sesión caducó, se dice: si no, parece un fallo.
  useEffect(() => {
    if (avisoSesion) {
      setNotice({ tone: 'info', text: avisoSesion });
      limpiarAvisoSesion();
    }
  }, [avisoSesion]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setIsLoading(true);

    const result = await login(email, password, rememberMe);
    
    setIsLoading(false);

    if (result.success) {
      navigate('/');
    } else {
      showError(result.error || 'Credenciales incorrectas. Intenta de nuevo.');
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmailValid || waitSeconds > 0) return;
    setNotice(null);
    setIsLoading(true);
    try {
      await sendCode();
      setView('verify');
    } catch (err: any) {
      showError(err?.response?.data?.error?.message || 'Error al enviar el código de recuperación.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    setNotice(null);
    setIsResending(true);
    try {
      await sendCode();
      // El código anterior deja de valer.
      setCode('');
    } catch (err: any) {
      showError(err?.response?.data?.error?.message || 'Error al enviar el código de recuperación.');
    } finally {
      setIsResending(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) return;
    setNotice(null);
    setIsLoading(true);
    try {
      await verifyCode(resetEmail, code);
      setNotice({ tone: 'success', text: 'Código verificado correctamente.' });
      setView('reset');
    } catch (err: any) {
      showError(err?.response?.data?.error?.message || 'Código incorrecto o expirado.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allCriteriaMet) return;
    setNotice(null);

    if (newPassword !== confirmPassword) {
      showError('Las contraseñas no coinciden.');
      return;
    }

    setIsLoading(true);
    try {
      await resetPassword(resetEmail, code, newPassword);
      setNotice({ tone: 'success', text: 'Contraseña restablecida con éxito.' });
      setEmail(resetEmail);
      setView('login');
      setResetEmail('');
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      showError(err?.response?.data?.error?.message || 'Error al restablecer la contraseña.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f8fafc] dark:bg-[#090b11] overflow-x-hidden font-body text-slate-800 dark:text-slate-200">
      {/* PANEL IZQUIERDO: Formularios */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12 lg:p-16 z-20">
        <div className="w-full max-w-md space-y-8">
          {/* Logo Premium */}
          <div className="flex justify-center mb-4">
            <img 
              src="/db_nexus_logo.png" 
              className="h-28 w-auto object-contain select-none dark:invert" 
              alt="DB NEXUS Logo" 
            />
          </div>

          {/* Encabezado */}
          <div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight font-heading">
              {view === 'login' && 'Bienvenido de nuevo'}
              {view === 'forgot' && 'Recuperar contraseña'}
              {view === 'verify' && 'Verificar código'}
              {view === 'reset' && 'Nueva contraseña'}
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-2">
              {view === 'login' && 'Ingresa tus credenciales para acceder a la suite.'}
              {view === 'forgot' && 'Ingresa tu correo para recibir un código de recuperación.'}
              {view === 'verify' && 'Ingresa el código de 6 dígitos que llega por correo.'}
              {view === 'reset' && 'Define y confirma tu nueva contraseña de acceso.'}
            </p>
          </div>

          <div>
          {/* Las regiones vivas están siempre en el DOM: un lector no anuncia la que nace ya con texto. */}
          <div role="alert">{notice?.tone === 'error' && <NoticeBox {...notice} />}</div>
          <div role="status">{notice && notice.tone !== 'error' && <NoticeBox {...notice} />}</div>

          {/* VISTA: LOGIN PREDETERMINADO */}
          {view === 'login' && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <AuthField
                label="Correo electrónico"
                icon={Mail}
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="usuario@nexus.com"
                disabled={isLoading}
                autoComplete="email"
              />

              <AuthField
                label="Contraseña"
                icon={Lock}
                type="password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                disabled={isLoading}
                autoComplete="current-password"
              />

              {/* Se quitó en 06716ed «para permitir sesiones indefinidas», que el servidor nunca dio: sin ella
                  todos entraban con 30 min de inactividad. Con ella, 7 días sin uso y 30 de tope. */}
              <div className="flex items-center justify-between gap-4">
                <label className="flex items-center gap-2 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={e => setRememberMe(e.target.checked)}
                    disabled={isLoading}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-primary focus:ring-2 focus:ring-primary/30"
                  />
                  <span className="text-sm text-slate-600 dark:text-slate-300 group-hover:text-primary transition-colors font-medium">
                    Recordarme
                  </span>
                </label>
                <button
                  type="button" 
                  onClick={() => { goTo('forgot'); setResetEmail(email); }}
                  disabled={isLoading}
                  className="text-xs text-primary font-bold hover:underline tracking-wide hover:text-primary-dark transition-colors"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>

              <button 
                type="submit" 
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-gradient-to-r from-primary to-accent hover:from-primary-dark hover:to-accent-dark rounded-2xl shadow-lg shadow-primary/10 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 hover:shadow-xl hover:shadow-primary/20" 
                disabled={isLoading}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="animate-spin" size={18} />
                    <span>Verificando credenciales...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <span>Ingresar a la plataforma</span>
                    <ChevronRight size={18} />
                  </div>
                )}
              </button>
            </form>
          )}

          {/* VISTA: SOLICITAR CÓDIGO */}
          {view === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-5">
              <AuthField
                label="Correo electrónico"
                icon={Mail}
                type="email"
                required
                value={resetEmail}
                onChange={e => setResetEmail(e.target.value)}
                placeholder="usuario@nexus.com"
                disabled={isLoading}
                maxLength={EMAIL_MAX}
                autoComplete="email"
              />

              <button 
                type="submit" 
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-gradient-to-r from-primary to-accent hover:from-primary-dark hover:to-accent-dark rounded-2xl shadow-lg shadow-primary/10 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed" 
                disabled={isLoading || !isEmailValid || waitSeconds > 0}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="animate-spin" size={18} />
                    <span>Verificando...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <span>{waitSeconds > 0 ? `Enviar código (${waitSeconds} s)` : 'Enviar código'}</span>
                    <ChevronRight size={18} />
                  </div>
                )}
              </button>

              {/* Quien volvió atrás durante la espera ya tiene un código que sirve. */}
              {waitSeconds > 0 && (
                <button
                  type="button"
                  onClick={() => goTo('verify')}
                  className="w-full py-2 text-xs font-bold text-primary hover:underline"
                  disabled={isLoading}
                >
                  Ya tengo un código
                </button>
              )}

              <button
                type="button"
                onClick={() => goTo('login')}
                className="w-full py-3.5 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center gap-2 transition-colors border border-slate-200 dark:border-slate-800 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-900"
                disabled={isLoading}
              >
                <ArrowLeft size={14} />
                Volver al inicio de sesión
              </button>
            </form>
          )}

          {/* VISTA: VERIFICAR CÓDIGO */}
          {view === 'verify' && (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <AuthField
                label="Código de recuperación"
                icon={ShieldCheck}
                required
                maxLength={6}
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                disabled={isLoading || isResending}
                autoComplete="one-time-code"
                inputMode="numeric"
                className="text-lg font-bold tracking-[0.25em] text-center"
              />

              <button 
                type="submit" 
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-gradient-to-r from-primary to-accent hover:from-primary-dark hover:to-accent-dark rounded-2xl shadow-lg shadow-primary/10 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed" 
                disabled={isLoading || isResending || code.length !== 6}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="animate-spin" size={18} />
                    <span>Verificando...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <span>Verificar código</span>
                    <ChevronRight size={18} />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={handleResendCode}
                className="w-full py-2 text-xs font-bold text-primary hover:underline disabled:text-slate-500 disabled:no-underline disabled:cursor-not-allowed"
                disabled={isLoading || isResending || waitSeconds > 0}
              >
                {waitSeconds > 0 ? `Reenviar código (${waitSeconds} s)` : 'Reenviar código'}
              </button>

              <button
                type="button"
                onClick={() => { goTo('forgot'); setCode(''); }}
                className="w-full py-3.5 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center gap-2 transition-colors border border-slate-200 dark:border-slate-800 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-900"
                disabled={isLoading || isResending}
              >
                <ArrowLeft size={14} />
                Volver a solicitar código
              </button>
            </form>
          )}

          {/* VISTA: RESTABLECER CONTRASEÑA */}
          {view === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-5">
              <AuthField
                label="Nueva contraseña"
                icon={Lock}
                type="password"
                required
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Escribe tu nueva contraseña"
                disabled={isLoading}
                autoComplete="new-password"
              />

              {/* Requisitos de contraseña */}
              <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-800/80 space-y-2 text-xs text-slate-500 dark:text-slate-400 font-body">
                <p className="font-bold text-slate-700 dark:text-slate-300">Tu contraseña debe cumplir con:</p>
                {passwordCriteria.map((criterion, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    {criterion.met ? (
                      <Check size={14} className="text-emerald-500 stroke-[3.5px]" />
                    ) : (
                      <X size={14} className="text-slate-400 stroke-[3.5px]" />
                    )}
                    <span className={criterion.met ? 'text-emerald-700 dark:text-emerald-400 font-medium line-through' : 'text-slate-500'}>
                      {criterion.label}
                    </span>
                  </div>
                ))}
              </div>

              <AuthField
                label="Confirmar nueva contraseña"
                icon={Lock}
                type="password"
                required
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Repite la contraseña"
                disabled={isLoading}
                autoComplete="new-password"
              />

              {newPassword && confirmPassword && newPassword !== confirmPassword && (
                <p className="text-xs text-rose-500 font-body">Las contraseñas no coinciden.</p>
              )}

              <button 
                type="submit" 
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-gradient-to-r from-primary to-accent hover:from-primary-dark hover:to-accent-dark rounded-2xl shadow-lg shadow-primary/10 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed" 
                disabled={isLoading || !allCriteriaMet || newPassword !== confirmPassword}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="animate-spin" size={18} />
                    <span>Guardando...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <span>Guardar contraseña</span>
                    <ChevronRight size={18} />
                  </div>
                )}
              </button>

              {/* El código dura 15 minutos: si vence en este paso, aquí se pide otro. */}
              <button
                type="button"
                onClick={() => { goTo('forgot'); setCode(''); setNewPassword(''); setConfirmPassword(''); }}
                className="w-full py-3.5 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center gap-2 transition-colors border border-slate-200 dark:border-slate-800 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-900"
                disabled={isLoading}
              >
                <ArrowLeft size={14} />
                Solicitar un código nuevo
              </button>
            </form>
          )}

          </div>

          {/* Footer del Formulario */}
          <div className="pt-6 border-t border-slate-100 dark:border-slate-800/80 font-body">
            <p className="text-center text-slate-400 text-xs">
              &copy; {new Date().getFullYear()} NEXUS Suite. Todos los derechos reservados.
            </p>
          </div>
        </div>
      </div>

      {/* PANEL DERECHO: Visual y Marketing (Desktop) */}
      <div className="hidden md:flex flex-1 relative overflow-hidden">
        {/* Fondo con Imagen de Viajes de Lujo */}
        <div 
          className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
          style={{ 
            backgroundImage: 'url("/luxury_travel_bg.webp")',
          }}
        />
        {/* Overlay con degradado premium */}
        <div className="absolute inset-0 z-10 bg-gradient-to-tr from-[#090b11] via-[#090b11]/70 to-[#4f46e5]/40" />

        {/* Contenido Visual */}
        <div className="relative z-20 flex h-full flex-col items-center justify-center p-16 w-full text-white text-center">
          <div className="space-y-6 max-w-lg">
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight leading-tight font-heading text-white">
              Tu agencia de viajes, en un solo lugar.
            </h1>
            <p className="text-slate-300 text-base leading-relaxed font-body">
              Ventas, clientes, cotizaciones, vuelos y comisiones de tu equipo, organizados y bajo control desde una sola plataforma.
            </p>
          </div>

          <p className="mt-16 text-xs text-slate-400 font-medium font-body">
            Desarrollado por DBNEXUS Software.
          </p>
        </div>
      </div>

    </div>
  );
}