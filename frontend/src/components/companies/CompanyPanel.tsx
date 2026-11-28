import { useEffect, useRef, useState } from 'react';
import { AlertCircle, LogIn, Pencil, PauseCircle, PlayCircle, X } from 'lucide-react';
import * as api from '../../api';
import type { Empresa } from '../../api';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { SKELETON } from '../ui/Skeleton';
import { Button } from '../ui/Button';
import { CompanyMark, CompanyStatus } from './companyBrand';
import { useCompanyForm, CompanyFields } from './CompanyEditForm';

interface Props {
  /** La fila de la lista: se pinta al instante mientras llega la ficha completa. */
  company: Empresa;
  /** Cambia tras editar, suspender o reactivar: la ficha se relee. */
  refreshKey: number;
  /** Es la agencia del propio superadministrador: no se puede suspender ni entrar como ella. */
  isOwn: boolean;
  onClose: () => void;
  /** Se guardó la ficha o se subió el logo: la lista y la ficha se releen. */
  onChanged: () => void;
  /** Avisa si hay cambios sin guardar: la lista no abre otra agencia sin preguntar. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Se pulsó otra agencia con cambios sin guardar: el panel pregunta y responde con `onSwitchResolved`. */
  switchRequested?: boolean;
  onSwitchResolved?: (proceed: boolean) => void;
  /** Un guardado de una edición que ya se dejó falló: no hay formulario donde pintarlo. */
  onBackgroundSaveError?: (message: string) => void;
  onImpersonate: (company: Empresa) => void;
  onSuspend: (company: Empresa) => void;
  onReactivate: (company: Empresa) => void;
}

/**
 * La ficha de una agencia en el panel derecho. Pide `GET /companies/:id`, que trae
 * el uso (usuarios, clientes y ventas): el listado no lo trae, y por eso antes el
 * bloque de uso y el aviso de límite nunca se veían.
 *
 * «Editar» convierte la ficha en el formulario en el mismo panel (2026-11-27; antes, `EditCompanyModal`), con la
 * barra de guardar fija abajo. Salir con cambios sin guardar (Cancelar, Escape, cerrar o pulsar otra agencia)
 * pregunta antes, igual que el panel de un usuario.
 */
