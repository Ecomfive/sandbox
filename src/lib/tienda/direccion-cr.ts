// El cambio de dirección de Costa Rica (19 dic 2026, pedido de Hernán): provincia, cantón y distrito de la lista de Drop (`geografia-cr.ts`) y la dirección exacta.
// Se cambia solo en Shopify e iComfly; en Drop queda pendiente para «Actualizar en Drop» (extensión). Puro y con prueba.

import { cantonCR, distritoCR, provinciaCR } from "./geografia-cr";

export interface DireccionCR {
  provincia: string;
  canton: string;
  distrito: string;
  direccion: string;
}

/** Lee lo que manda la ficha: los lugares deben ser de la lista de Drop (se devuelven con su nombre exacto) y la dirección de 5 a 255 letras. */
export function leerDireccionCR(entrada: unknown): DireccionCR | { error: string } {
  const o = entrada && typeof entrada === "object" ? (entrada as Record<string, unknown>) : {};
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const provincia = provinciaCR(s(o.provincia));
  if (!provincia) return { error: "Elige la provincia." };
  const canton = cantonCR(provincia, s(o.canton));
  if (!canton) return { error: `Elige el cantón de ${provincia}.` };
  const distrito = distritoCR(provincia, canton, s(o.distrito));
  if (!distrito) return { error: `Elige el distrito de ${canton}.` };
  // Solo se quitan los espacios de los extremos y los saltos de línea: lo de adentro queda como lo escribió la asesora.
  const direccion = s(o.direccion).replace(/[\r\n]+/g, " ").trim();
  if (direccion.length < 5) return { error: "Escribe la dirección exacta (al menos 5 letras)." };
  if (direccion.length > 255) return { error: "La dirección es muy larga (máximo 255 letras)." };
  return { provincia, canton, distrito, direccion };
}

/** «Puntarenas › Esparza › Macacona · 100 m este…»: cómo se muestra un cambio en la cronología y en la lista de pendientes. */
export function textoDireccionCR(d: { provincia?: string | null; canton?: string | null; distrito?: string | null; direccion?: string | null }): string {
  const lugar = [d.provincia, d.canton, d.distrito].map((x) => (x ?? "").trim()).filter(Boolean).join(" › ");
  return [lugar, (d.direccion ?? "").trim()].filter(Boolean).join(" · ") || "sin dirección";
}

/** Si lo que Drop muestra después de guardar es lo pedido (sin tildes, mayúsculas ni espacios de más: Drop puede ordenarlos). */
export function mismaDireccionCR(a: Partial<DireccionCR>, b: Partial<DireccionCR>): boolean {
  const n = (s: string | null | undefined) =>
    (s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  return n(a.provincia) === n(b.provincia) && n(a.canton) === n(b.canton) && n(a.distrito) === n(b.distrito) && n(a.direccion) === n(b.direccion);
}
