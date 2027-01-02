import { diaEnPanama } from "@/lib/dia-panama";
// Gestión de tienda › Envíos Delivery y Devoluciones (migración 0970): lo que leen sus páginas de `mon_despachos`, la misma tabla que llenaba Monday y
// que leen las entregas de los pedidos, Logística y la ficha del pedido. Las etiquetas se muestran limpias (`etiquetaLimpia`) y un pedido que está en el
// consolidado y en el tablero del repartidor sale una sola vez (`sinDuplicados`).

import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { SIN_TIENDA } from "@/lib/finanzas/tiendas-permitidas";
import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { Prepago } from "@/lib/tienda/pago-anticipado";
import { etiquetaLimpia, grupoDevolucion, grupoPorAsesores, sinDuplicados } from "./etiquetas";
import { conPrepago } from "./prepagados";

export type Clase = "ciudad" | "devolucion";

export interface FilaTablero {
  itemId: string;
  tableroId: string;
  origen: "monday" | "sistema";
  editadoEn: string | null;
  actualizado: string | null;
  nombre: string | null;
  numero: string | null;
  ordenId: string | null;
  tienda: string | null;
  courier: string | null;
  estado: string | null;
  edoPago: string | null;
  formaPago: string | null;
  porCobrar: number | null;
  cobrado: number | null;
  costeEnvio: number | null;
  turno: string | null;
  comentario: string | null;
  comprobantes: number;
  /** Los comprobantes tal como están guardados (enlace de Monday o `storage:<ruta>`), para verlos en el sistema. */
  archivos: string[];
  estadoAsesores: string | null;
  obsAsesores: string | null;
  /** El día (ciudad, AAAA-MM-DD) o el grupo (devoluciones). */
  dia: string | null;
  /** Si el repartidor la marcó desde su panel (24 nov 2026, migración 0362) y cuándo. */
  desdePanel: boolean;
  marcadoEn: string | null;
  grupo: string;
  posicion: number;
  /** Cuándo el sistema vio la fila por primera vez (migración 1284); Devoluciones se ordena por esto. Null sin la migración. */
  llegadaEn: string | null;
  /** Pagado por adelantado (26 dic 2026): «espera» = Conciliación no confirmó el dinero y no se entrega; «todo» = no se cobra nada (`porCobrar` va en 0); «parte» = lleva varios pedidos y solo alguno está pagado. */
  prepago: Prepago;
  /** «Recibido en bodega» (29 dic 2026, migración 1251): cuándo Despacho recibió el paquete que devolvió el delivery; undefined sin la migración. */
  recibidoBodega?: string | null;
  /** El motivo con que volvió (Reprogramó, Fuera de mi ruta, No responde…) y la fecha nueva, para decir si va a Reprogramados o a Devoluciones. */
  motivoDevolver?: string | null;
  reprogramadoPara?: string | null;
  /** Entrega en parte (29 dic 2026, migración 1252): «por_revisar» hasta que Despacho la revisa; `ibaCon` = la fila del envío con que iba lo que no se quedó. */
  entregaParcial?: "por_revisar" | "revisada" | null;
  ibaCon?: string | null;
  /** Fichas C a E (migración 1253): el paquete que falta (lo trae después o perdido) y cómo llegó el producto de un cambio o retiro. */
  faltaPaquete?: "lo_trae" | "perdido" | null;
  retiroRecibido?: "bueno" | "danado" | "no_vino" | null;
  retiroMotivo?: string | null;
  /** App 6 (migración 1255): si el delivery recogió el producto anterior de un cambio o retiro ('si', con foto) o el cliente no se lo dio ('no'). */
  recogido?: "si" | "no" | null;
  recogidoMotivo?: string | null;
}

export const COLUMNAS_DESPACHO =
  "item_id, tablero_id, origen, editado_en, actualizado_monday, nombre, numero_pedido, orden_id, tienda_texto, courier, estado, edo_pago, forma_pago, por_cobrar, monto_cobrado, coste_envio, turno, comentario, comprobantes, estado_asesores, observaciones_asesores, fecha_despacho, grupo, posicion";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Las columnas del panel del repartidor (migración 0362); sin la migración, la consulta va sin ellas. */
