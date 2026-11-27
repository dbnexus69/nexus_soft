import { Bell } from 'lucide-react';
import { Card, CardHeader, CardBody } from '../ui/Card';
import { useId } from 'react';
import { Input } from '../ui/Form';
import type { ProfileForm } from './profileForm';

interface Props {
  form: ProfileForm;
  errors: Record<string, string>;
  set: <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => void;
}

/**
 * Un número con su unidad al lado («48 horas antes del vuelo»), en vez de la unidad entre paréntesis en la etiqueta.
 * La etiqueta, el error y su anuncio se conectan a mano: `FormField` solo los conecta con un campo suelto.
 */
function NoticeField({ label, unit, min, max, value, error, onChange }: {
  label: string; unit: string; min: number; max: number; value: string; error?: string; onChange: (value: string) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const unitId = `${id}-unit`;
  return (
    <div className="mb-4">
      <label htmlFor={id} className={`mb-1 block text-sm font-medium ${error ? 'text-red-500' : 'text-gray-700 dark:text-slate-200'}`}>{label}</label>
      <div className="flex items-center gap-2">
        <div className="w-24 shrink-0">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={e => onChange(e.target.value)}
          error={error}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${unitId} ${errorId}` : unitId}
        />
        </div>
        <span id={unitId} className="text-sm text-slate-600 dark:text-slate-300">{unit}</span>
      </div>
      {error && <p id={errorId} className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

/** «Avisos» (spec 058): con cuánta anticipación avisa la campana. */
export function NoticesTab({ form, errors, set }: Props) {
  return (
    <Card className="max-w-3xl">
      <CardHeader>Avisos de la campana</CardHeader>
      <CardBody>
        <p className="mb-4 flex items-start gap-2 text-sm text-gray-500 dark:text-slate-400">
          <Bell size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          Con cuánta anticipación avisa la campana. Las horas del check-in son también la ventana de «crítico» en Vuelos y en el Dashboard.
        </p>
        <div className="grid gap-x-6 sm:grid-cols-2">
          <NoticeField label="Check-in pendiente" unit="horas antes del vuelo" min={1} max={168}
            value={form.checkinNoticeHours} error={errors.checkinNoticeHours} onChange={v => set('checkinNoticeHours', v)} />
          <NoticeField label="Crédito por vencer" unit="días antes" min={0} max={60}
            value={form.creditNoticeDays} error={errors.creditNoticeDays} onChange={v => set('creditNoticeDays', v)} />
        </div>
      </CardBody>
    </Card>
  );
}
