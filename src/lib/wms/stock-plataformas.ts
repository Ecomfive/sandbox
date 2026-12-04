/**
 * Lo que hay de cada producto en las plataformas (6 nov 2026 en Costa Rica, pedido de Hernán; en todos los países desde el 7 nov): Dropi, Effi y Drop. Las lecturas
 * ya estaban (`dropi_productos_proveedor`, `effi_publicaciones`, `drop_publicaciones`), pero cada una en su módulo, y las bodegas externas de Inventario salían en cero
 * porque `wms_stock` no las recibe. Aquí se juntan por producto, sin escribir nada: es una vista de lo último que se leyó. Lógica pura, con prueba.
 */

import { esBodegaDropi } from "@/lib/publicaciones/automatico";
import { idsDeDropi } from "@/lib/publicaciones/sincronizar-dropi";

export type Plataforma = "dropi" | "effi" | "drop" | "dunamixfy" | "droplatam";

/** Drop es la bodega y Boxfull quien entrega: son lo mismo (Hernán, 6 nov 2026). */
export const ETIQUETA_PLATAFORMA: Record<Plataforma, string> = { dropi: "Dropi", effi: "Effi", drop: "Drop", dunamixfy: "Dunamixfy", droplatam: "Droplatam" };

/** Una publicación con su stock, para la ficha del producto. */
export interface LineaPlataforma {
  plataforma: Plataforma;
  /** Su ID en la plataforma (Dropi, Effi) o su código (Drop). */
  id: string;
  nombre: string;
  unidades: number;
  /** Dropi: lo de una bodega que no es la de Dropi, solo referencial; Effi: lo de la bodega de garantías. No suma al total. */
  aparte: number;
  /** Drop: de `unidades`, cuántas son exclusivas de un cliente (12 nov 2026). */
  exclusivo?: number;
}

export interface StockPlataformas {
  dropi: number;
  effi: number;
  drop: number;
  dunamixfy: number;
  droplatam: number;
  total: number;
  lineas: LineaPlataforma[];
}

/** Cuándo se leyó cada plataforma por última vez. */
export type LecturasPlataformas = Record<Plataforma, string | null>;

export interface PublicacionDropi {
  sku_maestro_id: string;
  dropi_id: string | null;
  nombre: string;
  estado_publicacion: string | null;
}
export interface ProductoDropi {
  dropi_producto_id: number;
  stock: number | null;
  bodegas: { id: number; stock: number }[] | null;
  leido_en: string | null;
  /** Sus variaciones con el stock de cada una por bodega (un producto con colores, tallas…); null si no tiene o la lectura no las trajo. */
  variaciones?: { firma: string; bodegas: { id: number; stock: number }[] }[] | null;
}

/** Una variación de Dropi vinculada a su variante de Producto (migración 0261). */
export interface VinculoVariacion {
  dropi_producto_id: number;
  firma: string;
  sku_maestro_id: string;
}
export interface PublicacionEffi {
  sku_maestro_id: string | null;
  effi_id: string | number;
  nombre: string;
  stock_principal: number | null;
  stock_garantias: number | null;
  en_effi: boolean;
  ultima_vez: string | null;
}
/** Un producto de Dunamixfy (migración 0264, 9 nov 2026): su stock en nuestra bodega allá, solo de los inventarios activos. */
export interface PublicacionDunamixfy {
  sku_maestro_id: string | null;
  dunamixfy_id: string;
  nombre: string;
  stock: number | null;
  en_dunamixfy: boolean;
  ultima_vez: string | null;
}
/** Un producto de Droplatam (migración 1004, 4 dic 2026): su stock en la cuenta de proveedor ECOMFIVE de Droplatam (México). */
export interface PublicacionDroplatam {
  sku_maestro_id: string | null;
  dropi_id: string;
  nombre: string;
  stock: number | null;
  en_droplatam: boolean;
  archivado?: boolean;
  ultima_vez: string | null;
}
export interface PublicacionDrop {
  sku_maestro_id: string | null;
  codigo: string | null;
  nombre: string;
  inventario: number | null;
  /** Lo que Drop guarda aparte para clientes (migración 0277): también es stock nuestro en Drop. */
  inventario_exclusivo?: number | null;
  en_drop: boolean;
  ultima_vez: string | null;
}

const masReciente = (fechas: (string | null)[]) => fechas.reduce<string | null>((a, f) => (f && (!a || f > a) ? f : a), null);

/**
 * Junta las tres lecturas por producto. En Dropi solo cuenta lo de la bodega de Dropi del país (B280 en Panamá, B15 en Costa Rica, B49 en México): lo de otra es referencial, se pone a mano para la publicación y no es stock de
 * verdad (5 nov 2026, Alcides). Un ID de Dropi cuenta una sola vez, aunque dos publicaciones lo tengan. Effi cuenta su bodega Principal; las de las tiendas son de cada
 * dropshipper y aquí no llegan. Lo que ya no está en Effi o en Drop no cuenta. Un producto sin nada en ninguna plataforma no sale.
 */
