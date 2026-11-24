import { Bell } from 'lucide-react';
import { Card, CardHeader, CardBody } from '../ui/Card';
import { FormField, Input } from '../ui/Form';
import type { ProfileForm } from './profileForm';

interface Props {
  form: ProfileForm;
  errors: Record<string, string>;
  set: <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => void;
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
        <div className="grid gap-x-4 sm:grid-cols-2">
          <FormField label="Check-in pendiente (horas antes del vuelo)" error={errors.checkinNoticeHours}>
            <Input type="number" inputMode="numeric" min={1} max={168} step={1} value={form.checkinNoticeHours} onChange={e => set('checkinNoticeHours', e.target.value)} />
          </FormField>
          <FormField label="Crédito por vencer (días antes)" error={errors.creditNoticeDays}>
            <Input type="number" inputMode="numeric" min={0} max={60} step={1} value={form.creditNoticeDays} onChange={e => set('creditNoticeDays', e.target.value)} />
          </FormField>
        </div>
      </CardBody>
    </Card>
  );
}
