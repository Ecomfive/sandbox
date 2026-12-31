import { colorQuienPaga, QUIEN_PAGA } from "@/lib/compras/pagos-finanzas";
import { colorPrioridad, PRIORIDADES } from "@/lib/compras/plazos";
import { SIN_VALOR, type DefTabla } from "@/lib/tabla/motor";
import { opcionesQuienPaga } from "@/lib/compras/pagos-finanzas";
import type { Especificaciones } from "@/lib/proveedor/especificaciones";

export interface FilaCompra {
  id: string;
  /** Número de orden de compra: correlativo único de todas las compras (OC-0123), aparte del código por país. */
  numero: number;
  /** Cuántos productos de la ficha tiene vinculados (las compras de ClickUp llegan sin ninguno y se vinculan a mano). */
  productos: number;
  /** Los productos vinculados, con lo pedido de cada uno. */
  lineas: { codigo: string; nombre: string; cantidad: number; categoria?: string | null; foto?: string | null }[];
  /** La foto comercial: la del producto en Producto (la de su primer producto con foto o, sin productos, la del producto con
   * su mismo nombre). Es la que se ve en la lista; la foto real del proveedor es `fotoUrl`. */
  fotoComercial: string | null;
  /** 'pais' (compra nuestra de un país) o 'importacion' (Compras Importadora: servicio a un cliente, sin país). */
  tipo: string;
  /** Código del país de la compra (null en Importadora). */
  paisCodigo: string | null;
  /** El código de la compra (PA-00112, OM-0449…). */
  codigo: string | null;
  nombre: string;
  fotoUrl: string | null;
  etapa: string;
  /** Desde cuándo está en su etapa (`etapa_desde`, migración 0270): de aquí sale el plazo de la etapa. */
  etapaDesde: string | null;
  /** Urgente, alta, normal (se ve «Media») o baja; null sin prioridad. La ve también Shen Zhen en su portal. */
  prioridad: string | null;
  estado: string;
  proveedor: string | null;
  /** Tipo de venta: venta de importación (para un cliente que nos pide mercancía, antes «Importadora»; migración 0094) o
   * proveeduría (false). */
  ventaImportacion: boolean;
  /** Si se anuló (no se borra: sale de la lista y de los cálculos, migración 0096): cuándo, quién y por qué. */
  anulada: { en: string; por: string | null; motivo: string | null } | null;
  /** Quién trae la mercancía (Shen Zhen, Avery…), aparte del proveedor que la vende (migración 0092). */
  agenteEnvio: string | null;
  /** Las tiendas de las que sale la compra (una o varias; se eligen o se crean al escribirlas, como las etiquetas). */
  tiendas: string[];
  qtyTotal: number | null;
  /** Cuántas cajas («Cartons») anotó el proveedor al marcar el envío (migración 0299); null si no las anotó o la compra no es de un proveedor con portal. */
  cajasProveedor: number | null;
  /** Cuántas imágenes de la etiqueta de las cajas subió el proveedor (se ven en la ficha de la compra). */
  etiquetasCajas: number;
  /** Contenido neto, peso y medidas de una unidad que anotó el proveedor en su portal (migración 1266); null si no anotó nada. */
  especificaciones: Especificaciones | null;
  /** La compra está en el portal de un proveedor: ahí se anotan las cajas y la etiqueta (las puede anotar también el equipo). */
  conPortal: boolean;
  montoTotal: number | null;
  primerPago: number | null;
  segundoPago: number | null;
  /** Quién cubre cada pago (5 dic 2026): Finanzas PA, MX o CR (9 dic 2026) le sale a esa persona en Pagos asignados (`src/lib/compras/pagos-finanzas.ts`). null = sin asignar. */
  pago1Quien: string | null;
  pago2Quien: string | null;
  pagadoAProveedor: number | null;
  factura: boolean;
  financiamiento: boolean;
  fechaLimite: string | null;
  fechaLlegada: string | null;
  /** Cuándo llegó la mercancía al puerto (24 nov 2026); distinta de «Fecha de llegada», que es la de destino. */
  fechaLlegadaPuerto: string | null;
  /** El día en que Despacho recibió la mercancía (26 dic 2026): lo confirma al archivar en Llegadas a puerto. Aquí solo se ve, como referencia para «Fecha de llegada». */
  recepcionadoEl: string | null;
  fechaPago1: string | null;
  fechaPago2: string | null;
  fechaEnvio: string | null;
  /**
   * El último comentario que empieza con «Inconveniente:» (sin ese título): una falla de la compra (aduana, retraso, error de
   * entrega…). Ya no es un campo: se marca comentando. De aquí salen las fallas del dashboard, el informe y Tiempos y fallas.
   */
  inconveniente: string | null;
  planificacion: string | null;
  asignadoNombre: string | null;
  /** Aire, mar o tierra (puede ser más de una). */
  viaEnvio: string[];
  etiquetas: string[];
  creadorNombre: string | null;
  descripcion: string | null;
  urlProducto: string | null;
  /** La nota que Shen Zhen lee junto al pedido en su portal (`nota_proveedor`; se escribe en la ficha de una compra de Shen Zhen). */
  notaProveedor: string | null;
  paisesDestino: string[];
  fechaInicio: string | null;
  cerradoEn: string | null;
  creadoEn: string;
}

