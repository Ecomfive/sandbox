import { SIN_VALOR } from "@/lib/tabla/motor";
import { grupoReporte, primerNivel, rutaLegible } from "@/lib/categorias/taxonomia";
import type { DefTabla } from "@/lib/tabla/motor";
import { FILTRO_SOLO_SIMPLES } from "@/lib/tabla/tipo-producto";
import type { WmsDeProducto } from "@/lib/wms/wms-activo";
import { PAISES_VENTA } from "@/lib/competencia/donde-se-vende";
import { cpaWinner, ETIQUETA_PUNTO, prioridadWinner, puntosParaDecidir, type PuntoDecidir } from "@/lib/producto/para-decidir";

/** Simple: un solo producto. Pack o combo (en el sistema, «compuesto»): varias unidades de un producto o una combinación de productos simples (al venderlo se descuenta cada uno). */
export const ETIQUETA_TIPO: Record<string, string> = { simple: "Simple", combo: "Pack o combo" };

/**
 * El estado de un producto. Activo: se compra y tiene stock. Test: se está probando; todavía no se compra y no tiene stock.
 * En la base es la columna `clase` y «activo» se guarda como 'fisico' (el nombre de antes): solo cambia lo que se ve.
 */
export const ETIQUETA_CLASE: Record<string, string> = { fisico: "Activo", test: "Test", inactivo: "Inactivo", descontinuado: "Descontinuado" };
// Activo verde claro, Test azul, Inactivo rojo claro y Descontinuado gris: los mismos en la columna, la ficha y la ficha de crear.
export const TONO_CLASE: Record<string, "success" | "azul" | "destructive" | "neutral"> = { fisico: "success", test: "azul", inactivo: "destructive", descontinuado: "neutral" };

/** Lo enlazado a un producto: fichas de Shopify y de Dropi, y el producto tal como llega en los pedidos de Dropi. */
export interface Asociacion {
  tipo: "shopify" | "dropi" | "pedidos";
  /** Nombre del producto o variante enlazado. */
  nombre: string;
  /** País y estado, para distinguirlos. */
  detalle: string;
  /** A dónde lleva (la ficha), si hay. */
  href: string | null;
}

export const ETIQUETA_ASOCIACION: Record<Asociacion["tipo"], string> = {
  shopify: "Ficha Shopify",
  dropi: "Ficha Dropi",
  pedidos: "Producto en pedidos de Dropi",
};

export const UNIDADES_MEDIDA = ["cm", "in"] as const;
export const UNIDADES_PESO_ENVIO = ["kg", "g", "lb", "oz"] as const;

/** Los datos de envío de un producto (el bloque «Envío», como en Shopify). Sin «físico», se conservan pero no se usan. */
export interface EnvioProducto {
  esFisico: boolean;
  embalaje: string | null;
  largo: number | null;
  ancho: number | null;
  alto: number | null;
  unidadMedida: string;
  peso: number | null;
  unidadPeso: string;
  paisOrigen: string | null;
  codigoSa: string | null;
}

/** «#0195»: el N.º correlativo del producto como se muestra. */
export const numeroProducto = (n: number | null) => (n === null ? "—" : `#${String(n).padStart(4, "0")}`);

