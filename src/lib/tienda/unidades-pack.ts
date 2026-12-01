// Gestión de tienda › a qué producto va una línea de pedido según sus unidades (30 nov 2026, regla de Jhokser). La cantidad del pedido no se toca: las unidades las dice el producto al que va unida
// la línea (el pack de 2 descuenta 2; el producto individual, 1).
//
//   · Cantidad 2 o más: ya son unidades → producto individual (nunca el pack, que las duplicaría).
//   · Cantidad 1 en un «2x1» o «pack de 2»: son 2 → pack de 2 (si el producto tiene uno).
//   · Un 3x1 y demás con el producto individual: las unidades de la cantidad.
//
// La misma regla vive en SQL (`ven_completar_lineas`, migración 0378). Lógica pura, con prueba.

export interface PacksDeDos {
  /** Pack de 2 → su producto individual. */
  baseDe: Map<string, string>;
  /** Producto individual → su pack de 2 (si tiene varios, el de id menor, como en SQL). */
  packDe: Map<string, string>;
}

export const NOMBRE_DE_DOS = /\b2\s*x\s*1\b|compra\s*1\s*y\s*lleva|lleva\s*1\s*gratis|\bpack\s*(?:de\s*)?-?\s*2\b/i;

/** Los packs de 2 del catálogo: los combos de un solo componente con dos unidades. */
export function packsDeDos(componentes: readonly { comboId: string; componenteId: string; cantidad: number }[]): PacksDeDos {
  const porCombo = new Map<string, { componenteId: string; cantidad: number }[]>();
  for (const c of componentes) porCombo.set(c.comboId, [...(porCombo.get(c.comboId) ?? []), c]);
  const baseDe = new Map<string, string>();
  const packDe = new Map<string, string>();
  for (const [comboId, cs] of [...porCombo].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (cs.length !== 1 || cs[0].cantidad !== 2) continue;
    baseDe.set(comboId, cs[0].componenteId);
    if (!packDe.has(cs[0].componenteId)) packDe.set(cs[0].componenteId, comboId);
  }
  return { baseDe, packDe };
}

/** El producto al que debe ir una línea que, por su SKU o su nombre, es de `destino`. */
export function productoSegunUnidades(destino: string, cantidad: number, nombre: string, packs: PacksDeDos): string {
  if (cantidad >= 2) return packs.baseDe.get(destino) ?? destino;
  return NOMBRE_DE_DOS.test(nombre) ? (packs.packDe.get(destino) ?? destino) : destino;
}
