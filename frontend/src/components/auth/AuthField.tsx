import { InputHTMLAttributes, useId, useState } from 'react';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { Input } from '../ui/Form';

interface AuthFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon: LucideIcon;
}

/**
 * Un campo de la pantalla de entrada. No usa `FormField`, que solo une la etiqueta con hijos directos
 * y aquí el campo va envuelto junto al icono y el botón.
 */
export function AuthField({ label, icon: Icon, type = 'text', className = 'text-sm transition-all', ...props }: AuthFieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1 text-gray-700">{label}</label>
      <div className="relative group font-body">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors z-10">
          <Icon size={18} />
        </span>
        <Input
          {...props}
          id={id}
          type={isPassword && visible ? 'text' : type}
          className={`pl-12 ${isPassword ? 'pr-12' : 'pr-4'} py-3 bg-white border border-slate-200 rounded-2xl focus:border-primary focus:ring-4 focus:ring-primary/10 w-full ${className}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible(!visible)}
            aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            className="absolute right-4 top-1/2 -translate-y-1/2 rounded text-slate-400 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors z-10"
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    </div>
  );
}
