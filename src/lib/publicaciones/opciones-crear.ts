import { BODEGAS_CONOCIDAS_POR_PAIS, esBodegaDropi } from "./automatico";
import type { OpcionesCrear } from "./crear-dropi";
import type { ProductoProveedor } from "./sincronizar-dropi";

/** Lo que el formulario de publicar en Dropi puede ofrecer: las categorías de nuestros productos en Dropi y las bodegas del proveedor (no la B280, que es de Dropi). */
export function opcionesParaCrear(productos: Iterable<ProductoProveedor>, codigoPais: string): OpcionesCrear {
  const categorias = new Set<string>();
  const bodegas = new Map<number, string>();
  for (const b of BODEGAS_CONOCIDAS_POR_PAIS[codigoPais.toUpperCase()] ?? []) bodegas.set(b.id, b.nombre);
  for (const p of productos) {
    for (const c of p.categorias) if (c.trim()) categorias.add(c.trim());
    for (const b of p.bodegas) if (!esBodegaDropi(b.id)) bodegas.set(b.id, b.nombre);
  }
  return {
    categorias: [...categorias].sort((a, b) => a.localeCompare(b, "es")),
    bodegas: [...bodegas].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.id - b.id),
  };
}