/** Los emojis de cada columna, tal como en ClickUp, para reconocerlas de un vistazo. */
export const EMOJI_CAMPO: Record<string, string> = {
  codigo: "🔖",
  pais: "🗺️",
  etapa: "👣",
  prioridad: "🚩",
  plazo: "⏱️",
  estado: "🚦",
  proveedor: "🏭",
  agenteEnvio: "🚢",
  ventaImportacion: "🌍",
  tienda: "🏪",
  viaEnvio: "🏗️",
  etiquetas: "🏷️",
  qtyTotal: "🧾",
  cajasProveedor: "📦",
  etiquetaCajas: "🏷️",
  especificaciones: "📐",
  montoTotal: "💲",
  valorUnitario: "💲",
  primerPago: "⚠️",
  segundoPago: "⚠️",
  pago1Quien: "👤",
  pago2Quien: "👤",
  pagadoAProveedor: "💲",
  factura: "✅",
  financiamiento: "💰",
  fechaLimite: "⏰",
  fechaLlegada: "📦",
  fechaLlegadaPuerto: "⚓",
  recepcionadoEl: "📥",
  fechaPago1: "📆",
  fechaPago2: "🗓️",
  fechaEnvio: "🚚",
  planificacion: "🗓️",
  urlProducto: "🔗",
  notaProveedor: "💬",
  documentos: "📎",
  foto: "📸",
  asignado: "🙋",
  creado: "🕒",
  cerrado: "🏁",
  dias: "⏱️",
};

/** «🏭 Proveedor»: el nombre de la columna con su emoji. */
export const conEmoji = (campo: string, nombre: string) => (EMOJI_CAMPO[campo] ? `${EMOJI_CAMPO[campo]} ${nombre}` : nombre);

/** Los montos de compras van en dólares en todos los países (así se pagan a los proveedores). */
export const MONEDA_COMPRAS = "PA";

/** Lo que se guarda (`valor`: aire, mar, tierra) no cambia nunca — la base lo restringe a esos tres y las compras ya
 * guardadas lo usan; solo cambia el texto que se ve (`etiqueta`). */
export const VIAS_ENVIO = [
  { valor: "aire", etiqueta: "🛩️ Aéreo" },
  { valor: "mar", etiqueta: "🚢 Marítimo" },
  { valor: "tierra", etiqueta: "🛻 Terrestre" },
] as const;
export const etiquetaVia = (v: string) => VIAS_ENVIO.find((x) => x.valor === v)?.etiqueta ?? v;