export function CompanyPanel({
  company, refreshKey, isOwn, onClose, onChanged, onDirtyChange, switchRequested = false, onSwitchResolved,
  onBackgroundSaveError, onImpersonate, onSuspend, onReactivate,
}: Props) {
  const [full, setFull] = useState<Empresa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const current = ++request.current;
    setError(null);
    api.getCompany(company.id)
      .then(data => { if (current === request.current) setFull(data); })
      .catch((e: any) => { if (current === request.current) setError(e.response?.data?.error?.message || 'No se pudo cargar la ficha de la agencia.'); });
  }, [company.id, refreshKey, retry]);

  // Al abrir otra agencia, el foco va a su nombre (un fotograma después: el panel se hace visible en el mismo render).
  useEffect(() => {
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [company.id]);

  const shown = full && full.id === company.id ? full : company;
  const usage = full && full.id === company.id ? full.uso : undefined;
  const active = shown.estado === 'activa';
  const limit = shown.limiteUsuarios;
  const usedPct = usage && limit ? Math.min(Math.round((usage.usuariosActivos / limit) * 100), 100) : 0;

  // Editar necesita la ficha completa (el uso, para avisar de un límite por debajo de los activos).
  const [editing, setEditing] = useState(false);
  const editable = full && full.id === company.id ? full : null;
  const isEditing = editing && editable != null;
  const form = useCompanyForm({
    company: editable ?? company,
    resetKey: isEditing,
    onStaleError: message => onBackgroundSaveError?.(`No se guardaron los cambios de ${company.nombre}. ${message}`),
    onServerChange: onChanged,
  });
  // Salir con cambios sin guardar pregunta antes: `cancel` vuelve a la ficha, `close` cierra el panel y `switch` abre
  // otra agencia (lo pide la lista). Mientras guarda no cuenta como pendiente: los campos están bloqueados, lo escrito
  // va en ese guardado y una edición que ya se dejó no toca la siguiente (`useCompanyForm`). Mientras sube el logo sí
  // cuenta: la subida solo guarda el logo, no lo escrito.
  const [pendingExit, setPendingExit] = useState<null | 'cancel' | 'close' | 'switch'>(null);
  const hasUnsavedChanges = isEditing && form.isDirty && !form.saving;
  useEffect(() => { onDirtyChange?.(hasUnsavedChanges); }, [hasUnsavedChanges]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (switchRequested) setPendingExit('switch'); }, [switchRequested]);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPendingExit(null);
    if (!isEditing) return;
    const frame = requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>('input:not([type=file])')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);

  const finishEditing = () => {
    setEditing(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  // Una solicitud de abrir otra agencia se responde siempre: si se sigue editando o se descarta por otra salida, queda
  // rechazada; si no, la lista la guardaba y la siguiente vez no volvía a preguntar.
  const dropSwitchRequest = () => { if (switchRequested) onSwitchResolved?.(false); };
  const requestExit = (kind: 'cancel' | 'close') => {
    if (hasUnsavedChanges) { setPendingExit(kind); return; }
    setPendingExit(null);
    if (kind === 'close') onClose(); else finishEditing();
  };
  const keepEditing = () => {
    dropSwitchRequest();
    setPendingExit(null);
  };
  const discard = () => {
    const kind = pendingExit;
    setPendingExit(null);
    if (kind === 'switch') { onSwitchResolved?.(true); return; }
    dropSwitchRequest();
    if (kind === 'close') onClose(); else finishEditing();
  };
  const save = async () => {
    if (!(await form.submit())) return;
    setEditing(false);
    onChanged();
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  return (
    <div
      className="relative flex min-h-full flex-col"
      onKeyDown={e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (pendingExit) keepEditing(); else if (isEditing) requestExit('cancel'); else onClose();
      }}
    >
      <button
        type="button"
        onClick={() => (isEditing ? requestExit('close') : onClose())}
        aria-label="Cerrar la ficha de la agencia"
        className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        <X size={16} />
      </button>

      <header className="border-b border-slate-200/60 px-4 pb-4 pt-4 dark:border-slate-800/85" style={{ backgroundColor: `${shown.colorPrimario || '#2B2D42'}0d` }}>
        <div className="flex items-center gap-3 pr-10">
          <CompanyMark company={shown} size={48} />
          <div className="min-w-0">
            <h3 ref={headingRef} tabIndex={-1} className="truncate font-heading text-lg font-bold text-primary outline-none dark:text-white">{shown.nombre}</h3>
            <p className="truncate text-xs text-gray-500 dark:text-slate-400">/{shown.slug}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-slate-400">
          <CompanyStatus status={shown.estado} />
          {shown.creadoAt && <span>Alta {formatDate(shown.creadoAt)}</span>}
          {isOwn && <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-600 dark:bg-slate-800 dark:text-slate-300">Tu agencia</span>}
        </div>
      </header>

      {isEditing && editable ? (
        <div ref={bodyRef} className="flex-1 p-4">
          <CompanyFields form={form} company={editable} />
        </div>
      ) : (
      <div className="flex-1 space-y-5 p-4">
        {/* En la agencia propia no: el servidor lo rechaza («Esa ya es tu empresa»). */}
        {active && !isOwn && (
          <button
            type="button"
            onClick={() => onImpersonate(shown)}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-highlight text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
          >
            <LogIn size={16} aria-hidden="true" /> Entrar como la agencia
          </button>
        )}

        <section aria-label="Uso de la agencia">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Uso</h4>
          {error ? (
            <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-1.5"><AlertCircle size={14} aria-hidden="true" /> {error}</span>
              <button onClick={() => setRetry(n => n + 1)} className="font-bold underline underline-offset-2">Reintentar</button>
            </div>
          ) : (
            <>
              <dl className="mt-2 grid grid-cols-3 gap-2">
                {[
                  { label: 'Usuarios', value: usage ? (limit ? `${usage.usuariosActivos} / ${limit}` : `${usage.usuariosActivos}`) : null },
                  { label: 'Clientes', value: usage?.clientes },
                  { label: 'Ventas', value: usage?.ventas },
                ].map(item => (
                  <div key={item.label} className="rounded-lg bg-gray-50 px-3 py-2 dark:bg-slate-800/60">
                    <dt className="text-xs text-gray-500 dark:text-slate-400">{item.label}</dt>
                    <dd className="mt-0.5 font-heading text-lg font-bold tabular-nums text-primary dark:text-white">
                      {item.value == null ? <span className={`${SKELETON} inline-block h-5 w-10`} /> : item.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {usage && limit ? (
                <div className="mt-2">
                  <div role="progressbar" aria-label="Usuarios activos frente al límite del plan" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPct} className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
                    <div className={`h-full rounded-full ${usedPct >= 100 ? 'bg-amber-500' : 'bg-slate-400 dark:bg-slate-500'}`} style={{ width: `${usedPct}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                    {usage.usuariosActivos >= limit ? 'Sin cupo: no puede crear ni reactivar usuarios.' : `Le quedan ${limit - usage.usuariosActivos} de ${limit} cupos de usuario.`}
                  </p>
                </div>
              ) : usage ? (
                <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Sin límite de usuarios.</p>
              ) : null}
            </>
          )}
        </section>

        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Plan</dt>
            <dd className="mt-0.5 text-gray-800 dark:text-slate-100">
              {shown.nombrePlan || 'Sin plan'}{shown.precioPlan != null ? ` · ${formatCurrency(shown.precioPlan)}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Correo remitente</dt>
            <dd className="mt-0.5 break-all text-gray-800 dark:text-slate-100">
              {shown.emailRemitente ? `${shown.emailNombre ? `${shown.emailNombre} · ` : ''}${shown.emailRemitente}` : 'El genérico del sistema'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2 border-t border-slate-200/60 pt-4 dark:border-slate-800/85">
          {/* Hasta que llega la ficha no: edición necesita el uso para avisar de un límite bajo. */}
          <button
            type="button"
            disabled={!usage}
            aria-describedby={!usage && error ? 'company-edit-hint' : undefined}
            onClick={() => setEditing(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Pencil size={14} aria-hidden="true" /> Editar
          </button>
          {/* La agencia propia no se suspende: cerraría la sesión del superadministrador sin forma de volver. */}
          {isOwn ? null : active ? (
            <button
              type="button"
              onClick={() => onSuspend(shown)}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-600 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <PauseCircle size={14} aria-hidden="true" /> Suspender
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onReactivate(shown)}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PlayCircle size={14} aria-hidden="true" /> Reactivar
            </button>
          )}
        </div>
        {!usage && error && (
          <p id="company-edit-hint" className="text-xs text-gray-500 dark:text-slate-400">Para editarla, vuelve a cargar su ficha con «Reintentar».</p>
        )}
      </div>
      )}

      {isEditing && (
        // La barra queda fija abajo: el botón de guardar se ve sin bajar, aunque el formulario sea largo.
        <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-[#ffffff] px-4 py-3 dark:border-slate-800 dark:bg-[#0d0f17]">
          {pendingExit ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {pendingExit === 'switch' ? `Hay cambios sin guardar en ${company.nombre}.` : 'Hay cambios sin guardar.'}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={keepEditing}>Seguir editando</Button>
                <Button variant="danger" size="sm" onClick={discard}>Descartar cambios</Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => requestExit('cancel')} disabled={form.busy}>Cancelar</Button>
              <Button onClick={save} disabled={form.busy}>{form.saving ? 'Guardando…' : 'Guardar cambios'}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
