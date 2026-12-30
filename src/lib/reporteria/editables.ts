// Reportería: lo que el equipo de seguimiento y control escribe a mano en la ficha de un pedido. El estado, la entrega y el pago no están: los llevan
// Shopify, el reparto, Servientrega y quien concilia.

import { EDITABLES, type CampoEditable } from "@/lib/ventas/reporteria";
import type { ManualRep } from "./tipos";

const FUERA = new Set(["preparacion", "verificado"]);
export const EDITABLES_FICHA: (CampoEditable & { columna: keyof ManualRep })[] = EDITABLES.filter((e) => !FUERA.has(e.columna)) as (CampoEditable & { columna: keyof ManualRep })[];
export const editableDeFicha = (columna: unknown) => EDITABLES_FICHA.find((e) => e.columna === columna) ?? null;

const EXTRA: Record<string, string> = { acreditado: "Acreditación", cierre_mes: "Cierre del mes", pago_anticipado: "Pago por adelantado", preparacion: "Preparación", verificado: "Verificado" };
/** Los que dicen lo que cuesta el envío: no los ve ni los cambia quien no ve los costos. */
export const CAMPOS_DE_COSTO: ReadonlySet<string> = new Set(["monto_envio", "monto_envio_se", "costo_envio"]);

export const nombreDeCampo = (columna: string) => EDITABLES_FICHA.find((e) => e.columna === columna)?.etiqueta ?? EXTRA[columna] ?? columna;

export const comoTexto = (v: unknown) => (v === null || v === undefined || v === "" ? null : typeof v === "boolean" ? (v ? "Sí" : "No") : String(v));

/** El motivo de un cambio a mano: obligatorio, de 3 a 500 letras. */
export function motivoValido(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t.length >= 3 ? t.slice(0, 500) : null;
}
