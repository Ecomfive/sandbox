// Recepción, dañados y mermas (regla oficial de costeo de Ecomfive, vigente desde el 16 dic 2026; PDF de Francis y hoja de
// María José). Todo lo que llega distinto a lo comprado o se daña se anota en `wms_diferencias` (migración 1035): bodega y
// despacho registran qué pasó, sin ver costos; Compras y Administración, con el costo, deciden si es merma o reclamo.
// Lógica pura, con prueba en `diferencias.test.ts`.

export const ORIGENES = [
  { id: "recepcion", etiqueta: "Recepción" },
  { id: "despacho", etiqueta: "Despacho" },
  { id: "devolucion", etiqueta: "Devolución" },
  { id: "muestra", etiqueta: "Muestra" },
  // Desde el 22 dic 2026 (migración 1072, pedido de María José): pérdidas que no son un daño ni vienen de un pedido.
  { id: "perdida", etiqueta: "Faltante o pérdida" },
  { id: "vencido", etiqueta: "Vencido" },
  { id: "uso_interno", etiqueta: "Fotos o uso interno" },
  { id: "otro", etiqueta: "Otro" },
  // Desde el 23 dic 2026 (pedido de María José): se reembolsó el pedido y al cliente no se le retira el producto.
  { id: "reembolso_sin_retiro", etiqueta: "Reembolso sin retiro" },
] as const;
export type Origen = (typeof ORIGENES)[number]["id"];
export const esOrigen = (v: unknown): v is Origen => ORIGENES.some((o) => o.id === v);
/**
 * «Baja de stock» (24 dic 2026, migración 1214): lo que deja «Dar de baja todo» en la ficha de un producto. No se registra a mano (no está en `ORIGENES`) ni es una merma para Finanzas:
 * solo queda a la vista en el registro de Defectuosos, con su bodega y su motivo, y no se anula (no devuelve unidades).
 */
export const ORIGEN_BAJA_TOTAL = "baja_total";
export const esBajaTotal = (v: string) => v === ORIGEN_BAJA_TOTAL;
export const etiquetaOrigen = (v: string) => (esBajaTotal(v) ? "Baja de stock" : (ORIGENES.find((o) => o.id === v)?.etiqueta ?? v));
/** Como se lee al elegirlo. */
export const etiquetaLargaOrigen = (v: string) => (v === "reembolso_sin_retiro" ? "Reembolso sin retiro (el cliente se queda el producto)" : v === "perdida" ? "Faltante o pérdida en bodega / depósito externo" : v === "uso_interno" ? "Sacado para fotos o uso interno" : v === "otro" ? "Otro (explícalo en la nota)" : etiquetaOrigen(v));

/** Los orígenes que solo existen en Panamá, donde Finanzas trabaja las mermas. */
const ORIGENES_DE_PERDIDA: readonly string[] = ["perdida", "vencido", "uso_interno", "otro"];
export const esOrigenDePerdida = (v: string) => ORIGENES_DE_PERDIDA.includes(v);
/**
 * «Reembolso sin retiro»: la unidad ya salió con el pedido y no vuelve, así que no mueve el inventario; llega a Mermas por aprobar con su costo, a cargo de
 * la tienda del pedido (Clicksi: se le cobra). Como las pérdidas, solo está en Panamá, donde Finanzas trabaja las mermas.
 */
export const ORIGEN_SIN_RETIRO = "reembolso_sin_retiro";
export const esSinRetiro = (v: string) => v === ORIGEN_SIN_RETIRO;
const SOLO_PANAMA: readonly string[] = [...ORIGENES_DE_PERDIDA, ORIGEN_SIN_RETIRO];
export const soloEnPanama = (v: string) => SOLO_PANAMA.includes(v);
export const origenesDe = (pais: string | null | undefined) => ORIGENES.filter((o) => pais === "PA" || !soloEnPanama(o.id));

/** Un faltante o algo que se sacó ya no está en la bodega: baja el físico. Lo demás sigue ahí sin venderse: queda como dañado. */
export const saleDelFisico = (origen: string) => origen === "perdida" || origen === "uso_interno";
/** Lo que se registra sin tocar el inventario: la unidad ya salió con el pedido (reembolso sin retiro). */
export const noMueveInventario = (origen: string) => esSinRetiro(origen);

