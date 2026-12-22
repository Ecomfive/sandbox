// Adónde lleva el clic en un producto de la competencia (22 dic 2026, pedido de Hernán: «poder dar click para que me dirija al producto de ese proveedor»).
// Drop tiene una página por producto; Dropi, Effi y Dunamixfy solo tienen una por proveedor (o un catálogo), así que ahí se llega a lo que vende ese proveedor.
// Sin base ni React, con prueba.

import type { Plataforma } from "@/lib/competencia/donde-se-vende";

/** El dominio de Dropi de cada país (Venezuela es app.dropi.com.ve). */
const DOMINIO_DROPI: Record<string, string> = { PA: "pa", CR: "cr", MX: "mx", CO: "co", VE: "com.ve" };

export const CATALOGO_DROP = "https://app.soydrop.com/dropshipping";
export const MARKETPLACE_DUNAMIXFY = "https://dunamixfy.cr/marketplace";

export interface DatosEnlace {
  plataforma: Plataforma;
  /** El código del país («PA», «CR»…). */
  pais: string;
  proveedor: string;
  /** El ID del producto en su plataforma (Drop: el de 24 caracteres). */
  productoId?: string | null;
  /** El ID del proveedor en su plataforma (Dropi, Effi). */
  proveedorId?: string | number | null;
}

/** La dirección y si lleva al producto mismo o a la página de su proveedor; `null` si no hay a dónde llevar. */
export function enlaceCompetencia(d: DatosEnlace): { url: string; alProducto: boolean } | null {
  switch (d.plataforma) {
    case "drop":
      return d.productoId && /^[0-9a-f]{24}$/.test(d.productoId) ? { url: `${CATALOGO_DROP}/product/${d.productoId}`, alProducto: true } : { url: CATALOGO_DROP, alProducto: false };
    case "dropi": {
      const dominio = DOMINIO_DROPI[d.pais];
      if (!dominio || d.proveedorId === null || d.proveedorId === undefined || d.proveedorId === "") return null;
      return { url: `https://app.dropi.${dominio}/dashboard/provider/${d.proveedorId}/${encodeURIComponent(d.proveedor.trim().toUpperCase())}`, alProducto: false };
    }
    case "effi":
      return d.proveedorId ? { url: `https://effi.com.co/app/articulo_dropshipping?proveedor=${encodeURIComponent(String(d.proveedorId))}`, alProducto: false } : null;
    case "dunamixfy":
      return { url: MARKETPLACE_DUNAMIXFY, alProducto: false };
    default:
      return null;
  }
}