/** Los proveedores que se eligen en una compra (21 oct 2026; antes era texto libre). Se guardan con el mismo nombre que ya
 * tenían las compras: el Portal del proveedor reconoce las de Shen Zhen por ese nombre. Una compra vieja con otro proveedor lo
 * conserva hasta que se cambie. */
export const PROVEEDORES_COMPRA = [
  { valor: "Shen Zhen", etiqueta: "Shen Zhen" },
  { valor: "Zion", etiqueta: "Zion" },
  { valor: "Alibaba", etiqueta: "Alibaba" },
] as const;

/** Los agentes de envío que se eligen en una compra (21 oct 2026; antes era texto libre). Con el mismo nombre que en Compras ›
 * Envíos (`wms_rutas_envio.agente`), que cruza los tiempos reales con las compras por ese nombre. */
export const AGENTES_ENVIO = [
  { valor: "Shen Zhen", etiqueta: "Shen Zhen" },
  { valor: "Avery", etiqueta: "Avery" },
] as const;

/** El valor con su nombre de la lista si coincide sin importar mayúsculas («CHIN» → «Shen Zhen»); si no, como viene. */
export function deLista(lista: readonly { valor: string }[], texto: string | null): string | null {
  const t = texto?.trim();
  if (!t) return null;
  return lista.find((p) => p.valor.toLowerCase() === t.toLowerCase())?.valor ?? t;
}

/** El color de cada proveedor y de cada agente: los tonos del neón del sistema (el borde de los paneles y el brillo del menú),
 * distintos entre sí y de los de Etapa y Estado (que son los de ClickUp). Un valor fuera de la lista va sin color. */
const PROVEEDOR_COLOR: Record<string, string> = { "Shen Zhen": "#c22f6a", Zion: "#9b2fa8", Alibaba: "#e07a3a" };
const AGENTE_COLOR: Record<string, string> = { "Shen Zhen": "#5f43d1", Avery: "#325bba" };
export const colorProveedor = (valor: string): string | undefined => PROVEEDOR_COLOR[valor];
export const colorAgente = (valor: string): string | undefined => AGENTE_COLOR[valor];

export const proveedorDeLista = (texto: string | null) => deLista(PROVEEDORES_COMPRA, texto);
export const agenteDeLista = (texto: string | null) => deLista(AGENTES_ENVIO, texto);


/** Días que lleva (o llevó, si ya cerró) una compra desde que se creó. */
export function diasDeCompra(c: Pick<FilaCompra, "creadoEn" | "cerradoEn">, ahora: number = Date.now()): number {
  const fin = c.cerradoEn ? Date.parse(c.cerradoEn) : ahora;
  return Math.max(0, Math.floor((fin - Date.parse(c.creadoEn)) / 86_400_000));
}

/** Las etapas del flujo de compra, que salieron de la lista de ClickUp «Compras Dropi PA Panamá» (Espacio > Carpeta
 * Compras > Lista PA): del backlog a completado o descartado. Se quitaron las que el equipo no usa: «Solicitud Local»
 * (6 oct 2026: ninguna compra estaba ahí y no se usaba desde marzo de 2025) y, el 10 oct 2026, «Solicitud
 * Internacional» (solo se usa Cotizar), «Evaluación de Proveedor» y «Solicitud a Proveedor» (se hacen dentro de
 * Cotizado), «Compra y Pago» (ocurre durante el tracking) y «Aviso Logística» (solo se usa Llegada a Puerto, antes Arribo Mercancía). El resto
 * se renumeró; las claves guardadas son las mismas. El 11 nov 2026 (reunión con Alcides) entró «02 - Enviado a cotización»
 * (`enviado_cotizacion`, migración 0270): el momento en que Francis le manda la compra al proveedor; las de después se renumeraron. El 16 nov 2026 (pedido de
 * Hernán) «Arribo Mercancía» pasó a llamarse «06 - Llegada a Puerto» (misma clave `arribo_mercancia`) y entró «07 - En Bodega» (`en_bodega`, migración 0304):
 * Completado es solo cuando la mercancía ya está en bodega y el segundo pago está hecho. Pasar a Llegada a Puerto avisa a Logística y pasar a En Bodega avisa a
 * quien paga (`src/lib/compras/llegadas-servidor.ts`). El 28 nov 2026 (pedido de Hernán) se quitó «06 - Llegada a Puerto» sola: quedan sus tres lotes
 * y las compras que estaban ahí pasaron a «Lote 1» (migración 0374). */
