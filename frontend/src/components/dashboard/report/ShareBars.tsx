interface ShareBarsProps {
  label: string;
  items: { name: string; count: number }[];
  /** «venta»/«ventas» según la cantidad. */
  unit: [singular: string, plural: string];
}

/**
 * Cuánto pesa cada opción en el total (spec 053): barras horizontales ordenadas, largo relativo a la mayor,
 * con la cantidad y el porcentaje escritos al lado. Reemplaza al anillo de seis colores: un solo color y
 * el texto bastan para comparar.
 */
export function ShareBars({ label, items, unit }: ShareBarsProps) {
  const max = Math.max(...items.map(item => item.count), 0);
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map(item => {
        const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return (
          <li key={item.name} className="grid grid-cols-[minmax(6rem,11rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className="truncate font-semibold text-primary dark:text-white">{item.name}</span>
            <span className="block h-3.5 rounded-r bg-highlight/10" aria-hidden="true">
              <span className="block h-full rounded-r bg-highlight" style={{ width: `${max > 0 ? (item.count / max) * 100 : 0}%` }} />
            </span>
            <span className="whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
              {item.count} {item.count === 1 ? unit[0] : unit[1]} · {share} %
            </span>
          </li>
        );
      })}
    </ul>
  );
}
