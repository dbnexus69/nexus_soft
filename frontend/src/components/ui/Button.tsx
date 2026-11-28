import { ButtonHTMLAttributes, forwardRef } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'outline' | 'create';
  size?: 'sm' | 'md' | 'lg' | 'icon' | 'create';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'primary', size = 'md', children, ...props }, ref) => {
    // El foco se ve con un anillo sólido de 2 px separado del botón, y solo al llegar con el teclado
    // (`focus-visible`). Antes era un halo de 4 px al 15 % de opacidad —o gris claro al 50 %— que casi no
    // se distinguía del fondo: la guía pide al menos 2 px con contraste 3:1.
    // Plano, sin degradado, sombra de color ni escala al pasar el puntero (spec 064, reglas 4, 6 y 7): un
    // botón cambia de color al pasar por encima y nada más. `create` tiene el mismo aspecto que `primary`
    // y solo conserva su tamaño fijo.
    const baseStyles = 'inline-flex items-center justify-center rounded-lg font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary dark:focus-visible:ring-highlight dark:focus-visible:ring-offset-slate-900 disabled:opacity-50 disabled:cursor-not-allowed font-body';

    // En oscuro `primary` es un gris azulado claro (#8D99AE) y el blanco encima no llega a 3:1: el botón
    // pasa a slate-700, como ya hacía `create`.
    const primary = 'bg-primary hover:bg-primary-dark text-white dark:bg-slate-700 dark:hover:bg-slate-600';
    const variants = {
      primary,
      secondary: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700/80',
      // El blanco necesita 4,5:1 con texto de 14 px: rose-600 da 4,7:1, pero emerald
      // necesita -700 (5,5:1); emerald-600 se queda en 3,8:1.
      danger: 'bg-rose-600 hover:bg-rose-700 text-white',
      success: 'bg-emerald-700 hover:bg-emerald-800 text-white',
      create: primary,
      // El botón de contorno iba con el fondo al 40 %, que sobre una tarjeta
      // blanca es un blanco lechoso: ni transparente ni sólido. Un botón de
      // contorno no tiene fondo propio —esa es su definición— y así se apoya
      // limpio sobre cualquier superficie.
      outline: 'border border-slate-200 dark:border-slate-800 bg-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
    };

    const sizes = {
      sm: 'px-3 py-1.5 text-xs',
      md: 'px-5 py-2 text-sm',
      lg: 'px-6 py-3 text-base',
      icon: 'h-10 w-10 p-0 text-sm',
      create: 'h-11 w-56 max-w-full shrink-0 gap-2 whitespace-nowrap px-4 text-sm'
    };

    return (
      <button
        ref={ref}
        className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
