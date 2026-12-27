import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Dónde pintar la zona activa de 32×32 que abre el calendario de `DatePicker` y `DateTimePicker`, y hacia qué lado
 * abrirlo. La zona vive en un portal a `document.body` (para que una modal con scroll no recorte el calendario), así
 * que sus coordenadas son de ventana y hay que volver a medirlas cada vez que el campo puede haberse movido: al
 * cambiar el tamaño de la ventana, al hacer scroll (también el del cuerpo de una modal, en captura) y cuando cambia
 * la página (un tramo que se agrega, un aviso que aparece). Si no, la zona queda sobre la posición vieja y abre el
 * calendario encima de otro campo.
 *
 * Todos los calendarios comparten un solo `MutationObserver`, un solo par de escuchas y un solo frame: con veinte
 * campos en pantalla, un cambio del DOM es una pasada de medición, no veinte observadores leyendo el layout por su
 * cuenta. Cada campo solo vuelve a pintarse si su posición o su dirección cambian de verdad.
 */

// Alto aproximado del calendario de un mes (cabecera + días + margen), para decidir de qué lado abrirlo.
const CALENDAR_HEIGHT = 340;

type Measure = () => void;
const measures = new Set<Measure>();
let frame: number | null = null;
let observer: MutationObserver | null = null;

const nextFrame = (fn: () => void): number =>
  typeof requestAnimationFrame === "function" ? requestAnimationFrame(fn) : (setTimeout(fn, 16) as unknown as number);
const cancelFrame = (id: number) =>
  typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id);

function scheduleAll() {
  if (frame !== null) return;
  frame = nextFrame(() => {
    frame = null;
    measures.forEach(measure => measure());
  });
}

function subscribe(measure: Measure) {
  measures.add(measure);
  if (measures.size > 1) return;
  window.addEventListener("resize", scheduleAll);
  window.addEventListener("scroll", scheduleAll, true);
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(scheduleAll);
    // Solo lo que mueve un campo: nodos que entran o salen y cambios de clase, estilo u ocultación.
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
  }
}

function unsubscribe(measure: Measure) {
  measures.delete(measure);
  if (measures.size > 0) return;
  window.removeEventListener("resize", scheduleAll);
  window.removeEventListener("scroll", scheduleAll, true);
  observer?.disconnect();
  observer = null;
  if (frame !== null) { cancelFrame(frame); frame = null; }
}

export type PopoverAnchor = { top: number; left: number };

/** Marca de la zona activa (en `DatePicker`/`DateTimePicker`): se salta al buscar qué hay debajo de un punto. */
export const CALENDAR_ZONE_ATTR = "data-calendar-zone";

/**
 * Si en el centro de la zona se ve el propio campo. La zona vive en un portal por encima de todo (z-[300]): sin esto,
 * la de un campo de la página quedaba ENCIMA de una modal abierta, y un clic en la modal justo sobre ese punto abría
 * el calendario de atrás. Lo mismo con un campo recortado por el scroll de su contenedor. Sin `elementsFromPoint`
 * (jsdom), se da por visible.
 */
function isVisibleAt(wrapper: HTMLElement, x: number, y: number): boolean {
  if (typeof document.elementsFromPoint !== "function") return true;
  const top = document.elementsFromPoint(x, y).find(el => !el.closest(`[${CALENDAR_ZONE_ATTR}]`));
  return !top || wrapper.contains(top);
}

/**
 * `fixedDirection`: quien la decide ya (no se calcula). Sin ella, «up» si abajo no cabe el calendario y arriba hay
 * más sitio; `initialDirection` es la de antes de la primera medición.
 */
export function usePopoverAnchor(
  wrapperRef: RefObject<HTMLElement | null>,
  { fixedDirection, initialDirection = "down" }: { fixedDirection?: "up" | "down"; initialDirection?: "up" | "down" } = {},
) {
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [autoDirection, setAutoDirection] = useState<"up" | "down">(initialDirection);

  useLayoutEffect(() => {
    const measure = () => {
      const wrapper = wrapperRef.current;
      const rect = wrapper?.getBoundingClientRect();
      if (!wrapper || !rect) return;
      // 32×32, igual que el icono que se ve: 4px del borde derecho y centrado en el alto del campo.
      const top = rect.top + (rect.height - 32) / 2;
      const left = rect.right - 36;
      // Tapado (por una modal) o fuera de la vista: sin zona activa, que no robe el clic de lo que está encima.
      if (!isVisibleAt(wrapper, left + 16, top + 16)) setAnchor(null);
      else setAnchor(prev => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
      if (fixedDirection) return;
      const below = window.innerHeight - rect.bottom;
      setAutoDirection(below < CALENDAR_HEIGHT && rect.top > below ? "up" : "down");
    };
    measure();
    subscribe(measure);
    // El campo suele montar dentro de la animación de entrada de la modal (150 ms): mientras escala, su posición no
    // es la de reposo. Una segunda medición tras la animación la corrige antes de que se abra el calendario.
    const afterModal = setTimeout(measure, 350);
    return () => {
      clearTimeout(afterModal);
      unsubscribe(measure);
    };
  }, [wrapperRef, fixedDirection]);

  return { anchor, direction: fixedDirection ?? autoDirection };
}
