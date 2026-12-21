import type { EtapaCotizacion } from "@/lib/compras/en-camino";
import type { PrivatizacionConVentas } from "@/lib/droplatam/lectura";
import { MARGEN_BAJO } from "@/lib/publicaciones/publicacion";
import type { DefTabla } from "@/lib/tabla/motor";
import { campoProductoVinculado } from "@/lib/publicaciones/buscar-producto";

/** Por debajo de esto, un producto tiene «Poco stock» (las mismas 100 unidades de Gestión de IDs Dropi, Drop, Effi y Dunamixfy). */
export const POCO_STOCK_DROPLATAM = 100;

export interface ProductoDroplatam {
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
 * Un producto de Droplatam (migración 1004, 4 dic 2026): lo que da la lectura de la cuenta de proveedor ECOMFIVE de Droplatam (Dropi México con otra marca) más el
 * producto de Producto con que se vinculó, el margen, las ventas de 30 días y las privatizaciones. Los montos van en pesos mexicanos.
 */
export interface FilaPublicacionDroplatam {
  id: string;
  /** El id del producto en Dropi México (el que muestra Droplatam). */
  idDroplatam: string;
  nombre: string;
  /** SIMPLE o VARIABLE. */
  tipoDropi: string;
  categoria: string;
  fotoUrl: string | null;
  /** Lo que paga el dropshipper. */
  precio: number | null;
  precioSugerido: number | null;
  /** El costo del producto: el de su publicación de Gestión de IDs Dropi del país (Droplatam no lo sabe). */
  costo: number | null;
  /** El fulfillment de Droplatam que cuenta en el margen; null si no está puesto o si lo paga el dropshipper. */
  fulfillment: number | null;
  fulfillmentPaga: "nosotros" | "dropshipper";
  utilidad: number | null;
  margen: number | null;
  stock: number | null;
  /** De ese stock, lo reservado a dropshippers (privatizado). */
  stockPrivado: number | null;
  /** Archivado en Droplatam (no se vende) y si es un producto privado. */
  archivado: boolean;
  privado: boolean;
  /** Si la última lectura lo encontró; false = ya no aparece en Droplatam. */
  conectado: boolean;
  ultimaVez: string;
  /** Ventas netas de los últimos 30 días (pedidas menos canceladas, rechazadas y devueltas); null sin lectura de ventas. */
  ventas30: number | null;
  /** A quién están privatizadas sus unidades, con lo que vendió cada uno en 30 días. */
  privatizaciones: PrivatizacionConVentas[];
  /** Alguna privatización sin ventas en 30 días (y el producto no es nuevo): hay que preguntarle al dropshipper. */
  verificarDropshipper: boolean;
  producto: ProductoDroplatam | null;
  sugerido: ProductoDroplatam | null;
  sugerencia: string | null;
  enCamino: number;
  llegadaCamino: string | null;
  sinFechaCamino: number;
  sinEnvioCamino: number;
  enCotizacion: number;
  etapaCotizacion: EtapaCotizacion | null;
}

export const estadoVinculoDroplatam = (f: FilaPublicacionDroplatam): "vinculado" | "sugerido" | "sin_vincular" => (f.producto ? "vinculado" : f.sugerido ? "sugerido" : "sin_vincular");

export const activoDroplatam = (f: FilaPublicacionDroplatam) => f.conectado && !f.archivado;
export const sinStockDroplatam = (f: FilaPublicacionDroplatam) => activoDroplatam(f) && f.stock === 0;
export const pocoStockDroplatam = (f: FilaPublicacionDroplatam) => activoDroplatam(f) && f.stock !== null && f.stock > 0 && f.stock < POCO_STOCK_DROPLATAM;
export const margenBajoDroplatam = (f: FilaPublicacionDroplatam) => f.margen !== null && f.margen < MARGEN_BAJO;

export const DEF_PUBLICACIONES_DROPLATAM: DefTabla<FilaPublicacionDroplatam> = {
  clave: "publicaciones-droplatam",
  campos: [
    { id: "nombre", etiqueta: "Nombre", tipo: "texto", valor: (f) => f.nombre },
    campoProductoVinculado((f) => f.producto),
    { id: "idDroplatam", etiqueta: "ID de Droplatam", tipo: "texto", valor: (f) => f.idDroplatam },
    { id: "categoria", etiqueta: "Categoría", tipo: "texto", valor: (f) => f.categoria },
    {
      id: "conexion",
      etiqueta: "Conexión con Droplatam",
      tipo: "seleccion",
      valores: (f) => [f.conectado ? (f.archivado ? "archivado" : "conectado") : "no_aparece"],
      opciones: () => [
        { valor: "conectado", etiqueta: "Activo en Droplatam" },
        { valor: "archivado", etiqueta: "Archivado en Droplatam" },
        { valor: "no_aparece", etiqueta: "Ya no aparece en Droplatam" },
      ],
    },
    {
      id: "dropshipper",
      etiqueta: "Privatizado",
      tipo: "seleccion",
      valores: (f) => [f.verificarDropshipper ? "verificar" : f.privatizaciones.length ? "privatizado" : "no_privatizado"],
      opciones: () => [
        { valor: "verificar", etiqueta: "Verificar con dropshipper" },
        { valor: "privatizado", etiqueta: "Privatizado y vendiendo" },
        { valor: "no_privatizado", etiqueta: "Sin privatizar" },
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
      valores: (f) => [estadoVinculoDroplatam(f)],
      opciones: () => [
        { valor: "vinculado", etiqueta: "Vinculado" },
        { valor: "sugerido", etiqueta: "Con sugerencia" },
        { valor: "sin_vincular", etiqueta: "Sin candidato" },
      ],
      agrupable: true,
    },
    {
      id: "stockNivel",
      etiqueta: "Stock",
      tipo: "seleccion",
      valores: (f) => [sinStockDroplatam(f) ? "sin_stock" : pocoStockDroplatam(f) ? "poco" : "con_stock"],
      opciones: () => [
        { valor: "sin_stock", etiqueta: "Sin stock" },
        { valor: "poco", etiqueta: `Menos de ${POCO_STOCK_DROPLATAM} unidades` },
        { valor: "con_stock", etiqueta: "Con stock" },
      ],
    },
    {
      id: "margenNivel",
      etiqueta: "Margen",
      tipo: "seleccion",
      valores: (f) => [f.margen === null ? "sin_dato" : margenBajoDroplatam(f) ? "bajo" : "bien"],
      opciones: () => [
        { valor: "bajo", etiqueta: `Bajo (menos de ${Math.round(MARGEN_BAJO * 100)} %)` },
        { valor: "bien", etiqueta: "Bien" },
        { valor: "sin_dato", etiqueta: "Sin costo o sin precio" },
      ],
    },
    { id: "precio", etiqueta: "Precio", tipo: "numero", valor: (f) => f.precio },
    { id: "stock", etiqueta: "Unidades en Droplatam", tipo: "numero", valor: (f) => f.stock },
    { id: "ventas30", etiqueta: "Ventas 30 días", tipo: "numero", valor: (f) => f.ventas30 },
  ],
};
