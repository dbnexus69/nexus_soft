import { useEffect, useState } from "react";
import { Input } from "../../../ui/Form";
import { parseImporte, MENSAJES } from "../../../../utils/ticketRules";

/** Un importe en formato colombiano: «1.500,75» (punto de miles, coma decimal, hasta 2 decimales). */
export function formatearImporte(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "";
  return valor.toLocaleString("es-CO", { minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping: true });
}

interface ImporteInputProps {
  value: number | null | undefined;
  /** Recibe el número si el texto es un importe válido; `NaN` si el texto no es un importe; `null` si está vacío. */
  onChange: (valor: number | null) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * El campo de un importe del tiquete (spec 076, D3): escribe texto colombiano y lo entrega como número. Mientras el
 * texto no es un importe válido, avisa debajo y no lo entrega; al salir del campo, muestra el número con su formato.
 */
export function ImporteInput({ value, onChange, id, disabled, placeholder = "0", className = "" }: ImporteInputProps) {
  const [texto, setTexto] = useState(formatearImporte(value));
  const [enFoco, setEnFoco] = useState(false);

  // Un cambio de fuera (otro servicio, una corrección) se refleja mientras no se está escribiendo aquí. `NaN` es el
  // texto inválido que se escribió aquí: se conserva para que siga a la vista con su aviso al salir del campo.
  useEffect(() => {
    if (!enFoco && !Number.isNaN(value)) setTexto(formatearImporte(value));
  }, [value, enFoco]);

  const invalido = texto.trim() !== "" && !parseImporte(texto).ok;

  return (
    <div>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        className={className}
        value={texto}
        aria-invalid={invalido}
        onFocus={() => setEnFoco(true)}
        onBlur={() => {
          setEnFoco(false);
          if (!invalido) setTexto(formatearImporte(value));
        }}
        onChange={(e) => {
          const nuevo = e.target.value;
          setTexto(nuevo);
          // Vacío → null (obligatorio); texto que no es un importe → NaN (formato); importe válido → número.
          if (nuevo.trim() === "") {
            onChange(null);
            return;
          }
          const resultado = parseImporte(nuevo);
          onChange(resultado.ok ? resultado.value : NaN);
        }}
      />
      {invalido && (
        <p role="alert" className="text-xs text-red-500 mt-1 font-medium">
          Debe ser un {MENSAJES.importe}.
        </p>
      )}
    </div>
  );
}