/** El motivo que se guarda según el origen, cuando no viene de Recepción. */
export const motivoDeOrigen = (origen: Origen): Motivo => (origen === "reembolso_sin_retiro" ? "sin_retiro" : origen === "perdida" ? "faltante" : origen === "vencido" || origen === "uso_interno" || origen === "otro" ? origen : "danado");

/** Por qué lo que llegó no es lo comprado. «Dañado» es también el motivo de todo lo que se registra fuera de Recepción. */
export const MOTIVOS = [
  { id: "lote_parcial", etiqueta: "Lote parcial (el resto viene después)" },
  { id: "faltante", etiqueta: "Faltante" },
  { id: "danado", etiqueta: "Llegaron dañadas" },
  { id: "de_mas", etiqueta: "Unidades de más" },
  { id: "cambiado", etiqueta: "Producto cambiado" },
  { id: "vencido", etiqueta: "Vencido" },
  { id: "uso_interno", etiqueta: "Fotos o uso interno" },
  { id: "otro", etiqueta: "Otro" },
  { id: "sin_retiro", etiqueta: "Reembolso sin retiro" },
  { id: "baja_total", etiqueta: "Baja de stock" },
] as const;
export type Motivo = (typeof MOTIVOS)[number]["id"];
export const esMotivo = (v: unknown): v is Motivo => MOTIVOS.some((m) => m.id === v);
export const etiquetaMotivo = (v: string) => MOTIVOS.find((m) => m.id === v)?.etiqueta ?? v;
export const MOTIVO_CORTO: Record<Motivo, string> = { lote_parcial: "Lote parcial", faltante: "Faltante", danado: "Dañado", de_mas: "De más", cambiado: "Producto cambiado", vencido: "Vencido", uso_interno: "Uso interno", otro: "Otro", sin_retiro: "Sin retiro", baja_total: "Baja de stock" };

/** Los motivos que explican una diferencia entre «Llegaron» y «Pedidas» (lo dañado se cuenta aparte, en su casilla). */
export const MOTIVOS_DE_CONTEO: Motivo[] = ["lote_parcial", "faltante", "de_mas", "cambiado"];

export const TIENDAS = ["ECOMFIVE", "Oferfy", "Nuvo", "Kenku", "Clicksi"] as const;
export type Tienda = (typeof TIENDAS)[number];
export const esTienda = (v: unknown): v is Tienda => TIENDAS.includes(v as Tienda);
/** Las que pueden asumir una merma: a Clicksi se le cobra en su factura, con pruebas. */
export const TIENDAS_QUE_ASUMEN = TIENDAS.filter((t) => t !== "Clicksi");
/** Las tiendas de la lista son del Espacio 1 (la base solo admite esas): en otro espacio lo asume la propia empresa. */
export const tiendasDeDiferencia = (principal: boolean, asumen: boolean): readonly Tienda[] => (principal ? (asumen ? TIENDAS_QUE_ASUMEN : TIENDAS) : ["ECOMFIVE"]);

/** Desde cuántas unidades faltantes la foto es obligatoria en Recepción (con eso se hace el reclamo). */
export const FALTANTE_CON_FOTO = 50;
export const MAX_PRUEBAS = 6;
export const MAX_BYTES_FOTO = 15 * 1024 * 1024;
export const MAX_BYTES_VIDEO = 50 * 1024 * 1024;
export const BUCKET_DIFERENCIAS = "wms-diferencias";

/** Si en Recepción esa línea necesita foto: cuando llega algo dañado y cuando faltan 50 unidades o más. */
export const pideFoto = (d: { motivo: Motivo | null; diferencia: number; danadas: number }): boolean => d.danadas > 0 || (d.motivo === "faltante" && -d.diferencia >= FALTANTE_CON_FOTO);

/** Los motivos que valen para una diferencia: si faltan, lote parcial, faltante o cambiado; si sobran, de más o cambiado. */
export const motivosPara = (diferencia: number): Motivo[] => (diferencia < 0 ? ["lote_parcial", "faltante", "cambiado"] : diferencia > 0 ? ["de_mas", "cambiado"] : []);

/** La carpeta del almacén donde una persona sube sus pruebas antes de guardar el registro. */
export const carpetaDePruebas = (usuarioId: string) => `pruebas/${usuarioId}/`;

