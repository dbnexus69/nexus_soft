import React from "react";
import { TableRow, TableCell } from "../ui/Table";
import { Badge } from "../ui/Badge";
import Avatar from "../ui/Avatar";
import { DataTable } from "../ui/DataTable";
import { Eye, Pencil, Trash2, } from "lucide-react";
import { User } from "../../types";

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrador",
  asesor: "Asesor",
  freelancer: "Freelancer"
};

interface UserTableProps {
  users: User[];
  sortBy: string;
  sortOrder: "asc" | "desc";
  onSort: (field: string) => void;
  onViewDetail: (user: User) => void;
  onEdit: (user: User) => void;
  onDelete: (user: User) => void;
  /** Filas fantasma mientras llegan los datos. */
  loading?: boolean;
  /** Si el rol de quien mira puede editar/borrar un usuario: mismo patrón que
   *  ClientTable/ResponsablesTable, para que el botón no se muestre a quien
   *  el backend de todas formas va a rechazar con un 403. */
  canEdit: boolean;
  canDelete: boolean;
}

export const UserTable: React.FC<UserTableProps> = ({
  loading = false,
  users,
  sortBy,
  sortOrder,
  onSort,
  onViewDetail,
  onEdit,
  onDelete,
  canEdit,
  canDelete,
}) => {
  return (
    <DataTable
      label="Usuarios"
      columns={[
        { key: 'id', label: '#' },
        { key: 'name', label: 'Usuario', sortKey: 'name' },
        { key: 'role', label: 'Rol', sortKey: 'role' },
        { key: 'docType', label: 'Tipo de documento' },
        { key: 'docNumber', label: 'Documento' },
        { key: 'phone', label: 'Contacto' },
        { key: 'status', label: 'Estado', sortKey: 'status' },
        { key: 'actions', label: 'Acciones', align: 'right' },
      ]}
      rowCount={users.length}
      loading={loading}
      sort={{ key: sortBy, direction: sortOrder, onChange: onSort }}
      emptyMessage="No se encontraron usuarios registrados."
    >
      {users.map(user => (
        <TableRow key={user.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
          <TableCell className="py-3 px-4">
            <span className="text-xs font-mono font-bold text-slate-500">#{user.numero ?? user.id}</span>
          </TableCell>
          <TableCell className="py-3 px-4">
            <div className="flex items-center gap-3">
              <Avatar avatarUrl={user.avatar} name={user.name} size="md" />
              <div>
                <div className="font-medium text-slate-900 dark:text-white">{user.name}</div>
                <div className="text-xs text-slate-500">{user.email}</div>
              </div>
            </div>
          </TableCell>
          <TableCell className="py-3 px-4">
            <Badge variant={user.role === "admin" ? "purple" : user.role === "freelancer" ? "cyan" : "blue"}>
              {ROLE_LABELS[user.role] || user.role}
            </Badge>
          </TableCell>
          <TableCell className="py-3 px-4 text-slate-600 dark:text-slate-300">
            {user.docType || <span className="text-slate-500 italic">N/A</span>}
          </TableCell>
          <TableCell className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
            {user.docNumber}
          </TableCell>
          <TableCell className="py-3 px-4">
            <div className="text-xs text-slate-600 dark:text-slate-300">{user.phone || "Sin teléfono"}</div>
          </TableCell>
          <TableCell className="py-3 px-4">
            <Badge variant={user.status === "active" ? "success" : "danger"}>
              {user.status === "active" ? "Activo" : "Inactivo"}
            </Badge>
          </TableCell>
          <TableCell className="py-3 px-4 text-right">
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => onViewDetail(user)}
                className="p-1 text-slate-500 hover:text-blue-600 transition-colors"
                title="Ver detalle"
              >
                <Eye size={16} />
              </button>
              {canEdit && (
                <button
                  onClick={() => onEdit(user)}
                  className="p-1 text-slate-500 hover:text-amber-600 transition-colors"
                  title="Editar"
                >
                  <Pencil size={16} />
                </button>
              )}
              {canDelete && (
                <button
                  onClick={() => onDelete(user)}
                  className="p-1 text-slate-500 hover:text-red-600 transition-colors"
                  title="Eliminar"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          </TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
};