export function armarStockPlataformas(entrada: {
  dropi: PublicacionDropi[];
  productosDropi: ProductoDropi[];
  effi: PublicacionEffi[];
  drop: PublicacionDrop[];
  dunamixfy?: PublicacionDunamixfy[];
  droplatam?: PublicacionDroplatam[];
  vinculos?: VinculoVariacion[];
}): {
  porProducto: Map<string, StockPlataformas>;
  lecturas: LecturasPlataformas;
} {
  const porProducto = new Map<string, StockPlataformas>();
  const agregar = (sku: string, l: LineaPlataforma) => {
    const x = porProducto.get(sku) ?? { dropi: 0, effi: 0, drop: 0, dunamixfy: 0, droplatam: 0, total: 0, lineas: [] };
    x[l.plataforma] += l.unidades;
    x.total += l.unidades;
    x.lineas.push(l);
    porProducto.set(sku, x);
  };

  const productos = new Map(entrada.productosDropi.map((p) => [p.dropi_producto_id, p]));
  const vinculoDe = new Map((entrada.vinculos ?? []).map((v) => [`${v.dropi_producto_id}|${v.firma}`, v.sku_maestro_id]));
  const vistos = new Set<number>();
  for (const p of entrada.dropi) {
    if (p.estado_publicacion === "borrador") continue;
    for (const id of idsDeDropi(p.dropi_id)) {
      const producto = productos.get(id);
      if (!producto || vistos.has(id)) continue;
      vistos.add(id);
      const bodegas = Array.isArray(producto.bodegas) ? producto.bodegas : null;
      let unidades = (bodegas ?? []).filter((b) => esBodegaDropi(b.id)).reduce((t, b) => t + Number(b.stock ?? 0), 0);
      // Sin el detalle por bodega no se sabe dónde está: el total queda como referencial.
      let aparte = bodegas ? bodegas.filter((b) => !esBodegaDropi(b.id)).reduce((t, b) => t + Number(b.stock ?? 0), 0) : Number(producto.stock ?? 0);
      // Una variación vinculada a su variante (9 nov 2026) pone su stock en la variante; lo que no está vinculado queda en el producto principal.
      for (const v of Array.isArray(producto.variaciones) ? producto.variaciones : []) {
        const sku = vinculoDe.get(`${id}|${v.firma}`);
        if (!sku) continue;
        const enDropi = v.bodegas.filter((b) => esBodegaDropi(b.id)).reduce((t, b) => t + Number(b.stock ?? 0), 0);
        const fuera = v.bodegas.filter((b) => !esBodegaDropi(b.id)).reduce((t, b) => t + Number(b.stock ?? 0), 0);
        if (enDropi || fuera) agregar(sku, { plataforma: "dropi", id: String(id), nombre: p.nombre, unidades: enDropi, aparte: fuera });
        unidades = Math.max(0, unidades - enDropi);
        aparte = Math.max(0, aparte - fuera);
      }
      if (unidades || aparte) agregar(p.sku_maestro_id, { plataforma: "dropi", id: String(id), nombre: p.nombre, unidades, aparte });
    }
  }
  for (const p of entrada.effi) {
    const unidades = Number(p.stock_principal ?? 0);
    const aparte = Number(p.stock_garantias ?? 0);
    if (p.sku_maestro_id && p.en_effi && (unidades || aparte)) agregar(p.sku_maestro_id, { plataforma: "effi", id: String(p.effi_id), nombre: p.nombre, unidades, aparte });
  }
  // Drop: su «Inventario» más los exclusivos de clientes (12 nov 2026, pedido de Hernán: también son stock en la bodega de Drop).
  for (const p of entrada.drop) {
    const exclusivo = Number(p.inventario_exclusivo ?? 0);
    const unidades = Number(p.inventario ?? 0) + exclusivo;
    if (p.sku_maestro_id && p.en_drop && unidades) agregar(p.sku_maestro_id, { plataforma: "drop", id: p.codigo ?? "Drop", nombre: p.nombre, unidades, aparte: 0, exclusivo });
  }
  // Dunamixfy (9 nov 2026): lo de nuestra bodega allá; lo que ya no aparece no cuenta.
  for (const p of entrada.dunamixfy ?? []) {
    const unidades = Number(p.stock ?? 0);
    if (p.sku_maestro_id && p.en_dunamixfy && unidades) agregar(p.sku_maestro_id, { plataforma: "dunamixfy", id: `#${p.dunamixfy_id}`, nombre: p.nombre, unidades, aparte: 0 });
  }
  // Droplatam (4 dic 2026): lo de la cuenta de proveedor ECOMFIVE allá; lo que ya no aparece no cuenta.
  for (const p of entrada.droplatam ?? []) {
    const unidades = Number(p.stock ?? 0);
    if (p.sku_maestro_id && p.en_droplatam && unidades) agregar(p.sku_maestro_id, { plataforma: "droplatam", id: `#${p.dropi_id}`, nombre: p.nombre, unidades, aparte: 0 });
  }
  return {
    porProducto,
    lecturas: {
      dropi: masReciente(entrada.productosDropi.map((p) => p.leido_en)),
      effi: masReciente(entrada.effi.map((p) => p.ultima_vez)),
      drop: masReciente(entrada.drop.map((p) => p.ultima_vez)),
      dunamixfy: masReciente((entrada.dunamixfy ?? []).map((p) => p.ultima_vez)),
      droplatam: masReciente((entrada.droplatam ?? []).map((p) => p.ultima_vez)),
    },
  };
}

/** A partir de cuántos días una lectura se avisa como vieja: Dropi y Drop se leen a mano y pueden quedarse atrás. */
export const DIAS_LECTURA_VIEJA = 2;
export const lecturaVieja = (fecha: string | null, ahora = Date.now()) => !fecha || ahora - Date.parse(fecha) > DIAS_LECTURA_VIEJA * 86_400_000;

/** «Dropi 120 · Drop 44»: lo que hay, solo las plataformas que tienen algo. */
export function textoPlataformas(s: Pick<StockPlataformas, Plataforma> | null | undefined): string {
  if (!s) return "";
  return (["dropi", "effi", "drop", "dunamixfy", "droplatam"] as const)
    .filter((p) => s[p] !== 0)
    .map((p) => `${ETIQUETA_PLATAFORMA[p]} ${s[p].toLocaleString("es-PA")}`)
    .join(" · ");
}
