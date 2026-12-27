import { useAuth } from '../../context/AuthContext';
import { Button } from './Button';

/** El servidor no contestó al comprobar la sesión: puede seguir viva, así que se reintenta en vez de pedir la contraseña. */
export function SessionCheckError() {
  const { retrySessionCheck, logout } = useAuth();
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-light p-6 font-body">
      <div role="alert" className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-bold text-gray-800">No pudimos conectar con el servidor</h1>
        <p className="text-sm text-gray-600">Tu sesión puede seguir abierta. Revisa tu conexión y vuelve a intentarlo.</p>
        <div className="flex justify-center gap-3">
          <Button type="button" onClick={retrySessionCheck}>Reintentar</Button>
          <Button type="button" variant="outline" onClick={logout}>Cerrar sesión</Button>
        </div>
      </div>
    </main>
  );
}
