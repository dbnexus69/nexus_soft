import React from 'react';
import { TableRow, TableCell } from '../ui/Table';
import { Badge } from '../ui/Badge';
import Avatar from '../ui/Avatar';
import { DataTable } from '../ui/DataTable';
import { Eye, Pencil, UserCheck, UserX } from 'lucide-react';
import { Client } from '../../types';

interface ClientTableProps {
  clients: Client[];
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  /** Por cliente: con alcance 'own', solo los que creó (spec 020). */
  canEdit: (client: Client) => boolean;
  onSort: (field: string) => void;
  onViewDetail: (client: Client) => void;
  onEdit: (client: Client) => void;
  onToggleStatus: (client: Client) => void;
  /** Filas fantasma mientras llegan los datos. */
  loading?: boolean;
}

export const ClientTable: React.FC<ClientTableProps> = ({
  loading = false,
  clients,
  sortBy,
  sortOrder,
  canEdit,
  onSort,
  onViewDetail,
  onEdit,
  onToggleStatus
}) => {
  return (
    <DataTable
      label="Clientes"
      columns={[
        { key: 'id', label: '#' },
        { key: 'name', label: 'Cliente', sortKey: 'name' },
        { key: 'docType', label: 'Tipo de documento' },
        { key: 'docNumber', label: 'Documento' },
        { key: 'phone', label: 'Contacto' },
        { key: 'status', label: 'Estado', sortKey: 'status' },
        { key: 'actions', label: 'Acciones', align: 'right' },
      ]}
      rowCount={clients.length}
      loading={loading}
      sort={{ key: sortBy, direction: sortOrder, onChange: onSort }}
      emptyMessage="No se encontraron clientes registrados."
    >
      {clients.map(client => (
        <TableRow key={client.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
          <TableCell className="py-3 px-4">
            <span className="text-xs font-mono font-bold text-slate-500">#{client.numero ?? client.id}</span>
          </TableCell>
          <TableCell className="py-3 px-4">
            <div className="flex items-center gap-3">
              <Avatar avatarUrl={client.avatar} name={client.name} size="md" />
              <div>
                <div className="font-medium text-slate-900 dark:text-white">{client.name}</div>
                <div className="text-xs text-slate-500">{client.email}</div>
              </div>
            </div>
          </TableCell>
          <TableCell className="py-3 px-4 text-slate-600 dark:text-slate-300">
            {client.docType || <span className="text-slate-500 italic">N/A</span>}
          </TableCell>
          <TableCell className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
            {client.docNumber}
          </TableCell>
          <TableCell className="py-3 px-4 text-slate-600 dark:text-slate-300">
            {client.phone || 'Sin teléfono'}
          </TableCell>
          <TableCell className="py-3 px-4">
            <Badge variant={client.status === 'active' ? 'success' : 'danger'}>
              {client.status === 'active' ? 'Activo' : 'Inactivo'}
            </Badge>
          </TableCell>
          <TableCell className="py-3 px-4 text-right">
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => onViewDetail(client)}
                className="p-1 text-slate-500 hover:text-blue-600 transition-colors"
                title="Ver perfil"
              >
                <Eye size={16} />
              </button>
              {canEdit(client) && (
                <button
                  onClick={() => onEdit(client)}
                  className="p-1 text-slate-500 hover:text-amber-600 transition-colors"
                  title="Editar"
                >
                  <Pencil size={16} />
                </button>
              )}
              {canEdit(client) && (
                <button
                  onClick={() => onToggleStatus(client)}
                  className={`p-1 transition-colors ${
                    client.status === 'active'
                      ? 'text-slate-500 hover:text-red-600'
                      : 'text-slate-500 hover:text-emerald-600'
                  }`}
                  title={client.status === 'active' ? 'Desactivar' : 'Activar'}
                >
                  {client.status === 'active' ? <UserX size={16} /> : <UserCheck size={16} />}
                </button>
              )}
            </div>
          </TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
};
