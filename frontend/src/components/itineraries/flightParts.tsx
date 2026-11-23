import { useState } from 'react';
import { Plane, Copy, Check } from 'lucide-react';

// Piezas del «pase de abordar» de un vuelo, compartidas por el detalle del día del
// calendario y el diálogo de enviar el check-in.

/** «MAD ┄✈┄ ACD». Sin los dos extremos se muestra `fallback`. */
export function RouteLine({ origin, destination, fallback }: { origin?: string; destination?: string; fallback: string }) {
  if (!origin || !destination) {
    return <p className="mt-2 text-lg font-bold text-primary dark:text-white">{fallback}</p>;
  }
  return (
    <p className="mt-2 flex items-center gap-2 text-xl font-bold tracking-wide text-primary dark:text-white">
      <span>{origin}</span>
      <span className="flex flex-1 items-center gap-1 text-gray-400 dark:text-slate-500" aria-hidden="true">
        <span className="flex-1 border-t border-dashed border-current" />
        <Plane size={14} />
        <span className="flex-1 border-t border-dashed border-current" />
      </span>
      <span className="sr-only">a</span>
      <span>{destination}</span>
    </p>
  );
}

export function ReservationCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sin permiso de portapapeles: el código sigue a la vista para copiarlo a mano.
    }
  };
  return (
    <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400">
      Reserva
      <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-sm font-semibold text-gray-800 dark:bg-slate-800 dark:text-slate-100">{code}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copiar la reserva ${code}`}
        className="flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        {copied ? <Check size={14} aria-hidden="true" className="text-green-600" /> : <Copy size={14} aria-hidden="true" />}
      </button>
      <span className="sr-only" aria-live="polite">{copied ? 'Reserva copiada' : ''}</span>
    </span>
  );
}