export const COLUMNAS_PANEL = ", marcado_desde, marcado_en";

/** Las columnas de Reprogramados y «Recibido en bodega» (migración 1251); sin la migración, la consulta va sin ellas. */
export const COLUMNAS_BODEGA = ", recibido_bodega_en, motivo_devolver, reprogramado_para";

/** Si ya está la migración 1251 (Reprogramados y «Recibido en bodega»). Una vez que está, no se vuelve a preguntar. */
let bodegaLista = false;
export async function hayReprogramados(supabase: SupabaseClient): Promise<boolean> {
  if (bodegaLista) return true;
  const { error } = await supabase.from("mon_despachos").select("recibido_bodega_en").limit(1);
  bodegaLista = !error;
  return bodegaLista;
}

/** Lo que el delivery dijo al recoger (migración 1255). */
export const COLUMNAS_RECOGIDO = ", recogido, recogido_motivo";

let recogidoListo = false;
export async function hayRecogido(supabase: SupabaseClient): Promise<boolean> {
  if (recogidoListo) return true;
  const { error } = await supabase.from("mon_despachos").select("recogido").limit(1);
  recogidoListo = !error;
  return recogidoListo;
}

/** Las columnas de las fichas C a E (migración 1253). */
// Sin `falta_costo`: el costo solo lo ve quien lleva el pago semanal (Control de envíos), no el tablero.
export const COLUMNAS_FICHAS = ", falta_paquete, retiro_recibido, retiro_motivo";

/** Si ya está la migración 1253. Una vez que está, no se vuelve a preguntar. */
let fichasListas = false;
export async function hayFichasDespacho(supabase: SupabaseClient): Promise<boolean> {
  if (fichasListas) return true;
  const { error } = await supabase.from("mon_despachos").select("retiro_recibido").limit(1);
  fichasListas = !error;
  return fichasListas;
}

/** Las columnas de la entrega en parte (migración 1252). */
export const COLUMNAS_PARCIAL = ", entrega_parcial, iba_con";

/** Si ya está la migración 1252 (entregas en parte). Una vez que está, no se vuelve a preguntar. */
let parcialLista = false;
export async function hayEntregaParcial(supabase: SupabaseClient): Promise<boolean> {
  if (parcialLista) return true;
  const { error } = await supabase.from("mon_despachos").select("entrega_parcial").limit(1);
  parcialLista = !error;
  return parcialLista;
}

/** Si ya está la migración 0362 (lo marcado desde el panel del repartidor). */
let panelListo = false;
export async function hayPanelRepartidor(supabase: SupabaseClient): Promise<boolean> {
  // Una vez que está, está (la migración no se deshace): no se vuelve a preguntar en cada carga.
  if (panelListo) return true;
  const { error } = await supabase.from("mon_despachos").select("marcado_desde").limit(1);
  panelListo = !error;
  return !error;
}

