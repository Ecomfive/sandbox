import type { CambioPrecioEsperando } from "@/lib/publicaciones/precios-plataforma-actions";
import type { EtapaCotizacion } from "@/lib/compras/en-camino";
import { ETIQUETA_ESTADO_DROP, type EstadoDrop } from "@/lib/publicaciones-drop/acciones";
import { MARGEN_BAJO } from "@/lib/publicaciones/publicacion";
import type { DefTabla } from "@/lib/tabla/motor";
import { campoProductoVinculado } from "@/lib/publicaciones/buscar-producto";

/** Por debajo de esto, una publicación activa tiene «Poco stock» (las mismas 100 unidades de Gestión de IDs Dropi; Drop no da las ventas). */
export const POCO_STOCK_DROP = 100;

/** Un producto de Producto, como lo muestra la fila. */
export interface ProductoDrop {
  id: string;
  codigo: string;
  nombre: string;
  foto: string | null;
  /** simple o combo (compuesto). */
  tipo: string;
  /** El N.º correlativo y el código de barras del producto. */
  numero: number | null;
  barras: string | null;
}

/**
 * Una publicación de Drop (datos desde la migración 0221, 3 nov 2026): lo que se lee de «Mis productos» de Drop (scripts/drop-guardar.ts) más el producto
 * de Producto con que se vinculó y el margen, calculado con el costo de ese producto en Gestión de IDs Dropi del mismo país y el fulfillment de Drop de
 * Configuración. Los montos van en la moneda de Drop del país (colones en Costa Rica).
 */
export interface FilaPublicacionDrop {
  id: string;
  nombre: string;
  /** Activa o inactiva en Drop. No hay archivadas: lo que sobra se elimina. */
  estado: EstadoDrop;
  /** El ID corto de la publicación en Drop («ID-ONWAG»); vacío si Drop no lo mostró. */
  idDrop: string;
  /** El id interno de Drop, para abrir su página de inventario. */
  dropInterno: string;
  /**
   * El SKU de Drop, tal cual viene de Drop: **no se puede cambiar** ni en Drop ni aquí. Se vincula después con el SKU de nuestro producto (`producto`): la
   * lectura deja una sugerencia (`sugerido`, por el nombre y la foto, `src/lib/publicaciones/vincular.ts`) y una persona la confirma.
   */
  skuDrop: string;
  fotoUrl: string | null;
  /** Lo que paga el dropshipper (con la comisión de Drop), como sale en «Mis productos». */
  precio: number | null;
  /** El precio del proveedor, sin la comisión de Drop (el que se escribe en Drop), y el sugerido: los lee «Aplicar precios» (migración 0266); null si todavía no. */
  precioProveedor: number | null;
  precioSugerido: number | null;
  /** Si tiene variantes en Drop (entonces su precio se cambia allá); null si todavía no se leyó. */
  conVariantes: boolean | null;
  preciosLeidosEn: string | null;
  /** El cambio de precio que espera «Aplicar precios» (o que falló la última vez). */
  cambioPrecio: CambioPrecioEsperando | null;
  /** El «Inventario» de la tabla de Drop (lo que cualquier cliente puede vender). */
  inventario: number | null;
  /** Lo que Drop guarda aparte para clientes («Producto exclusivo» de su ficha, migración 0277): también es stock nuestro en su bodega. */
  inventarioExclusivo: number;
  /** El producto de Producto con que se vinculó el SKU de Drop; null mientras no se vincule. */
  producto: ProductoDrop | null;
  /** El producto que sugirió la lectura, mientras no esté vinculada. */
  sugerido: ProductoDrop | null;
  /** Cómo se sugirió: «seguro» (coincidencia exacta), «sugerido», «varios», «falta_compuesto» o «ninguno». */
  sugerencia: string | null;
  /** Si la última lectura de Drop la encontró (como «Conectado con Dropi»); false = ya no aparece en Drop (se eliminó allá). */
  conectado: boolean;
  /** Cuándo se creó en Drop y cuándo la vio la última lectura. */
  creadoEnDrop: string | null;
  ultimaVez: string;
  /** El costo del producto vinculado (`costoDrop`: el de Dropi del país, el de otra variante del mismo producto o el escrito a mano); null si no hay. */
  costo: number | null;
  /** De dónde salió el costo, y el SKU de la variante si salió de otra. */
  costoOrigen: "dropi" | "variante" | "manual" | "compras" | null;
  costoDe: string | null;
  /** El fulfillment de Drop del país (Configuración), en la moneda de Drop, que cuenta en el margen; null si no está puesto o si lo paga el dropshipper. */
  fulfillment: number | null;
  /** Quién paga el fulfillment de Drop (migración 0247): con «dropshipper» no se toma en cuenta. */
  fulfillmentPaga: "nosotros" | "dropshipper";
  utilidad: number | null;
  margen: number | null;
  /** En liquidación: pendiente, Drop todavía no lo usa. */
  liquidacion: boolean;
  /** Lo que viene en camino del producto vinculado, en compras del país (como en Gestión de IDs Dropi). */
  enCamino: number;
  llegadaCamino: string | null;
  sinFechaCamino: number;
  sinEnvioCamino: number;
  /** Lo que todavía se cotiza (01 - Cotizar y 02 - Cotizado) y su etapa. */
  enCotizacion: number;
  etapaCotizacion: EtapaCotizacion | null;
  /** Ventas netas (salidas − devueltas) de los últimos 30 días y de los 30 anteriores (24 nov 2026); null sin lectura de ventas de Drop. */
  ventas30: number | null;
  ventasAntes30: number | null;
  /** Los clientes con exclusivo activo (lo que Drop les guarda aparte). */
  clientesExclusivos: string[];
  /** Cada exclusivo como lo da Drop: cliente, variante, unidades y si está activo (4 dic 2026, para la ficha). */
  exclusivos: { cliente: string; variante: string | null; cantidad: number; activo: boolean; ventas30: number | null; porAgotarse: { dias: number | null } | null }[];
  /** Quiénes vendieron la publicación en los últimos 30 días y cuánto (netas), del que más al que menos (migración 0389); null sin esa lectura. */
  ventasPorCliente: { cliente: string; netas30: number }[] | null;
  /** «Ventas en caída» y «Verificar dropshipper», con las reglas de Gestión de IDs Dropi (`src/lib/publicaciones-drop/ventas.ts`). */
  ventasEnCaida: boolean;
  verificarDropshipper: boolean;
  /** El competidor más barato que nosotros en el Catálogo de Drop, con stock, a precio equivalente (`src/lib/publicaciones-drop/competencia.ts`); null si nadie. */
  competidorMasBarato: { proveedor: string; precio: number } | null;
}

