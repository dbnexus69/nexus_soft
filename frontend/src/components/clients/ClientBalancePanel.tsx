import { useEffect, useState } from 'react';
import * as api from '../../api';
import { formatCurrency } from '../../utils/formatters';
import type { ClientBalances } from '../../types';
import { SKELETON } from '../ui/Skeleton';

interface ClientBalancePanelProps {
  clientId: number;
}

/**
 * El saldo disponible y el pendiente de recuperar de un cliente (spec 071), sumado entre todas sus
 * ventas. El saldo disponible se presta desde la propia venta que lo tiene (`SaleBalancePanel`), no
 * desde aquí: esta ficha es solo el resumen.
 */
export function ClientBalancePanel({ clientId }: ClientBalancePanelProps) {
  const [balances, setBalances] = useState<ClientBalances | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    setError('');
    api.getClientBalances(clientId)
      .then(b => { if (vivo) setBalances(b); })
      .catch(() => { if (vivo) setError('No se pudieron cargar los saldos de este cliente.'); });
    return () => { vivo = false; };
  }, [clientId]);

  if (error) return <p className="text-xs text-warning">{error}</p>;
  if (!balances) return <div className={`${SKELETON} h-10 rounded-lg`} />;
  if (balances.disponible <= 0 && balances.pendienteRecuperar <= 0) return null;

  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
      {balances.disponible > 0 && (
        <div>
          <dt className="text-xs text-accent">Saldo disponible</dt>
          <dd className="text-sm font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(balances.disponible)}</dd>
        </div>
      )}
      {balances.pendienteRecuperar > 0 && (
        <div>
          <dt className="text-xs text-accent">Pendiente de recuperar</dt>
          <dd className="text-sm font-semibold text-highlight tabular-nums">{formatCurrency(balances.pendienteRecuperar)}</dd>
        </div>
      )}
    </dl>
  );
}
