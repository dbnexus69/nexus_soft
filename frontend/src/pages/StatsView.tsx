import type { ReactNode } from 'react';
import { formatCurrency } from '../utils/formatters';
import { useDashboardRange } from '../hooks/useDashboardRange';
import { usePeriodReport } from '../hooks/usePeriodReport';
import { KpiTile } from '../components/dashboard/report/KpiTile';
import { RankingTable } from '../components/dashboard/report/RankingTable';
import { ShareBars } from '../components/dashboard/report/ShareBars';
import { changeOf, formatDayRange } from '../components/dashboard/report/reportFormat';
import { SKELETON } from '../components/ui/Skeleton';

/**
 * Estadísticas: el informe del periodo (spec 053). Cuatro cifras clave frente al periodo anterior y tres
 * rankings —asesores, clientes y cómo pagan—, todo del rango que se elige en el encabezado del Dashboard.
 *
 * Sustituye a tres gráficos que sumaban toda la historia de la agencia: uno con dos ejes, otro con
 * degradados y un anillo titulado «categorías» que en realidad contaba métodos de pago.
 */
export default function StatsView() {
  const { params } = useDashboardRange();
  const { report, isLoading, error, reload } = usePeriodReport(params.dateFrom, params.dateTo);
  const loading = isLoading && !report;
  const comparedTo = formatDayRange(report?.previousRange ?? null);
  const summary = report?.summary;
  const previous = report?.previous;
  const isEmpty = !!report && report.summary.sales === 0;

  // `usePeriodReport` vacía el informe al pedir otro periodo, así que un error nunca convive con cifras viejas.
  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
        <p>{error}</p>
        <button type="button" onClick={reload} className="rounded-lg border border-current px-3 py-1.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600">
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8" aria-busy={isLoading}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Ventas" value={String(summary?.sales ?? 0)} change={changeOf(summary?.sales ?? 0, previous?.sales)} comparedTo={comparedTo} isLoading={loading} />
        <KpiTile label="Facturado" value={formatCurrency(summary?.billed ?? 0)} change={changeOf(summary?.billed ?? 0, previous?.billed)} comparedTo={comparedTo} isLoading={loading} />
        <KpiTile label="Ingresos de la agencia (TA)" value={formatCurrency(summary?.ta ?? 0)} change={changeOf(summary?.ta ?? 0, previous?.ta)} comparedTo={comparedTo} isLoading={loading} />
        {/* Sin ventas no hay ticket promedio: un 0 compararía como «−100 %». */}
        <KpiTile
          label="Ticket promedio"
          value={summary?.sales ? formatCurrency(summary.avgTicket) : '—'}
          change={summary?.sales ? changeOf(summary.avgTicket, previous?.avgTicket) : { kind: 'none' }}
          comparedTo={comparedTo}
          isLoading={loading}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <ReportCard title="Asesores" note="Ordenados por TA del periodo" loading={loading} isEmpty={isEmpty}>
          {report && (
            <RankingTable
              caption="Asesores ordenados por TA del periodo"
              nameHeader="Asesor"
              columns={['TA', 'Ventas', 'TA por venta']}
              rows={report.advisors.map(advisor => ({
                key: advisor.name,
                name: advisor.name,
                value: advisor.ta,
                cells: [formatCurrency(advisor.ta), advisor.sales, formatCurrency(advisor.sales ? Math.round(advisor.ta / advisor.sales) : 0)],
              }))}
            />
          )}
        </ReportCard>
        <ReportCard title="Clientes que más compran" note="Total facturado en el periodo" loading={loading} isEmpty={isEmpty}>
          {report && (
            <RankingTable
              caption="Clientes ordenados por total facturado en el periodo"
              nameHeader="Cliente"
              columns={['Compras', 'Total']}
              rows={report.clients.map(client => ({
                key: client.name,
                name: client.name,
                value: client.total,
                cells: [client.purchases, formatCurrency(client.total)],
              }))}
            />
          )}
        </ReportCard>
      </div>

      <ReportCard title="Cómo pagan los clientes" note="Ventas por método de pago principal" loading={loading} isEmpty={isEmpty}>
        {report && (
          <ShareBars
            label="Ventas por método de pago principal"
            items={report.paymentMethods.map(method => ({ name: method.name, count: method.sales }))}
            unit={['venta', 'ventas']}
          />
        )}
      </ReportCard>
    </div>
  );
}

function ReportCard({ title, note, loading, isEmpty, children }: { title: string; note: string; loading: boolean; isEmpty: boolean; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-5 dark:border-slate-800 dark:bg-slate-900">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-heading text-base font-semibold text-primary dark:text-white">{title}</h2>
        <span className="text-xs text-slate-600 dark:text-slate-400">{note}</span>
      </header>
      {loading ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[0, 1, 2, 3].map(i => <span key={i} className={`${SKELETON} h-6 w-full`} />)}
        </div>
      ) : isEmpty ? (
        <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-400">No hubo ventas en este periodo.</p>
      ) : (
        children
      )}
    </section>
  );
}