export const ETAPAS_COMPRA = [
  { valor: "backlog", etiqueta: "Backlog - Pospuesto" },
  { valor: "cotizar", etiqueta: "01 - Cotizar" },
  { valor: "enviado_cotizacion", etiqueta: "02 - Enviado a cotización" },
  { valor: "cotizado", etiqueta: "03 - Cotizado" },
  { valor: "produccion", etiqueta: "04 - En Producción" },
  { valor: "tracking", etiqueta: "05 - Tracking" },
  { valor: "llegada_puerto_lote_1", etiqueta: "06 - Llegada a Puerto - Lote 1" },
  { valor: "llegada_puerto_lote_2", etiqueta: "06 - Llegada a Puerto - Lote 2" },
  { valor: "llegada_puerto_lote_3", etiqueta: "06 - Llegada a Puerto - Lote 3" },
  { valor: "en_bodega", etiqueta: "07 - En Bodega" },
  { valor: "completado", etiqueta: "08 - Completado" },
  { valor: "descartado", etiqueta: "Descartado" },
] as const;

/** Las etapas que ya no se eligen, con su nombre de antes, para leer la Actividad y los tiempos de compras viejas. */
const ETAPAS_QUITADAS: Record<string, string> = {
  solicitud_local: "Solicitud Local (ya no se usa)",
  solicitud_internacional: "Solicitud Internacional (ya no se usa)",
  evaluacion_proveedor: "Evaluación de Proveedor (ya no se usa)",
  solicitud_proveedor: "Solicitud a Proveedor (ya no se usa)",
  compra_pago: "Compra y Pago (ya no se usa)",
  aviso_logistica: "Aviso Logística (ya no se usa)",
  arribo_mercancia: "06 - Llegada a Puerto (ya no se usa)",
};

/** Los nombres de todas las etapas, también las que ya no se eligen. */
export const ETAPA_ETIQUETA: Record<string, string> = {
  ...Object.fromEntries(ETAPAS_COMPRA.map((e) => [e.valor, e.etiqueta])),
  ...ETAPAS_QUITADAS,
};

export const etiquetaEtapa = (valor: string) => ETAPA_ETIQUETA[valor] ?? valor;

/** Los mismos colores exactos que ClickUp le da a cada etapa en «Compras Dropi PA Panamá» (campo
 * personalizado «Etapa»), tomados de ahí para que la insignia se vea igual en nuestro sistema. */
const ETAPA_COLOR: Record<string, string> = {
  backlog: "#667684",
  solicitud_local: "#ffc500",
  solicitud_internacional: "#3082B7",
  cotizar: "#f9d900",
  enviado_cotizacion: "#ff9f43",
  cotizado: "#7C4DFF",
  evaluacion_proveedor: "#04A9F4",
  solicitud_proveedor: "#12cdd4",
  compra_pago: "#f9d900",
  produccion: "#3397dd",
  tracking: "#8ed401",
  aviso_logistica: "#FF7FAB",
  arribo_mercancia: "#EA80FC",
  llegada_puerto_lote_1: "#E040FB",
  llegada_puerto_lote_2: "#BA68C8",
  llegada_puerto_lote_3: "#9C27B0",
  en_bodega: "#26C6DA",
  completado: "#1bbc9c",
  descartado: "#e50000",
};

export const colorEtapa = (valor: string) => ETAPA_COLOR[valor] ?? "#8D8D8D";

/** El «Estado» de ClickUp: un semáforo aparte de la «Etapa», más simple — no sigue el mismo orden ni las
 * mismas 14 paradas, es la columna que estaba entre «Etapa» y «Proveedor» en la lista de ClickUp. */