export function aFila(r: Record<string, unknown>, clase: Clase): FilaTablero {
  const dia = (r.fecha_despacho as string | null) ?? null;
  return {
    itemId: String(r.item_id),
    tableroId: String(r.tablero_id),
    origen: r.origen === "sistema" ? "sistema" : "monday",
    editadoEn: (r.editado_en as string | null) ?? null,
    actualizado: (r.actualizado_monday as string | null) ?? null,
    nombre: (r.nombre as string | null) ?? null,
    numero: (r.numero_pedido as string | null) ?? (r.nombre as string | null) ?? null,
    ordenId: (r.orden_id as string | null) ?? null,
    tienda: etiquetaLimpia("tienda", r.tienda_texto as string | null),
    courier: etiquetaLimpia("courier", r.courier as string | null),
    estado: etiquetaLimpia("estado", r.estado as string | null),
    edoPago: etiquetaLimpia("edo_pago", r.edo_pago as string | null),
    formaPago: etiquetaLimpia("forma_pago", r.forma_pago as string | null),
    porCobrar: num(r.por_cobrar),
    cobrado: num(r.monto_cobrado),
    costeEnvio: num(r.coste_envio),
    turno: etiquetaLimpia("turno", r.turno as string | null),
    comentario: (r.comentario as string | null) ?? null,
    comprobantes: Array.isArray(r.comprobantes) ? r.comprobantes.length : 0,
    archivos: Array.isArray(r.comprobantes) ? (r.comprobantes as string[]) : [],
    estadoAsesores: etiquetaLimpia("estado_asesores", r.estado_asesores as string | null),
    obsAsesores: (r.observaciones_asesores as string | null) ?? null,
    dia,
    desdePanel: r.marcado_desde === "panel",
    marcadoEn: (r.marcado_en as string | null) ?? null,
    // Con DESINTEGRADO o RECHAZADO de los asesores, la fila va a Rechazados / cancelados aunque Monday la tenga todavía en otro grupo (mover una fila de grupo no siempre cambia su fecha en Monday y no se lee).
    grupo: clase === "devolucion" ? (grupoPorAsesores(r.estado_asesores as string | null) ?? grupoDevolucion(r.grupo as string | null)) : (dia ?? "Sin día"),
    posicion: Number(r.posicion) || 0,
    llegadaEn: (r.llegada_en as string | null) ?? null,
    prepago: null,
    ...("recibido_bodega_en" in r
      ? { recibidoBodega: (r.recibido_bodega_en as string | null) ?? null, motivoDevolver: (r.motivo_devolver as string | null) ?? null, reprogramadoPara: (r.reprogramado_para as string | null) ?? null }
      : {}),
    ...("recogido" in r ? { recogido: (r.recogido as "si" | "no" | null) ?? null, recogidoMotivo: (r.recogido_motivo as string | null) ?? null } : {}),
    ...("falta_paquete" in r
      ? {
          faltaPaquete: (r.falta_paquete as "lo_trae" | "perdido" | null) ?? null,
          retiroRecibido: (r.retiro_recibido as "bueno" | "danado" | "no_vino" | null) ?? null,
          retiroMotivo: (r.retiro_motivo as string | null) ?? null,
        }
      : {}),
    ...("entrega_parcial" in r
      ? { entregaParcial: (r.entrega_parcial as "por_revisar" | "revisada" | null) ?? null, ibaCon: (r.iba_con as string | null) ?? null }
      : {}),
  };
}

/**
 * Con tiendas limitadas (17 nov 2026: la gente de Nuvo ve solo lo de Nuvo), solo las filas de sus tiendas; las que no tienen tienda reconocida no se ven.
 * Sin límite, todas.
 */
export function soloSusTiendas<Q>(q: Q, permitidas: string[] | null): Q {
  if (permitidas === null) return q;
  return (q as unknown as { in: (columna: string, valores: string[]) => Q }).in("unidad_id", permitidas.length ? permitidas : [SIN_TIENDA]);
}

/** El tablero consolidado de Monday (para preferir el del repartidor cuando un pedido está en los dos). */
let consolidadoGuardado: { valor: string | null; hasta: number } | null = null;
export async function tableroConsolidado(supabase: SupabaseClient): Promise<string | null> {
  // Casi nunca cambia: se recuerda 5 minutos.
  if (consolidadoGuardado && consolidadoGuardado.hasta > Date.now()) return consolidadoGuardado.valor;
  const { data } = await supabase.from("mon_config").select("tablero_id").eq("id", 1).maybeSingle();
  const valor = (data?.tablero_id as string | null) ?? null;
  consolidadoGuardado = { valor, hasta: Date.now() + 5 * 60_000 };
  return valor;
}

