// La segunda línea de una dirección de Shopify en Panamá (5 dic 2026, pedido de Jhokser: al editar un pedido en Shopify salía «Falta el distrito»). Shopify no tiene un
// campo «distrito» aparte: lo guarda dentro de `address2`, después de un carácter invisible (U+2060). Lógica pura, con prueba.

const SEPARADOR = "\u2060";

const igual = (a: string, b: string) => a.trim().toLocaleLowerCase("es") === b.trim().toLocaleLowerCase("es");

/** Lo que se escribe en `address2`: el distrito (la misma ciudad) en Panamá; en otros países no hay distrito y queda vacía. */
export function segundaLineaConDistrito(pais: string | null | undefined, ciudad: string | null | undefined): string {
  const c = (ciudad ?? "").trim();
  return pais === "PA" && c ? `${SEPARADOR}${c}` : "";
}

/** Lo que `address2` suma a la dirección al leerla: el apartamento o la referencia y el distrito, sin repetir la ciudad (que ya va aparte). */
export function restoDeLaDireccion(segunda: unknown, ciudad: unknown): string {
  if (typeof segunda !== "string") return "";
  const c = typeof ciudad === "string" ? ciudad : "";
  return segunda
    .split(SEPARADOR)
    .map((p) => p.trim())
    .filter((p) => p && !(c && igual(p, c)))
    .join(", ");
}
