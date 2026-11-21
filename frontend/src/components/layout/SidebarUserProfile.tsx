import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building, ChevronsUpDown, LogOut } from 'lucide-react';
import Avatar from '../ui/Avatar';
import type { PerfilVisible } from '../../context/AuthContext';

interface SidebarUserProfileProps {
  profile: PerfilVisible | null;
  /** Riel contraído de escritorio: solo el avatar, y el menú se abre a la derecha. */
  isCollapsed: boolean;
  onLogoutClick: () => void;
  /** Se llama al ir a «Mi empresa», para cerrar el cajón en móvil. */
  onNavigate?: () => void;
}

/** Primer nombre y primer apellido, contando con dos apellidos. */
function getShortName(name?: string) {
  if (!name) return '';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 4) return `${parts[0]} ${parts[2]}`;
  if (parts.length === 3) return `${parts[0]} ${parts[1]}`;
  return name;
}

/**
 * Quién opera y su menú (spec 052): «Mi empresa» y «Cerrar sesión». Es un
 * botón que despliega un panel (`aria-expanded`/`aria-controls`); se cierra con
 * Escape, que devuelve el foco al botón, y con un clic fuera.
 */
export function SidebarUserProfile({ profile, isCollapsed, onLogoutClick, onNavigate }: SidebarUserProfileProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const name = profile?.nombre || 'Usuario';

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-controls={menuId}
        className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-nav-hover motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-accent ${
          isCollapsed ? 'justify-center' : ''
        }`}
      >
        <Avatar src={profile?.avatar} name={name} size="sm" className="!border-nav-line" />
        <span className={isCollapsed ? 'sr-only' : 'min-w-0 flex-1'}>
          <span className="block truncate text-sm font-semibold text-nav-fg">{getShortName(profile?.nombre)}</span>
          <span className="block text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{profile?.rol}</span>
        </span>
        {!isCollapsed && <ChevronsUpDown size={16} aria-hidden="true" className="shrink-0 text-nav-subtle" />}
      </button>

      {isOpen && (
        <div
          id={menuId}
          className={`absolute z-[60] rounded-2xl border border-nav-line bg-nav p-2 shadow-xl shadow-slate-900/10 dark:shadow-black/50 ${
            isCollapsed ? 'bottom-0 left-full ml-3 w-56' : 'bottom-full left-0 right-0 mb-2'
          }`}
        >
          <div className="mb-1 border-b border-nav-line px-2 pb-3 pt-1">
            <p className="truncate text-sm font-semibold text-nav-fg">{profile?.nombre}</p>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{profile?.rol}</p>
            {profile?.detalle && <p className="mt-1 truncate text-xs text-nav-subtle">{profile.detalle}</p>}
          </div>
          {/* Mi empresa la ve cualquiera de la agencia; editarla es del admin (spec 011). */}
          <Link
            to="/empresa"
            onClick={() => {
              setIsOpen(false);
              onNavigate?.();
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold text-nav-muted transition-colors hover:bg-nav-hover hover:text-nav-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-nav-accent"
          >
            <Building size={16} aria-hidden="true" />
            Mi empresa
          </Link>
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onLogoutClick();
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-600 dark:focus-visible:outline-rose-400"
          >
            <LogOut size={16} aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}
