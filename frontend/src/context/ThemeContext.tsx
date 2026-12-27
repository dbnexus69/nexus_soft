import { createContext, useContext, useEffect, useLayoutEffect, useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

interface ThemeContextType {
  isDarkMode: boolean;
  toggleDarkMode: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('nexus_dark_mode');
    if (saved !== null) {
      return saved === 'true';
    }
    // Default to light mode instead of OS preference to prevent unexpected dark mode behavior
    return false;
  });

  // La pantalla de entrada va siempre en claro, sin tocar la preferencia guardada. Se decide aquí y no en
  // `Login`: con dos efectos sobre la misma clase ganaba el último en correr, y eso dependía de si se
  // entraba directo a /login o por una redirección.
  const { pathname } = useLocation();
  const showDark = isDarkMode && !/^\/login\/?$/i.test(pathname);

  // Antes de pintar, para que al cambiar de ruta no se vea un instante el otro tema.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', showDark);
  }, [showDark]);

  useEffect(() => {
    localStorage.setItem('nexus_dark_mode', String(isDarkMode));
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode(!isDarkMode);
  };

  return (
    <ThemeContext.Provider value={{ isDarkMode, toggleDarkMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
