import { MAX_PRODUCT_VOUCHERS } from "../../../types";

/** Un voucher elegido en el asistente, todavía en el navegador: se sube tras crear la venta (spec 061). */
export interface PendingVoucher { name: string; base64: string }

// El límite por archivo del middleware de subida del servidor (`middleware/upload.js`).
const MAX_BYTES = 5 * 1024 * 1024;

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("lectura vacía")));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/**
 * Agrega los archivos elegidos a los vouchers de una línea, con las reglas del servidor (spec 061): hasta 5 por
 * línea y 5 MB por archivo. Un nombre repetido se omite. Lo que no cabe se avisa por `onError` y no se agrega.
 */
export async function addVoucherFiles(
  current: PendingVoucher[], files: FileList | null, onError?: (message: string) => void,
): Promise<PendingVoucher[]> {
  const next = [...current];
  for (const file of Array.from(files || [])) {
    if (next.some((v) => v.name === file.name)) continue;
    if (next.length >= MAX_PRODUCT_VOUCHERS) {
      onError?.(`Máximo ${MAX_PRODUCT_VOUCHERS} vouchers por servicio`);
      break;
    }
    if (file.size > MAX_BYTES) {
      onError?.(`«${file.name}» pesa más de 5 MB`);
      continue;
    }
    next.push({ name: file.name, base64: await readAsDataUrl(file) });
  }
  return next;
}
