// La segunda línea de una dirección de Shopify (5 dic 2026). En Panamá, el editor de Shopify tiene un campo «Distrito» que Shopify guarda aparte: en `address2` solo se ve
// junto al apartamento («Edificio, Distrito») y **no se puede llenar escribiendo en `address2`** (probado: lo escrito cae en «Apartamento»). Lógica pura, con prueba.

const igual = (a: string, b: string) => a.trim().toLocaleLowerCase("es") === b.trim().toLocaleLowerCase("es");

/** Lo que `address2` suma a la dirección al leerla: el apartamento o la referencia (y el distrito si es otro), sin repetir la ciudad, que ya va aparte. */
export function restoDeLaDireccion(segunda: unknown, ciudad: unknown): string {
  if (typeof segunda !== "string") return "";
  const c = typeof ciudad === "string" ? ciudad : "";
  const partes = segunda
    .split(",")
    .map((p) => p.replace(/\u2060/g, "").trim())
    .filter(Boolean);
  while (partes.length && c && igual(partes[partes.length - 1], c)) partes.pop();
  return partes.join(", ");
}