export const estadoVinculoDrop = (f: FilaPublicacionDrop): "vinculado" | "sugerido" | "sin_vincular" => (f.producto ? "vinculado" : f.sugerido ? "sugerido" : "sin_vincular");

/** Activa en Drop (y todavía en Drop). */
export const activaDrop = (f: FilaPublicacionDrop) => f.conectado && f.estado === "activo";
/**
 * El stock en Drop: su «Inventario» más lo exclusivo de clientes (12 nov 2026, pedido de Hernán: «tiene que reconocer también las exclusivas»; el Aceite reafirmante
 * magic tenía 0 de inventario y 144 exclusivas y salía «Sin stock»). null sin lectura.
 */
export const stockDrop = (f: Pick<FilaPublicacionDrop, "inventario" | "inventarioExclusivo">): number | null => (f.inventario === null ? null : Math.max(0, f.inventario) + f.inventarioExclusivo);
/** Sin unidades en Drop (y todavía en Drop). Activa o no: al quedarse sin stock, Drop **inactiva el producto sola** (Nicole, 3 nov 2026), así que mirar solo las activas nunca contaría ninguna. */
export const sinStockDrop = (f: FilaPublicacionDrop) => f.conectado && stockDrop(f) === 0;
/** Activa en Drop con menos de `POCO_STOCK_DROP` unidades. */
export const pocoStockDrop = (f: FilaPublicacionDrop) => {
  const stock = stockDrop(f);
  return activaDrop(f) && stock !== null && stock > 0 && stock < POCO_STOCK_DROP;
};
export const margenBajoDrop = (f: FilaPublicacionDrop) => f.margen !== null && f.margen < MARGEN_BAJO;