export const ESTADOS_COMPRA = [
  { valor: "backlog", etiqueta: "Backlog" },
  { valor: "pendiente", etiqueta: "Pendiente" },
  { valor: "en_gestion", etiqueta: "En Gestión" },
  { valor: "hecho", etiqueta: "Hecho" },
  { valor: "en_revision", etiqueta: "En Revisión" },
  { valor: "aprobado", etiqueta: "Aprobado" },
  { valor: "rechazado", etiqueta: "Rechazado" },
  { valor: "completado", etiqueta: "Completado" },
] as const;

const ESTADO_ETIQUETA: Record<string, string> = Object.fromEntries(ESTADOS_COMPRA.map((e) => [e.valor, e.etiqueta]));

export const etiquetaEstado = (valor: string) => ESTADO_ETIQUETA[valor] ?? valor;

/** Los mismos colores exactos que ClickUp le da al «Estado» nativo de la tarea en «Compras Dropi PA
 * Panamá», leídos de su selector de estado para que la insignia se vea igual en nuestro sistema. */
const ESTADO_COLOR: Record<string, string> = {
  backlog: "#8D8D8D",
  pendiente: "#ED5F00",
  en_gestion: "#FFC53D",
  hecho: "#64C6A2",
  en_revision: "#ED5F00",
  aprobado: "#0880EA",
  rechazado: "#9C2BAD",
  completado: "#299764",
};

export const colorEstado = (valor: string) => ESTADO_COLOR[valor] ?? "#8D8D8D";

/**
 * Lo que se archiva (se oculta por defecto, detrás del botón «Cerrados») lo decide el **Estado**, no la etapa: una compra se
 * archiva cuando su Estado es «Completado». La etapa puede estar en «Completado» porque el producto ya llegó y la compra
 * seguir «En Gestión» (falta pagar, reclamar…): mientras tanto se sigue viendo. Los tiempos y lo atrasado siguen
 * midiéndose por etapa (ver `calculos-compras.ts`).
 */
const ESTADOS_ARCHIVADOS = ["completado"];

/** Precio por unidad: no se guarda (es una fórmula, como en ClickUp), se calcula al mostrarla. */
export const valorUnitario = (c: FilaCompra): number | null =>
  c.montoTotal !== null && c.qtyTotal ? c.montoTotal / c.qtyTotal : null;

/** «OC-0123»: el número de orden de compra como se muestra. */
export const numeroOC = (n: number) => `OC-${String(n).padStart(4, "0")}`;

/**
 * El orden de la lista de Compras (pedido de Hernán, 8 oct 2026): por código, para que dentro de cada grupo (etapa…) las
 * compras queden en secuencia aunque hayan llegado salteadas. Cada prefijo junto (ECOM01, ECOM03, PA…) y, dentro de él, del
 * número mayor al menor; las que no tienen código, al final, por N.º OC.
 */
export function compararPorCodigo(a: Pick<FilaCompra, "codigo" | "numero">, b: Pick<FilaCompra, "codigo" | "numero">): number {
  const partes = (c: string | null) => {
    const m = c?.match(/^(.*?)-?(\d+)$/);
    return m ? { prefijo: m[1], n: Number(m[2]) } : null;
  };
  const pa = partes(a.codigo);
  const pb = partes(b.codigo);
  if (!pa || !pb) return pa ? -1 : pb ? 1 : b.numero - a.numero;
  return pa.prefijo.localeCompare(pb.prefijo) || pb.n - pa.n || b.numero - a.numero;
}

/**
 * El título de una compra: su N.º OC. El nombre que traía de ClickUp ya no se usa (14 oct 2026): una compra se identifica
 * por sus códigos (N.º OC y código del país) y lo que lleva se ve en sus productos. La columna `nombre` sigue en la base.
 */
export const tituloCompra = (c: Pick<FilaCompra, "numero">) => numeroOC(c.numero);