/**
 * Los repartos de ciudad de `desde` a `hasta` (AAAA-MM-DD), sin los archivados; con `archivados`, solo los archivados (de cualquier día).
 * `faltaMigracion` si faltan las columnas `clase` o `archivado_en` (migraciones 0970 y 0971 sin correr).
 */
export async function cargarCiudad(supabase: SupabaseClient, desde: string, hasta: string, archivados = false): Promise<{ filas: FilaTablero[]; faltaMigracion: boolean }> {
  let faltaMigracion = false;
  // Lo que no depende de nada, a la vez (antes, uno tras otro).
  const [conPanel, conBodega, conParcial, conFichas, conRecogido, permitidas, consolidado] = await Promise.all([
    hayPanelRepartidor(supabase),
    hayReprogramados(supabase),
    hayEntregaParcial(supabase),
    hayFichasDespacho(supabase),
    hayRecogido(supabase),
    cargarTiendasPermitidas(),
    tableroConsolidado(supabase),
  ]);
  const columnas = COLUMNAS_DESPACHO + (conPanel ? COLUMNAS_PANEL : "") + (conBodega ? COLUMNAS_BODEGA : "") + (conParcial ? COLUMNAS_PARCIAL : "") + (conFichas ? COLUMNAS_FICHAS : "") + (conRecogido ? COLUMNAS_RECOGIDO : "");
  const crudas = await traerTodasLasFilas<Record<string, unknown>>((d, h) => {
    const q = soloSusTiendas(supabase.from("mon_despachos").select(columnas).eq("clase", "ciudad"), permitidas);
    // Las columnas se arman según la migración 0362: el tipo de la respuesta se declara a mano.
    return (archivados ? q.not("archivado_en", "is", null) : q.is("archivado_en", null).gte("fecha_despacho", desde).lte("fecha_despacho", hasta)).order("item_id").range(d, h) as unknown as PromiseLike<{
      data: Record<string, unknown>[] | null;
      error: unknown;
    }>;
  }).catch(() => {
    faltaMigracion = true;
    return [] as Record<string, unknown>[];
  });
  const filas = crudas.map((r) => aFila(r, "ciudad"));
  return { filas: archivados ? filas : await conPrepago(supabase, sinDuplicados(filas, consolidado)), faltaMigracion };
}

/** Las devoluciones (todas las tiendas), sin las archivadas; con `archivados`, solo las archivadas. */
export async function cargarDevoluciones(supabase: SupabaseClient, archivados = false): Promise<{ filas: FilaTablero[]; faltaMigracion: boolean }> {
  let faltaMigracion = false;
  const permitidas = await cargarTiendasPermitidas();
  // Con la migración 1284 se trae y se ordena por cuándo llegó cada fila; sin ella, por el id de Monday (que también solo crece) y la lista carga igual.
  const leer = (conLlegada: boolean) =>
    traerTodasLasFilas<Record<string, unknown>>((d, h) => {
      const q = soloSusTiendas(supabase.from("mon_despachos").select(COLUMNAS_DESPACHO + (conLlegada ? ", llegada_en" : "")).eq("clase", "devolucion"), permitidas);
      const f = archivados ? q.not("archivado_en", "is", null) : q.is("archivado_en", null);
      return (conLlegada ? f.order("llegada_en").order("item_id") : f.order("item_id")).range(d, h) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>;
    });
  const crudas = await leer(true)
    .catch(() => leer(false))
    .catch(() => {
      faltaMigracion = true;
      return [] as Record<string, unknown>[];
    });
  return { filas: crudas.map((r) => aFila(r, "devolucion")), faltaMigracion };
}

const diaPanama = (ms: number) => diaEnPanama(ms);

/** Los días que muestra Envíos Delivery: los `dias` hasta hoy (en Panamá) y los dos siguientes, para lo programado. */
export function rangoDespacho(dias: number, ahora = Date.now()): { desde: string; hasta: string; hoy: string } {
  return { desde: diaPanama(ahora - (dias - 1) * 86_400_000), hasta: diaPanama(ahora + 2 * 86_400_000), hoy: diaPanama(ahora) };
}