export const DEF_PUBLICACIONES_DROP: DefTabla<FilaPublicacionDrop> = {
  clave: "publicaciones-drop",
  campos: [
    { id: "nombre", etiqueta: "Nombre", tipo: "texto", valor: (f) => f.nombre },
    campoProductoVinculado((f) => f.producto),
    { id: "skuDrop", etiqueta: "SKU de Drop", tipo: "texto", valor: (f) => f.skuDrop },
    {
      id: "idDrop",
      etiqueta: "ID de Drop",
      tipo: "seleccion",
      valores: (f) => [f.idDrop.trim() ? "con_id" : "sin_id"],
      opciones: () => [
        { valor: "con_id", etiqueta: "Con ID de Drop" },
        { valor: "sin_id", etiqueta: "Sin ID de Drop" },
      ],
    },
    {
      id: "estado",
      etiqueta: "Estado",
      tipo: "seleccion",
      valores: (f) => [f.estado],
      opciones: () => (Object.keys(ETIQUETA_ESTADO_DROP) as EstadoDrop[]).map((valor) => ({ valor, etiqueta: ETIQUETA_ESTADO_DROP[valor] })),
      agrupable: true,
    },
    {
      id: "conexion",
      etiqueta: "Conexión con Drop",
      tipo: "seleccion",
      valores: (f) => [f.conectado ? "conectado" : "no_aparece"],
      opciones: () => [
        { valor: "conectado", etiqueta: "Conectado con Drop" },
        { valor: "no_aparece", etiqueta: "Ya no aparece en Drop" },
      ],
    },
    {
      id: "tipoProducto",
      etiqueta: "Tipo de producto",
      tipo: "seleccion",
      valores: (f) => (f.producto ? [f.producto.tipo === "combo" ? "combo" : "simple"] : []),
      opciones: () => [
        { valor: "simple", etiqueta: "Producto simple" },
        { valor: "combo", etiqueta: "Pack o combo" },
      ],
    },
    {
      id: "vinculo",
      etiqueta: "Producto vinculado",
      tipo: "seleccion",
      valores: (f) => [estadoVinculoDrop(f)],
      opciones: () => [
        { valor: "vinculado", etiqueta: "Vinculado" },
        { valor: "sugerido", etiqueta: "Con sugerencia" },
        { valor: "sin_vincular", etiqueta: "Sin candidato" },
      ],
      agrupable: true,
    },
    {
      id: "stock",
      etiqueta: "Stock",
      tipo: "seleccion",
      valores: (f) => [sinStockDrop(f) ? "sin_stock" : pocoStockDrop(f) ? "poco" : "con_stock"],
      opciones: () => [
        { valor: "sin_stock", etiqueta: "Sin stock" },
        { valor: "poco", etiqueta: `Menos de ${POCO_STOCK_DROP} unidades` },
        { valor: "con_stock", etiqueta: "Con stock" },
      ],
    },
    {
      id: "margen",
      etiqueta: "Margen",
      tipo: "seleccion",
      valores: (f) => [f.margen === null ? "sin_dato" : margenBajoDrop(f) ? "bajo" : "bien"],
      opciones: () => [
        { valor: "bajo", etiqueta: `Bajo (menos de ${Math.round(MARGEN_BAJO * 100)} %)` },
        { valor: "bien", etiqueta: "Bien" },
        { valor: "sin_dato", etiqueta: "Sin costo" },
      ],
    },
    {
      id: "ventas",
      etiqueta: "Ventas (30 días)",
      tipo: "seleccion",
      valores: (f) => [f.ventas30 === null ? "sin_dato" : f.ventasEnCaida ? "caida" : "normal"],
      opciones: () => [
        { valor: "caida", etiqueta: "En caída" },
        { valor: "normal", etiqueta: "Sin caída" },
        { valor: "sin_dato", etiqueta: "Sin ventas leídas" },
      ],
    },
    {
      id: "dropshipper",
      etiqueta: "Exclusivo de cliente",
      tipo: "seleccion",
      valores: (f) => [f.verificarDropshipper ? "verificar" : f.clientesExclusivos.length ? "con_exclusivo" : "sin_exclusivo"],
      opciones: () => [
        { valor: "verificar", etiqueta: "Verificar con el cliente (sin ventas en 30 días)" },
        { valor: "con_exclusivo", etiqueta: "Con exclusivo y vendiendo" },
        { valor: "sin_exclusivo", etiqueta: "Sin exclusivo" },
      ],
    },
    {
      id: "exclusivo_stock",
      etiqueta: "Stock del exclusivo",
      tipo: "seleccion",
      valores: (f) => [f.exclusivos.some((x) => x.porAgotarse) ? "por_agotarse" : f.exclusivos.some((x) => x.activo) ? "con_stock" : "sin_exclusivo"],
      opciones: () => [
        { valor: "por_agotarse", etiqueta: "Exclusivo por agotarse" },
        { valor: "con_stock", etiqueta: "Exclusivo con stock" },
        { valor: "sin_exclusivo", etiqueta: "Sin exclusivo activo" },
      ],
    },
    {
      id: "competencia",
      etiqueta: "Competencia",
      tipo: "seleccion",
      valores: (f) => [f.competidorMasBarato ? "mas_barato" : "no"],
      opciones: () => [
        { valor: "mas_barato", etiqueta: "Alguien lo vende más barato" },
        { valor: "no", etiqueta: "Nadie más barato" },
      ],
    },
    { id: "ventas30", etiqueta: "Ventas netas (30 días)", tipo: "numero", valor: (f) => f.ventas30 },
    { id: "precio", etiqueta: "Precio", tipo: "numero", valor: (f) => f.precio },
    { id: "inventario", etiqueta: "Inventario", tipo: "numero", valor: (f) => stockDrop(f) },
  ],
};