export interface FilaProducto {
  id: string;
  /** El N.º correlativo (lo pone el sistema al crear; ordena la lista). Sin la migración 0089, null. */
  numero: number | null;
  /** El SKU: la llave con la que una venta de cualquier plataforma encuentra el producto. */
  codigo: string;
  /** Su categoría en la taxonomía de Shopify (migración 0113): id («hb-3-10-6»), ruta completa y si quedó para revisar. */
  categoria: { id: string; ruta: string; revisar: boolean } | null;
  nombre: string;
  tipo: string;
  clase: string;
  /** El EAN/UPC/GTIN del fabricante o el interno que generó el sistema; null si no tiene. */
  codigoBarras: string | null;
  codigoBarrasOrigen: string | null;
  /** Se controla por lote y fecha de vencimiento. */
  manejaVencimiento: boolean;
  /** Con cuántos días de anticipación se avisa que un lote está por vencer (null = 60). */
  diasAvisoVencimiento: number | null;
  envio: EnvioProducto;
  /** Solo los compuestos: "2× 1001, 1× 1002". */
  componentes: string;
  /** Los componentes de un compuesto, para su mapa (ficha y tarjeta de la lista). */
  listaComponentes: { id: string; codigo: string; nombre: string; foto: string | null; cantidad: number }[];
  /** Sus compras (en los países que la persona ve): en cuántas órdenes está y la última. */
  compras: { ordenes: number; ultima: { oc: string; fecha: string } | null };
  /** Pack o combo con todos sus componentes comprados: cuenta como comprado en «Para decidir». */
  componentesComprados?: boolean;
  /** Países donde se decidió «Pedir» en «Dónde se vende» y todavía no hay compra en ese país, con las unidades del primer pedido. */
  porPedir: { pais: string; cantidad: number | null }[];
  /** En qué países ya lo vende la competencia (22 dic 2026, migración 1100): cuántos son el mismo producto y cuántos parecidos, y quiénes. */
  seVende: { pais: string; mismos: number; parecidos: number; proveedores: string[] }[];
  /** Con qué producto se compra este, si alguien lo anotó sin unir las fichas. */
  compradoComo?: { id: string; codigo: string; nombre: string; numero: number | null } | null;
  /** La foto del producto (bucket público `wms-productos`), o null. */
  foto: string | null;
  /** Unidades compradas desde la primera compra (las líneas vinculadas en Compras; con variantes, suma las de ellas). */
  unidadesCompradas: number;
  /** Día en que se creó (AAAA-MM-DD). */
  creado: string;
  asociaciones: Asociacion[];
  /** Cómo se llama en Dropi: el nombre de cada publicación de Dropi vinculada (en los países que la persona ve), con su país y su ID. */
  nombresDropi: { id: string; nombre: string; pais: string; dropiId: string; archivada: boolean }[];
  /** Sus tests en Test productos (los vinculados a este producto), el más reciente primero. */
  tests: TestProducto[];
  /** Si es una variante: su producto padre y sus valores ({ Color: "Beige", Talla: "S" }). */
  padre: { id: string; codigo: string; nombre: string; /** Su stock general está pendiente de repartir entre las variantes (migración 0273). */ repartoPendiente?: boolean } | null;
  /** Tiene variantes y su stock está como general, pendiente de repartir entre ellas (migración 0273). */
  repartoPendiente?: boolean;
  opciones: Record<string, string> | null;
  /** Si tiene variantes: sus opciones con los valores, y las variantes. */
  opcionesVariantes: { nombre: string; valores: string[] }[];
  variantes: { id: string; codigo: string; nombre: string; opciones: Record<string, string>; barras?: string | null; barrasOrigen?: string | null; foto?: string | null }[];
  /** Unidades en Dropi según la última lectura (suma de sus publicaciones abiertas); null si no tiene publicación leída. */
  stockDropi: number | null;
  /** Si ya se contó en una bodega propia del país (Levantamiento): las etiquetas «Stock actualizado» y «WMS» (24 dic 2026); null si nunca. Un test o un pack no lo lleva. */
  wms?: WmsDeProducto | null;
  /** Si tiene variantes que ya se contaron: cuántas se contaron, cuántas tienen el WMS encendido, de cuántas y en qué bodega. */
  wmsVariantes?: { contadas: number; activas: number; total: number; bodega: string } | null;
}

/** Un test del producto en Test productos, con sus métricas (null = sin dato). */
export interface TestProducto {
  id: string;
  nombre: string;
  pais: string | null;
  estado: string;
  testNumero: string | null;
  fechaTest: string | null;
  /** El precio de la oferta con que se testeó. */
  oferta: number | null;
  gasto: number | null;
  compras: number | null;
  cpa: number | null;
  ctr: number | null;
  hook: number | null;
  cvr: number | null;
  /** Si el test es de un compuesto del que este producto forma parte (el «2x1»): su nombre. El test está vinculado al compuesto. */
  via: string | null;
}