/** De lo que manda la pantalla, las rutas que sí son de esa persona (sin repetir y con tope). */
export function rutasDePruebas(rutas: unknown, usuarioId: string): string[] {
  if (!Array.isArray(rutas)) return [];
  const base = carpetaDePruebas(usuarioId);
  const ok = rutas.filter((r): r is string => typeof r === "string" && r.startsWith(base) && !r.includes("..") && r.length <= 300 && /^[\w./ -]+$/.test(r));
  return [...new Set(ok)].slice(0, MAX_PRUEBAS);
}

// ---------------------------------------------------------------------------------------------
// Registro desde Defectuosos (despacho, devoluciones, muestras)
// ---------------------------------------------------------------------------------------------

export interface DatosRegistro {
  skuId: string;
  unidades: number;
  origen: Origen;
  tienda: Tienda;
  /** Quién la asume cuando lo eligió la persona (los orígenes de pérdida); null: lo decide la regla. */
  asume: Tienda | null;
  descripcion: string;
  pedido: string | null;
  guia: string | null;
  transportista: string | null;
  fechaDevolucion: string | null;
  culpaNuestra: boolean;
  bodegaId: string | null;
  marcarEnInventario: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const limpio = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * Revisa lo que manda la ficha «Registrar defectuoso». Si la tienda es Clicksi, las pruebas son obligatorias: foto o video,
 * número de pedido y guía, transportista y fecha de la devolución (como se le cobra, sin pruebas no se puede cobrar).
 */
export function leerRegistro(get: (campo: string) => unknown, pruebas: number): DatosRegistro | { error: string } {
  const skuId = limpio(get("sku_maestro_id"), 40);
  if (!UUID.test(skuId)) return { error: "Elige el producto." };
  const unidades = Number(limpio(get("unidades"), 12));
  if (!Number.isInteger(unidades) || unidades <= 0 || unidades > 1_000_000) return { error: "Escribe cuántas unidades son (un número entero mayor que cero)." };
  const origen = limpio(get("origen"), 20);
  if (!esOrigen(origen)) return { error: "Elige el origen." };
  const tienda = limpio(get("tienda"), 20);
  if (!esTienda(tienda)) return { error: "Elige la tienda." };
  const descripcion = limpio(get("descripcion"), 600);
  if (descripcion.length < 3) return { error: "Describe qué pasó (por ejemplo «frasco roto»)." };
  if (esOrigenDePerdida(origen) && tienda === "Clicksi") return { error: CLICKSI_NO_ASUME };
  const pedido = limpio(get("pedido"), 60) || null;
  const sinRetiro = esSinRetiro(origen);
  if (sinRetiro && !pedido) return { error: "Escribe el número de pedido: un reembolso sin retiro siempre va con su pedido." };
  const guia = limpio(get("guia"), 80) || null;
  const transportista = limpio(get("transportista"), 80) || null;
  const fd = limpio(get("fecha_devolucion"), 10);
  if (fd && (!FECHA.test(fd) || Number.isNaN(Date.parse(fd)))) return { error: "La fecha de la devolución no es válida." };
  // Sin retiro no hay devolución: a Clicksi tampoco se le piden guía, transportista ni fecha de devolución (solo el pedido).
  if (tienda === "Clicksi" && !sinRetiro) {
    const faltan = [!pruebas && "la foto o el video", !pedido && "el número de pedido", !guia && "la guía", !transportista && "el transportista o repartidor", !fd && "la fecha de la devolución"].filter(Boolean);
    if (faltan.length) return { error: `Clicksi siempre va con pruebas. Falta: ${faltan.join(", ")}.` };
  }
  const bodega = limpio(get("bodega_id"), 40);
  return {
    skuId,
    unidades,
    origen,
    tienda,
    asume: esOrigenDePerdida(origen) ? tienda : null,
    descripcion,
    pedido,
    guia,
    transportista,
    fechaDevolucion: fd || null,
    culpaNuestra: get("culpa_nuestra") === "on" || get("culpa_nuestra") === "true",
    // Sin retiro no se toca ninguna bodega: la unidad ya salió con el pedido.
    bodegaId: !sinRetiro && UUID.test(bodega) ? bodega : null,
    marcarEnInventario: !sinRetiro && (get("marcar") === "on" || get("marcar") === "true") && UUID.test(bodega),
  };
}

const CLICKSI_NO_ASUME = "A Clicksi no se le pasa como merma: se le cobra con sus pruebas. Regístralo como Despacho o Devolución, o elige la tienda que la asume.";

/**
 * Lo que se pide para que unas unidades lleguen a Finanzas como merma sin pasar por la ficha «Registrar»: una baja, unas
 * retenidas que se dan por perdidas o las dañadas de antes («Pasar a Finanzas»): origen, tienda que la asume y nota.
 */
export function leerMerma(d: { origen: unknown; tienda: unknown; nota: unknown }): { origen: Origen; asume: Tienda; motivo: Motivo; nota: string } | { error: string } {
  if (!esOrigen(d.origen)) return { error: "Elige el origen." };
  if (!esTienda(d.tienda)) return { error: "Elige la tienda que la asume." };
  if (d.tienda === "Clicksi") return { error: CLICKSI_NO_ASUME };
  const nota = limpio(d.nota, 600);
  if (nota.length < 3) return { error: "Escribe la nota: qué pasó con esas unidades." };
  return { origen: d.origen, asume: d.tienda, motivo: motivoDeOrigen(d.origen), nota };
}

// ---------------------------------------------------------------------------------------------
// Merma o reclamo (solo Finanzas)
// ---------------------------------------------------------------------------------------------

/** Desde este costo por unidad un producto es de «alto costo». */
export const ALTO_COSTO = 10;

/** Los mínimos de la regla: desde cuántas unidades se reclama al proveedor. */
export const MINIMOS = {
  bajo: { faltante: 50, danado: 21 },
  alto: { faltante: 5, danado: 3 },
} as const;

export type Tratamiento = "merma" | "reclamo" | "cobrar" | "informativo" | "sin_costo";

export interface ParaClasificar {
  origen: string;
  motivo: string;
  tienda: string;
  culpaNuestra: boolean;
  /** Quién la asume, si se eligió al registrarla: entonces es merma, sin pasar por los mínimos del reclamo. */
  asume?: string | null;
  /** Costo por unidad de la compra (o del producto ese día); null si no se conoce. */
  costo: number | null;
  /** Unidades del mismo motivo en la misma compra y producto (los mínimos se miran sobre el total de la llegada). */
  unidadesDelCaso: number;
}

/**
 * Qué es cada caso. Lo de Recepción (faltantes y dañadas) se compara con los mínimos de la regla según el costo: si los
 * alcanza, se reclama al proveedor; si no, es merma. Un lote parcial, unidades de más o un producto cambiado no son pérdida.
 * Lo de despacho, devoluciones y muestras es siempre merma, salvo lo de Clicksi, que se le cobra en su factura del mes
 * (a menos que el daño haya sido por mal empaquetado nuestro).
 */
export function tratamientoDe(d: ParaClasificar): Tratamiento {
  if (esBajaTotal(d.origen)) return "informativo";
  if (d.asume) return "merma";
  if (d.tienda === "Clicksi" && d.origen !== "recepcion" && !d.culpaNuestra) return "cobrar";
  if (d.origen !== "recepcion") return "merma";
  if (d.motivo !== "faltante" && d.motivo !== "danado") return "informativo";
  if (d.costo === null || !(d.costo > 0)) return "sin_costo";
  const minimo = MINIMOS[d.costo >= ALTO_COSTO ? "alto" : "bajo"][d.motivo];
  return d.unidadesDelCaso >= minimo ? "reclamo" : "merma";
}

/** Quién asume la merma: quien se eligió al registrarla; si no, Recepción y Muestras, ECOMFIVE; Despacho o Devolución, la tienda del pedido; el mal empaquetado nuestro en un pedido de Clicksi, ECOMFIVE. */
export function asumeDe(d: { origen: string; tienda: string; culpaNuestra: boolean; asume?: string | null }): Tienda {
  if (esTienda(d.asume)) return d.asume;
  if (d.origen === "recepcion" || d.origen === "muestra") return "ECOMFIVE";
  if (d.tienda === "Clicksi") return d.culpaNuestra ? "ECOMFIVE" : "Clicksi";
  return esTienda(d.tienda) ? d.tienda : "ECOMFIVE";
}

export const RESULTADOS_RECLAMO = [
  { id: "repuso", etiqueta: "El proveedor repuso" },
  { id: "desconto", etiqueta: "El proveedor descontó" },
  { id: "no_respondio", etiqueta: "No respondió (pasa a merma)" },
] as const;
export type ResultadoReclamo = (typeof RESULTADOS_RECLAMO)[number]["id"];
export const esResultadoReclamo = (v: unknown): v is ResultadoReclamo => RESULTADOS_RECLAMO.some((r) => r.id === v);

export type EstadoCaso =
  | "informativo"
  | "sin_costo"
  | "reclamo_abierto"
  | "reclamo_resuelto"
  | "merma_por_aprobar"
  | "merma_aprobada"
  | "en_libro"
  | "por_cobrar"
  | "cobrado";

export const ETIQUETA_ESTADO_CASO: Record<EstadoCaso, string> = {
  informativo: "Sin pérdida",
  sin_costo: "Falta el costo",
  reclamo_abierto: "Reclamo abierto",
  reclamo_resuelto: "Reclamo resuelto",
  merma_por_aprobar: "Merma por aprobar",
  merma_aprobada: "Merma aprobada",
  en_libro: "En libro",
  por_cobrar: "Por cobrar a Clicksi",
  cobrado: "Cobrado a Clicksi",
};

export interface EstadoGuardado {
  reclamoResultado: string | null;
  mermaAprobadaEn: string | null;
  movimientoId: string | null;
  cobradoEn: string | null;
}

/** En qué va un caso: un reclamo que no se resuelve pasa a merma, y la merma queda «por aprobar» hasta que se aprueba. */
export function estadoDeCaso(t: Tratamiento, g: EstadoGuardado): EstadoCaso {
  if (t === "informativo" || t === "sin_costo") return t;
  if (t === "cobrar") return g.cobradoEn ? "cobrado" : "por_cobrar";
  if (t === "reclamo") {
    if (!g.reclamoResultado) return "reclamo_abierto";
    if (g.reclamoResultado !== "no_respondio") return "reclamo_resuelto";
  }
  if (g.movimientoId) return "en_libro";
  return g.mermaAprobadaEn ? "merma_aprobada" : "merma_por_aprobar";
}

// ---------------------------------------------------------------------------------------------
// Pasar al libro
// ---------------------------------------------------------------------------------------------

export const TIPO_MERMA = "Merma y faltantes de inventario";
export const ORIGEN_LIBRO_MERMA = "merma_bodega";

/** La unidad del libro de cada tienda que asume (se busca por nombre, el primero que exista). */
export const UNIDAD_DE_TIENDA: Record<Exclude<Tienda, "Clicksi">, string[]> = {
  ECOMFIVE: ["ECOMFIVE"],
  Oferfy: ["OFERFY PAN", "OFERFY"],
  Nuvo: ["NUVO PAN", "NUVO"],
  Kenku: ["KENKU PAN", "KENKU"],
};

export interface MermaParaLibro {
  id: string;
  numero: number;
  fecha: string;
  origen: string;
  asume: Tienda;
  unidades: number;
  costo: number;
}

export interface LineaLibro {
  clave: string;
  periodo: string;
  /** La fecha de la línea: la última llegada (o registro) del grupo. */
  fecha: string;
  asume: Tienda;
  origen: string;
  monto: number;
  unidades: number;
  descripcion: string;
  ids: string[];
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const numeroDiferencia = (n: number) => `DIF-${String(n).padStart(4, "0")}`;

/** Las líneas que dejan en el libro las mermas elegidas: una por mes, tienda que asume y origen. */
export function lineasParaLibro(mermas: MermaParaLibro[]): LineaLibro[] {
  const grupos = new Map<string, MermaParaLibro[]>();
  for (const m of mermas) {
    if (m.asume === "Clicksi" || !(m.costo > 0) || !(m.unidades > 0)) continue;
    const k = `${m.fecha.slice(0, 7)}|${m.asume}|${m.origen}`;
    grupos.set(k, [...(grupos.get(k) ?? []), m]);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([clave, ms]) => {
      const orden = [...ms].sort((a, b) => a.numero - b.numero);
      const unidades = orden.reduce((a, m) => a + m.unidades, 0);
      return {
        clave,
        periodo: `${orden[0].fecha.slice(0, 7)}-01`,
        fecha: orden.map((m) => m.fecha).sort().at(-1)!,
        asume: orden[0].asume,
        origen: orden[0].origen,
        monto: r2(orden.reduce((a, m) => a + m.unidades * m.costo, 0)),
        unidades,
        descripcion: `Merma de inventario · ${etiquetaOrigen(orden[0].origen)} · ${unidades} u. · ${orden.map((m) => numeroDiferencia(m.numero)).join(", ")}`.slice(0, 480),
        ids: orden.map((m) => m.id),
      };
    });
}