/** «1.000 × Faja · Beige / S, 500 × Truly…» (hasta `max`, y «y N más»). */
/** Cuántos productos más trae la compra además del primero (el de la foto comercial): distintos por su código. */
export function otrosProductos(lineas: FilaCompra["lineas"]): number {
  return Math.max(0, new Set(lineas.map((l) => l.codigo)).size - 1);
}

export function resumenLineas(lineas: FilaCompra["lineas"], max = 3): string {
  const partes = lineas.slice(0, max).map((l) => `${l.cantidad.toLocaleString("es-PA")} × ${l.nombre || l.codigo}`);
  return lineas.length > max ? `${partes.join(", ")} y ${lineas.length - max} más` : partes.join(", ");
}

/** Cómo se filtra, agrupa y oculta lo cerrado en la tabla de Compras. */
export const DEF_COMPRAS: DefTabla<FilaCompra> = {
  clave: "compras",
  campos: [
    {
      id: "pais",
      etiqueta: "País",
      tipo: "seleccion",
      valores: (c) => [c.paisCodigo ?? SIN_VALOR],
      etiquetaSinValor: "Importadora",
      agrupable: true,
    },
    {
      id: "etapa",
      etiqueta: "Etapa",
      tipo: "seleccion",
      valores: (c) => [c.etapa],
      opciones: () => ETAPAS_COMPRA.map((e) => ({ valor: e.valor, etiqueta: e.etiqueta })),
      agrupable: true,
      ordenGrupos: ETAPAS_COMPRA.map((e) => e.valor),
      colorValor: (v) => colorEtapa(v),
    },
    {
      id: "prioridad",
      etiqueta: "Prioridad",
      tipo: "seleccion",
      valores: (c) => [c.prioridad ?? SIN_VALOR],
      opciones: () => PRIORIDADES.map((p) => ({ valor: p.valor, etiqueta: p.etiqueta })),
      etiquetaSinValor: "Sin prioridad",
      agrupable: true,
      ordenGrupos: PRIORIDADES.map((p) => p.valor),
      colorValor: (v) => colorPrioridad(v),
    },
    {
      id: "estado",
      etiqueta: "Estado",
      tipo: "seleccion",
      valores: (c) => [c.estado],
      opciones: () => ESTADOS_COMPRA.map((e) => ({ valor: e.valor, etiqueta: e.etiqueta })),
      agrupable: true,
      ordenGrupos: ESTADOS_COMPRA.map((e) => e.valor),
      colorValor: (v) => colorEstado(v),
    },
    {
      id: "proveedor",
      etiqueta: "Proveedor",
      tipo: "seleccion",
      valores: (c) => [c.proveedor ?? SIN_VALOR],
      etiquetaSinValor: "Sin proveedor",
      agrupable: true,
      colorValor: (v) => colorProveedor(v),
    },
    {
      id: "ventaImportacion",
      etiqueta: "Tipo de venta",
      tipo: "seleccion",
      valores: (c) => [c.ventaImportacion ? "si" : "no"],
      opciones: () => [
        { valor: "no", etiqueta: "Proveeduría" },
        { valor: "si", etiqueta: "Venta de importación" },
      ],
      agrupable: true,
    },
    {
      id: "agenteEnvio",
      etiqueta: "Agente de envío",
      tipo: "seleccion",
      valores: (c) => [c.agenteEnvio ?? SIN_VALOR],
      etiquetaSinValor: "Sin agente",
      agrupable: true,
    },
    {
      id: "tienda",
      etiqueta: "Destino",
      tipo: "seleccion",
      valores: (c) => (c.tiendas.length ? c.tiendas : [SIN_VALOR]),
      etiquetaSinValor: "Sin destino",
      agrupable: true,
    },
    {
      id: "viaEnvio",
      etiqueta: "Vía de envío",
      tipo: "seleccion",
      valores: (c) => (c.viaEnvio.length ? c.viaEnvio : [SIN_VALOR]),
      opciones: () => VIAS_ENVIO.map((v) => ({ valor: v.valor, etiqueta: v.etiqueta })),
      etiquetaSinValor: "Sin vía",
      agrupable: true,
    },
    {
      id: "etiquetas",
      etiqueta: "Etiquetas",
      tipo: "seleccion",
      valores: (c) => (c.etiquetas.length ? c.etiquetas : [SIN_VALOR]),
      // En los filtros y los grupos, en mayúsculas como en las pastillas.
      formatearValor: (v) => v.toUpperCase(),
      etiquetaSinValor: "Sin etiquetas",
      agrupable: true,
    },
    {
      id: "planificacionMes",
      etiqueta: "Planificación",
      tipo: "seleccion",
      valores: (c) => [c.planificacion ?? SIN_VALOR],
      etiquetaSinValor: "Sin planificación",
      agrupable: true,
    },
    {
      id: "vinculo",
      etiqueta: "Productos",
      tipo: "seleccion",
      valores: (c) => [c.tipo !== "pais" ? "no_aplica" : c.productos > 0 ? "con" : "sin"],
      opciones: () => [
        { valor: "sin", etiqueta: "Sin productos vinculados" },
        { valor: "con", etiqueta: "Con productos vinculados" },
        { valor: "no_aplica", etiqueta: "Importadora (no lleva)" },
      ],
      agrupable: true,
    },
    { id: "nombreCompra", etiqueta: "Orden de compra", tipo: "texto", valor: (c) => `${numeroOC(c.numero)} ${c.codigo ?? ""} ${c.proveedor ?? ""} ${c.lineas.map((l) => `${l.codigo} ${l.nombre}`).join(" ")}` },
    { id: "codigo", etiqueta: "Código", tipo: "texto", valor: (c) => c.codigo ?? "" },
    { id: "qtyTotal", etiqueta: "Cantidad total", tipo: "numero", valor: (c) => c.qtyTotal },
    { id: "cajasProveedor", etiqueta: "Cajas (Cartons)", tipo: "numero", valor: (c) => c.cajasProveedor },
    {
      id: "etiquetaCajas",
      etiqueta: "Etiqueta de las cajas",
      tipo: "seleccion",
      valores: (c) => [c.etiquetasCajas > 0 ? "con" : "sin"],
      opciones: () => [
        { valor: "con", etiqueta: "Con etiqueta" },
        { valor: "sin", etiqueta: "Sin etiqueta" },
      ],
      agrupable: true,
    },
    {
      id: "especificaciones",
      etiqueta: "Especificaciones",
      tipo: "seleccion",
      valores: (c) => [c.especificaciones ? "con" : "sin"],
      opciones: () => [
        { valor: "con", etiqueta: "Con especificaciones" },
        { valor: "sin", etiqueta: "Sin especificaciones" },
      ],
      agrupable: true,
    },
    { id: "montoTotal", etiqueta: "Monto Total", tipo: "numero", valor: (c) => c.montoTotal },
    { id: "valorUnitario", etiqueta: "Valor Unitario", tipo: "numero", valor: (c) => valorUnitario(c) },
    { id: "primerPago", etiqueta: "Primer Pago", tipo: "numero", valor: (c) => c.primerPago },
    { id: "segundoPago", etiqueta: "Segundo Pago", tipo: "numero", valor: (c) => c.segundoPago },
    {
      id: "pago1Quien",
      etiqueta: "Quién paga el 1.er pago",
      tipo: "seleccion",
      valores: (c) => [c.pago1Quien ?? SIN_VALOR],
      opciones: () => QUIEN_PAGA.map((q) => ({ valor: q.valor, etiqueta: q.etiqueta })),
      etiquetaSinValor: "Sin asignar",
      agrupable: true,
      colorValor: (v) => colorQuienPaga(v),
    },
    {
      id: "pago2Quien",
      etiqueta: "Quién paga el 2.º pago",
      tipo: "seleccion",
      valores: (c) => [c.pago2Quien ?? SIN_VALOR],
      opciones: () => QUIEN_PAGA.map((q) => ({ valor: q.valor, etiqueta: q.etiqueta })),
      etiquetaSinValor: "Sin asignar",
      agrupable: true,
      colorValor: (v) => colorQuienPaga(v),
    },
    { id: "pagadoAProveedor", etiqueta: "Pagado a Proveedor", tipo: "numero", valor: (c) => c.pagadoAProveedor },
    { id: "fechaLimite", etiqueta: "Fecha límite", tipo: "fecha", valor: (c) => c.fechaLimite },
    { id: "fechaLlegada", etiqueta: "Fecha de llegada", tipo: "fecha", valor: (c) => c.fechaLlegada },
    { id: "fechaLlegadaPuerto", etiqueta: "Fecha llegada a puerto", tipo: "fecha", valor: (c) => c.fechaLlegadaPuerto },
    { id: "recepcionadoEl", etiqueta: "Recepcionado (Despacho)", tipo: "fecha", valor: (c) => c.recepcionadoEl },
    { id: "fechaPago1", etiqueta: "Fecha de Pago (1)", tipo: "fecha", valor: (c) => c.fechaPago1 },
    { id: "fechaPago2", etiqueta: "Fecha de Pago (2)", tipo: "fecha", valor: (c) => c.fechaPago2 },
    { id: "fechaEnvio", etiqueta: "Fecha de Envío", tipo: "fecha", valor: (c) => c.fechaEnvio },
    { id: "creado", etiqueta: "Creada", tipo: "fecha", valor: (c) => c.creadoEn.slice(0, 10) },
    { id: "cerrado", etiqueta: "Cerrada", tipo: "fecha", valor: (c) => (c.cerradoEn ? c.cerradoEn.slice(0, 10) : null) },
    { id: "dias", etiqueta: "Días", tipo: "numero", valor: (c) => diasDeCompra(c) },
    { id: "factura", etiqueta: "Factura", tipo: "seleccion", valores: (c) => [c.factura ? "si" : "no"], opciones: () => [{ valor: "si", etiqueta: "Sí" }, { valor: "no", etiqueta: "No" }] },
    { id: "financiamiento", etiqueta: "Financiamiento", tipo: "seleccion", valores: (c) => [c.financiamiento ? "si" : "no"], opciones: () => [{ valor: "si", etiqueta: "Sí" }, { valor: "no", etiqueta: "No" }] },
  ],
  // Como una lista de ClickUp: arranca agrupada por Etapa, en el orden del flujo. Cada persona puede agrupar por otra cosa.
  vistaInicial: { agrupar: "etapa" },
  csvAntes: [
    { etiqueta: "N.º OC", valor: (c) => numeroOC(c.numero) },
    { etiqueta: "Código", valor: (c) => c.codigo ?? "" },
    { etiqueta: "Tipo", valor: (c) => (c.tipo === "importacion" ? "Importadora" : "País") },
  ],
  cerrados: {
    etiqueta: "Cerrados",
    esCerrado: (c) => ESTADOS_ARCHIVADOS.includes(c.estado),
    campoEstado: "estado",
    valoresCerrados: ESTADOS_ARCHIVADOS,
    ocultosPorDefecto: true,
    exclusivo: true,
  },
  total: (c) => c.montoTotal ?? 0,
};

/** La misma tabla en un espacio que no es el 1: «Quién paga» sin los nombres de la gente del Espacio 1. */
export const DEF_COMPRAS_SIN_PERSONAS: DefTabla<FilaCompra> = {
  ...DEF_COMPRAS,
  campos: DEF_COMPRAS.campos.map((c) =>
    c.tipo === "seleccion" && (c.id === "pago1Quien" || c.id === "pago2Quien") ? { ...c, opciones: () => opcionesQuienPaga(false).map((q) => ({ valor: q.valor, etiqueta: q.etiqueta })) } : c,
  ),
};
