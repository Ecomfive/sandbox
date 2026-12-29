// Oferta VE › Lilibot (29 dic 2026). El bot de la tienda responde con lo que dicen sus «Campos de Bot» llamados «Producto 01» a «Producto 25» (falta el 10): cada uno es un texto con el nombre, una
// descripción corta, el PRECIO en bolívares, las promociones y, después de una línea de guiones bajos, la descripción completa. La API de Lilibot solo lee o escribe un campo por su número
// (`/accounts/bot_fields/{id}`): no hay una lista. Los números de abajo salen del panel (Campos Personalizados › Campos de Bot) y no son secretos.
//
// Cómo está escrito el precio (lo que se vio en los 24 campos): una línea «Precio: 39.189,00 bs Promoción: 2 por 67.193,46 bs y 3 por 89.597,82 bs», siempre entre la palabra «Precio:» y la línea de guiones
// bajos. Cambia la forma: «Promoción:» / «promoción:», «Bs» / «bs» / «BS», «2x1» en vez de «2 por …», y algunos traen comas o espacios de más («37,789,00 Bs», «33.589, 00Bs»). Por eso al poner un precio
// nuevo se reemplaza TODO el bloque, no un número suelto.

export const CAMPOS_PRODUCTO_LILIBOT: Readonly<Record<number, number>> = {
  1: 918804, 2: 793025, 3: 456238, 4: 799596, 5: 409630, 6: 104570, 7: 630211, 8: 411424, 9: 403101, 11: 199684, 12: 648942, 13: 399397,
  14: 495204, 15: 602337, 16: 445378, 17: 878213, 18: 746174, 19: 405854, 20: 793713, 21: 291246, 22: 35771, 23: 840260, 24: 341757, 25: 797332,
};

export interface PrecioDeCampo {
  /** El bloque tal como está escrito, de «Precio:» hasta antes de los guiones bajos. */
  bloque: string;
  /** El primer monto en bolívares del bloque, como está escrito («39.189,00»). */
  precio: string | null;
}

/** El bloque del precio de un «Producto NN», o null si el texto no lo trae. */
export function precioDeCampoLilibot(texto: string | null | undefined): PrecioDeCampo | null {
  const t = (texto ?? "").replace(/\s+/g, " ");
  // El bloque termina en la línea de guiones bajos o, si el campo no la trae (Producto 11), donde empieza la descripción. Si no se encuentra dónde termina, no se adivina.
  const m = t.match(/Precio:?[\s\S]*?(?=_{5,}|📋|Descripci[oó]n completa)/i);
  if (!m) return null;
  const bloque = m[0].trim();
  if (bloque.length > 300) return null;
  const monto = bloque.match(/(\d[\d.,]*(?:\s\d{2})?)\s*bs\b/i);
  return { bloque, precio: monto ? monto[1].replace(/\s+/g, "") : null };
}

/** El nombre del producto de un campo: lo que sigue a «Nombre del producto:» o, si no está, el comienzo del texto. */
export function nombreDeCampoLilibot(texto: string | null | undefined): string {
  const crudo = (texto ?? "").trim();
  // Si el campo trae saltos de línea, el nombre es la primera línea; si no, se corta donde empieza la descripción.
  const primera = crudo.split(/\r?\n/).map((x) => x.trim()).find(Boolean) ?? "";
  const t = (primera && primera.length <= 160 ? primera : crudo).replace(/\s+/g, " ").trim();
  const m = t.match(/Nombre del producto:\s*(.+?)(?=\s(?:Un|Una|Este|Esta|El|La|Ideal|Fórmula|Descubre|Ejercita|Herramienta|Fragancia|Suplemento premium|Potente|¡?Alivio)\b|$)/);
  const oracion = m ? null : t.match(/^(.+?[!?.])\s+(?=[A-ZÁÉÍÓÚÑ¡¿])/);
  const base = (m ? m[1] : (oracion ? oracion[1] : t)).replace(/^[^\p{L}\p{N}]+/u, "").replace(/[^\p{L}\p{N}.)»”"™®!?+]+$/u, "");
  return base.length > 90 ? `${base.slice(0, 87)}…` : base;
}