/** El promedio de los winners de Test productos: la marca negra de «Resultado del test» (compras, CTR, hook y CVR). */
export interface ReferenciasTest {
  compras: number | null;
  ctr: number | null;
  hook: number | null;
  cvr: number | null;
}

/** Cómo se filtra y agrupa la lista de productos. */
export const DEF_PRODUCTO: DefTabla<FilaProducto> = {
  filtrosIniciales: FILTRO_SOLO_SIMPLES,
  imagen: { ambito: "producto", id: (f) => f.id },
  clave: "producto",
  campos: [
    // Las variantes no tienen fila propia (9 nov 2026, pedido de Hernán): buscar una encuentra a su producto principal.
    { id: "producto", etiqueta: "Producto", tipo: "texto", valor: (p) => [p.codigo, p.nombre, p.codigoBarras ?? "", p.numero === null ? "" : `${numeroProducto(p.numero)} ${p.numero}`, ...p.variantes.flatMap((v) => [v.codigo, v.nombre, v.barras ?? ""])].join(" ") },
    {
      id: "clase",
      etiqueta: "Estado",
      tipo: "seleccion",
      valores: (p) => [p.clase],
      opciones: () => Object.entries(ETIQUETA_CLASE).map(([valor, etiqueta]) => ({ valor, etiqueta })),
      agrupable: true,
      ordenGrupos: ["fisico", "test", "inactivo", "descontinuado"],
    },
    {
      id: "tipo",
      etiqueta: "Tipo",
      tipo: "seleccion",
      valores: (p) => [p.tipo],
      opciones: () => Object.entries(ETIQUETA_TIPO).map(([valor, etiqueta]) => ({ valor, etiqueta })),
      agrupable: true,
    },
    {
      id: "categoria",
      etiqueta: "Categoría",
      tipo: "seleccion",
      valores: (p) => [grupoReporte(p.categoria?.ruta) ?? SIN_VALOR],
      formatearValor: (v) => rutaLegible(v),
      etiquetaSinValor: "Sin categoría",
      agrupable: true,
    },
    {
      id: "categoriaPrincipal",
      etiqueta: "Categoría principal",
      tipo: "seleccion",
      valores: (p) => [primerNivel(p.categoria?.ruta) ?? SIN_VALOR],
      etiquetaSinValor: "Sin categoría",
      agrupable: true,
    },
    {
      id: "categoriaRevisar",
      etiqueta: "Categoría por revisar",
      tipo: "seleccion",
      valores: (p) => [!p.categoria ? "sin" : p.categoria.revisar ? "revisar" : "ok"],
      opciones: () => [
        { valor: "revisar", etiqueta: "Por revisar" },
        { valor: "ok", etiqueta: "Revisada" },
        { valor: "sin", etiqueta: "Sin categoría" },
      ],
    },
    {
      // Lo que le falta al producto (tarjetas de arriba): un producto puede tener varios puntos; sin ninguno, «Nada pendiente».
      id: "decidir",
      etiqueta: "Para decidir",
      tipo: "seleccion",
      valores: (p) => {
        const puntos = puntosParaDecidir(p);
        return puntos.length ? puntos : [SIN_VALOR];
      },
      opciones: () => (Object.entries(ETIQUETA_PUNTO) as [PuntoDecidir, string][]).map(([valor, etiqueta]) => ({ valor, etiqueta })),
      etiquetaSinValor: "Nada pendiente",
    },
    {
      // Todos los productos, de cualquier estado: la tarjeta «Sin foto» de arriba solo cuenta los Activos (6 nov 2026, pedido de Jhokser: revisar los que faltan).
      id: "foto",
      etiqueta: "Foto",
      tipo: "seleccion",
      valores: (p) => [p.foto ? "con" : "sin"],
      opciones: () => [
        { valor: "sin", etiqueta: "Sin foto" },
        { valor: "con", etiqueta: "Con foto" },
      ],
      agrupable: true,
    },
    { id: "comprado", etiqueta: "Unidades compradas", tipo: "numero", valor: (p) => p.unidadesCompradas },
    { id: "oferta", etiqueta: "Oferta", tipo: "numero", valor: (p) => p.tests[0]?.oferta ?? null },
    {
      // La prioridad del winner por su mejor CPA (17 dic 2026, Hernán), la misma de Test productos: ALTA con menos de $2, Normal de $2 a $4.
      // La tarjeta «Winners sin comprar» agrupa por aquí.
      id: "prioridadWinner",
      etiqueta: "Prioridad del winner",
      tipo: "seleccion",
      valores: (p) => [prioridadWinner(p) ?? SIN_VALOR],
      opciones: () => [
        { valor: "alta", etiqueta: "ALTA (CPA menor a $2)" },
        { valor: "normal", etiqueta: "Normal (CPA de $2 a $4)" },
      ],
      etiquetaSinValor: "Sin prioridad",
      agrupable: true,
      ordenGrupos: ["alta", "normal"],
    },
    { id: "cpaWinner", etiqueta: "CPA del winner", tipo: "numero", valor: (p) => cpaWinner(p) },
    {
      // El país al que se decidió pedir el producto (18 dic 2026, pedido de Hernán): así Francis sabe a qué país va en Compras.
      id: "pedirEn",
      etiqueta: "Pedir en",
      tipo: "seleccion",
      valores: (p) => (p.porPedir.length ? p.porPedir.map((x) => x.pais) : [SIN_VALOR]),
      opciones: () => PAISES_VENTA.map((x) => ({ valor: x.codigo, etiqueta: x.nombre })),
      etiquetaSinValor: "Sin pedido pendiente",
      agrupable: true,
    },
    {
      // En qué países ya lo vende la competencia (22 dic 2026, pedido de Hernán): los que sí venden el mismo producto, o uno parecido.
      id: "seVendeEn",
      etiqueta: "Se vende en",
      tipo: "seleccion",
      valores: (p) => (p.seVende.length ? p.seVende.map((x) => x.pais) : [SIN_VALOR]),
      opciones: () => PAISES_VENTA.map((x) => ({ valor: x.codigo, etiqueta: x.nombre })),
      etiquetaSinValor: "Sin competencia detectada",
      agrupable: true,
    },
    {
      id: "test",
      etiqueta: "Test",
      tipo: "seleccion",
      valores: (p) => [p.tests.length ? "con" : "sin"],
      opciones: () => [
        { valor: "con", etiqueta: "Tuvo test" },
        { valor: "sin", etiqueta: "Sin test" },
      ],
      agrupable: true,
    },
  ],
  // El PDF de «Descargar» (8 nov 2026): lo que hace falta para enviarlo a alguien.
  pdf: ["N.º", "SKU", "Producto", "Tipo", "Estado", "Categoría", "Código de barras", "Unidades compradas"],
  pdfFoto: (p) => p.foto,
  csvAntes: [
    { etiqueta: "N.º", valor: (p) => (p.numero === null ? "" : String(p.numero)) },
    { etiqueta: "SKU", valor: (p) => p.codigo },
    { etiqueta: "Producto", valor: (p) => p.nombre },
    { etiqueta: "Tipo", valor: (p) => ETIQUETA_TIPO[p.tipo] ?? p.tipo },
    { etiqueta: "Estado", valor: (p) => ETIQUETA_CLASE[p.clase] ?? p.clase },
    { etiqueta: "Categoría (ruta Shopify)", valor: (p) => p.categoria?.ruta ?? "" },
    { etiqueta: "Código de barras", valor: (p) => p.codigoBarras ?? "" },
    { etiqueta: "Componentes", valor: (p) => p.componentes },
  ],
};
