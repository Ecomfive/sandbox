// «Editar nota de Shopify» (14 dic 2026, pedido de Jhokser): la nota del pedido en Shopify (la que escribe el cliente en la compra, el bot o una asesora) se
// puede corregir desde la ficha. Reglas puras, con prueba. La nota de Shopify es una sola; las «Notas del equipo» del pedido son aparte y nunca se mandan.

/** Hasta cuántos caracteres se deja la nota de Shopify desde el sistema (Shopify admite 5.000; la nota sale impresa en el ticket de despacho: corta es mejor). */
export const MAX_NOTA_SHOPIFY = 2000;

/** Los saltos de línea de Shopify pueden venir como «\r\n»: para comparar y guardar se usa siempre «\n», sin espacios sobrantes en los extremos. */
export function normalizarNota(n: string | null | undefined): string {
  return (n ?? "").replace(/\r\n?/g, "\n").trim();
}

/** Si dos notas dicen lo mismo (sin contar saltos de línea distintos ni espacios en los extremos). */
export function mismaNota(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizarNota(a) === normalizarNota(b);
}

/** La nota que escribe la persona: texto, sin pasar del tope (se puede dejar vacía para borrarla). */
export function leerNotaNueva(x: unknown): { nota: string } | { error: string } {
  if (typeof x !== "string") return { error: "La nota no es válida." };
  const nota = normalizarNota(x);
  if (nota.length > MAX_NOTA_SHOPIFY) return { error: `La nota pasa de ${MAX_NOTA_SHOPIFY} caracteres: acórtala.` };
  return { nota };
}

const corta = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** La línea de la cronología del pedido: qué quedó y cómo era antes. */
export function lineaCambioNota(antes: string | null | undefined, despues: string): string {
  const a = normalizarNota(antes).replace(/\s*\n\s*/g, " / ");
  const d = normalizarNota(despues).replace(/\s*\n\s*/g, " / ");
  const antesTxt = a ? `«${corta(a, 300)}»` : "sin nota";
  return d ? `Nota de Shopify cambiada: «${corta(d, 300)}» (antes: ${antesTxt})` : `Nota de Shopify borrada (antes: ${antesTxt})`;
}
