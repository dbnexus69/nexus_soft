import { useEffect, useId, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, FileText, Loader2, Mail, Package, Send, UploadCloud, X, XCircle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { FormField } from '../ui/Form';
import { formatDate } from '../../utils/formatters';
import type { AppData, Flight } from '../../types';
import { RouteLine, ReservationCode } from './flightParts';

/** Mínimo y máximo del motivo de cancelación; los mismos que valida el servidor. */
export const REASON_MIN = 5;
export const REASON_MAX = 255;

/** Los dos diálogos del check-in de la pantalla de vuelos: enviarlo al cliente y cancelarlo. */

/** Lo que acepta `PUT /flights/:id/checkin` (`upload.array('files', 5)`, 5 MB y los tipos de `middleware/upload.js`). */
const MAX_FILES = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'];
const extensionOf = (name: string) => (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();

interface SendCheckinModalProps {
  open: boolean;
  sending: boolean;
  flight: Flight | null;
  /** Correo del cliente de la venta: es a donde el servidor envía el check-in. */
  clientEmail?: string | null;
  airlines: AppData['config']['airlines'];
  files: File[];
  setFiles: React.Dispatch<React.SetStateAction<File[]>>;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Enviar el check-in al cliente: el vuelo como pase de abordar (ruta, hora,
 * pasajeros con su documento y reserva), a quién se envía, el enlace al check-in
 * de la aerolínea y los documentos opcionales. Sin correo un tiquete no se puede
 * enviar, así que el botón se desactiva y se dice por qué.
 *
 * Un vuelo de paquete no envía correo (el servidor solo registra el estado): no
 * pide correo, lo dice y el botón es «Registrar check-in».
 */
export function SendCheckinModal({ open, sending, flight, clientEmail, airlines, files, setFiles, onClose, onConfirm }: SendCheckinModalProps) {
  const inputId = useId();
  const email = clientEmail || '';
  const isPlan = flight?.source === 'plan';
  const canConfirm = isPlan || !!email;
  // Por qué se descartó algún archivo (tipo, tamaño o tope); se limpia cada vez que se abre.
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  useEffect(() => { if (open) setFileNotice(null); }, [open, flight?.id]);
  const airline = airlines.find(a => a.name === flight?.airline);
  const airlineUrl = airline?.website ? (airline.website.startsWith('http') ? airline.website : `https://${airline.website}`) : null;
  const carrier = [flight?.airline, flight?.flightNumber].filter(Boolean).join(' ');
  // Los documentos vienen en el mismo orden que los nombres; si no cuadran, van juntos debajo.
  const names = (flight?.passenger || '').split(',').map(n => n.trim()).filter(Boolean);
  const docs = (flight?.passengerDocs || '').split(',').map(d => d.trim()).filter(Boolean);
  const docsPaired = docs.length === names.length;

  // El selector filtra por `accept`, pero lo que se suelta no: se revisa aquí lo mismo que el
  // servidor (tipo, 5 MB y 5 archivos) para no descubrirlo al enviar.
  const addFiles = (list: FileList | null) => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    const wrongType = picked.filter(f => !ALLOWED_EXTENSIONS.includes(extensionOf(f.name)));
    const tooBig = picked.filter(f => ALLOWED_EXTENSIONS.includes(extensionOf(f.name)) && f.size > MAX_FILE_BYTES);
    const valid = picked.filter(f => ALLOWED_EXTENSIONS.includes(extensionOf(f.name)) && f.size <= MAX_FILE_BYTES);
    const room = Math.max(MAX_FILES - files.length, 0);
    const accepted = valid.slice(0, room);
    const notices = [
      wrongType.length && `${wrongType.map(f => f.name).join(', ')}: solo PDF, JPG, PNG o Word`,
      tooBig.length && `${tooBig.map(f => f.name).join(', ')}: más de 5 MB`,
      valid.length > room && `Máximo ${MAX_FILES} archivos; ${valid.length - room === 1 ? 'uno quedó' : `${valid.length - room} quedaron`} fuera`,
    ].filter(Boolean);
    setFileNotice(notices.length ? notices.join('. ') + '.' : null);
    if (accepted.length) setFiles(prev => [...prev, ...accepted]);
  };

  return (
    <Modal
      isOpen={open}
      onClose={() => !sending && onClose()}
      title={isPlan ? 'Registrar check-in' : 'Enviar check-in'}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={sending || !canConfirm}
            className="flex h-10 items-center gap-2 rounded-xl bg-highlight px-5 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-950"
          >
            {sending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : isPlan ? <CheckCircle2 size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
            {sending ? (isPlan ? 'Registrando…' : 'Enviando…') : isPlan ? 'Registrar check-in' : 'Enviar check-in'}
          </button>
        </>
      }
    >
      {/* Dos columnas desde tablet: el vuelo a la izquierda; a quién va y los documentos a la derecha. */}
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        {/* El vuelo, como pase de abordar */}
        <section aria-label="Vuelo" className="rounded-xl border border-gray-border p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-slate-400">
              {isPlan && <Package size={14} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400" />}
              <span className="font-semibold tabular-nums text-gray-700 dark:text-slate-200">
                {flight ? formatDate(flight.date) : ''} · {flight?.time || '—'}
              </span>
              {carrier && <span>· {carrier}</span>}
            </span>
            {airlineUrl && (
              <a
                href={airlineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-highlight hover:bg-highlight-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
              >
                Check-in en {flight?.airline} <ExternalLink size={12} aria-hidden="true" />
                <span className="sr-only">(se abre en otra pestaña)</span>
              </a>
            )}
          </div>

          <RouteLine
            origin={flight?.origin}
            destination={flight?.destination}
            fallback={isPlan ? [`Paquete ${flight?.planName || ''}`.trim(), flight?.origin || flight?.destination].filter(Boolean).join(' · ') : flight?.route || 'Vuelo sin ruta'}
          />

          <ul className="mt-3 space-y-1">
            {names.map((name, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-gray-800 dark:text-slate-100">{name}</span>
                {docsPaired && <span className="text-xs text-gray-500 dark:text-slate-400">{docs[i]}</span>}
              </li>
            ))}
            {docs.length > 0 && !docsPaired && <li className="text-xs text-gray-500 dark:text-slate-400">{flight?.passengerDocs}</li>}
          </ul>

          {flight?.reservationNumber && (
            <div className="mt-3 border-t border-dashed border-gray-border pt-3 dark:border-slate-800">
              <ReservationCode code={flight.reservationNumber} />
            </div>
          )}
        </section>

        <div className="space-y-4">
        {/* A quién se envía */}
        {isPlan ? (
          <p className="flex items-start gap-2 rounded-xl bg-gray-50 px-3.5 py-3 text-sm text-gray-700 dark:bg-slate-800/60 dark:text-slate-200">
            <Package size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Este vuelo se vendió dentro de un paquete: el check-in se registra <strong>sin enviar nada al cliente</strong>.
              <span className="block text-xs text-gray-500 dark:text-slate-400">Al paquete todavía le faltan las columnas para adjuntarle documentos y guardar la hora del check-in.</span>
            </span>
          </p>
        ) : email ? (
          <p className="flex items-start gap-2 rounded-xl bg-gray-50 px-3.5 py-3 text-sm text-gray-700 dark:bg-slate-800/60 dark:text-slate-200">
            <Mail size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-gray-500 dark:text-slate-400" />
            <span className="min-w-0">
              Se envía a <strong className="break-all">{email}</strong>.
              <span className="block text-xs text-gray-500 dark:text-slate-400">Si el envío falla, el check-in sigue pendiente.</span>
            </span>
          </p>
        ) : (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>El cliente no tiene correo registrado. Añádelo en su ficha para poder enviar el check-in, o márcalo como hecho por otro medio.</span>
          </p>
        )}

        {/* Documentos opcionales */}
        {isPlan ? null : (
          <div>
            <p id={`${inputId}-label`} className="mb-1.5 text-sm font-semibold text-gray-700 dark:text-slate-200">
              Documentos de check-in <span className="font-normal text-gray-500 dark:text-slate-400">(opcional)</span>
            </p>
            <label
              htmlFor={inputId}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-gray-300 px-4 py-5 text-center transition-colors hover:border-highlight hover:bg-highlight-soft/40 focus-within:border-highlight focus-within:outline focus-within:outline-2 focus-within:outline-highlight dark:border-slate-700"
            >
              <UploadCloud size={24} aria-hidden="true" className="text-gray-500 dark:text-slate-400" />
              <span className="text-sm font-semibold text-gray-700 dark:text-slate-200">Elige o arrastra tus documentos</span>
              <span className="text-xs text-gray-500 dark:text-slate-400">PDF, JPG, PNG o Word · hasta {MAX_FILES} archivos de 5 MB</span>
              <input
                id={inputId}
                type="file"
                multiple
                accept={ALLOWED_EXTENSIONS.join(',')}
                aria-labelledby={`${inputId}-label`}
                className="sr-only"
                onChange={e => { addFiles(e.target.files); e.target.value = ''; }}
              />
            </label>
            {fileNotice && (
              <p role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertCircle size={14} aria-hidden="true" className="mt-0.5 shrink-0" /> {fileNotice}
              </p>
            )}
            {files.length > 0 && (
              <ul className="mt-2 space-y-1.5" aria-label="Archivos seleccionados">
                {files.map((file, idx) => (
                  <li key={`${file.name}-${idx}`} className="flex items-center justify-between gap-3 rounded-lg border border-gray-border px-3 py-2 text-xs dark:border-slate-800">
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText size={14} aria-hidden="true" className="shrink-0 text-gray-500 dark:text-slate-400" />
                      <span className="truncate font-medium text-gray-700 dark:text-slate-200">{file.name}</span>
                      <span className="shrink-0 text-gray-500 dark:text-slate-400">{(file.size / 1024).toFixed(1)} KB</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles(prev => prev.filter((_, i) => i !== idx))}
                      aria-label={`Quitar ${file.name}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:hover:bg-red-950/40"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        </div>
      </div>
    </Modal>
  );
}

interface CancelCheckinModalProps {
  flight: Flight | null;
  reason: string;
  setReason: (v: string) => void;
  canceling: boolean;
  valid: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function CancelCheckinModal({ flight, reason, setReason, canceling, valid, onClose, onConfirm }: CancelCheckinModalProps) {
  return (
    <Modal
      isOpen={!!flight}
      onClose={() => onClose()}
      title="Cancelar Check-in"
      footer={
        <div className="flex gap-2 justify-end">
          <Button variant="secondary" onClick={() => onClose()} disabled={canceling}>
            Volver
          </Button>
          <Button
            onClick={onConfirm}
            disabled={!valid || canceling}
            className="bg-red-600 hover:bg-red-700 border-red-600"
          >
            <XCircle size={16} /> {canceling ? 'Cancelando...' : 'Cancelar Check-in'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/40 rounded-lg">
          <p className="font-bold text-primary dark:text-white text-sm">{flight?.passenger}</p>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
            {flight?.route} · {flight ? formatDate(flight.date) : ''} {flight?.time}
            {flight?.flightNumber ? ` · Vuelo ${flight.flightNumber}` : ''}
          </p>
        </div>

        <FormField label={`Motivo de la cancelación (mínimo ${REASON_MIN} caracteres)`} required>
          <textarea
            value={reason}
            onChange={e => setReason(e.target.value)}
            maxLength={REASON_MAX}
            rows={3}
            autoFocus
            placeholder="Ej: La aerolínea canceló el vuelo por mantenimiento"
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-gray-border dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500/20 dark:text-white resize-none"
          />
          <div className="flex justify-between items-center mt-1">
            <span className={`text-xs ${valid ? 'text-gray-500 dark:text-slate-500' : 'text-red-500'}`}>
              {valid ? 'Queda registrado junto a la cancelación.' : `Faltan ${REASON_MIN - reason.trim().length} caracteres.`}
            </span>
            <span className="text-xs text-gray-500 dark:text-slate-500">
              {reason.length}/{REASON_MAX}
            </span>
          </div>
        </FormField>

        <div className="flex items-start gap-2 p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 rounded-lg text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <p>El vuelo pasará a estado cancelado y se mostrará en rojo en el calendario. No se enviará ningún correo al cliente.</p>
        </div>
      </div>
    </Modal>
  );
}
