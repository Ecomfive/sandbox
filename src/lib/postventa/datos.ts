import { diaEnPanama } from "@/lib/dia-panama";
// Gestión de tienda › Cambios y reembolsos (migración 0972): lo que lee el tablero de `mon_postventa`, la misma tabla que llenaba Monday y que leen la
// ficha del pedido, Pedidos y Logística. Los abiertos se muestran todos; los realizados, los de los últimos días (o todos, si se pide).

import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { soloSusTiendas } from "@/lib/despacho/datos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { ESTADOS, etiquetaDe, grupoDe, GRUPO_REALIZADOS, NOTIFICAR, TIPOS } from "./reglas";
import { etapaDeFila, tipoDeSolicitud, type Deduccion, type Etapa, type TipoSolicitud } from "./flujo";

export interface FilaCaso {
  itemId: string;
  origen: "monday" | "sistema";
  editadoEn: string | null;
  nombre: string;
  tienda: string | null;
  numero: string | null;
  ordenId: string | null;
  /** El tipo principal (el que da color a la etiqueta) y todos. */
  tipo: string | null;
  tipos: string[];
  responsableId: string | null;
  responsable: string | null;
  /** Quién causó la solicitud (migración 0365): «Cliente» o «Tienda». */
  causa: string | null;
  /** Si ya se subió el comprobante del pago para el cliente (migración 0365). */
  comprobante: boolean;
  estado: string | null;
  grupo: string;
  fecha: string | null;
  seguimiento: string | null;
  valorEnvio: number | null;
  reembolso: number | null;
  adjuntos: number;
  notificar: string | null;
  fechaNotificacion: string | null;
  creado: string | null;
  retirar: string | null;
  enviar: string | null;
  motivo: string | null;
  costoEnvio: string | null;
  observacion: string | null;
  despachoItemId: string | null;
  /** Si está en el tablero de Monday (migración 1013). null si no se sabe (falta la migración). */
  enMonday: boolean | null;
  /** Por qué no ha salido a Monday o no se actualizó allá. */
  mondayError: string | null;
  /** Flujo nuevo (28 dic 2026, migración 1249): la solicitud (4 tipos), su estado (7) y la plantilla. */
  solicitudTipo: TipoSolicitud | null;
  etapa: Etapa;
  codigo: string | null;
  productosTotal: number | null;
  penalizacion: number | null;
  penalizacionMotivo: string | null;
  deducciones: Deduccion[];
  totalSolicitud: number | null;
  pagoForma: "transferencia" | "saldo" | null;
  saldoPedido: string | null;
  saldoMonto: number | null;
  pruebas: number;
  seRetira: boolean | null;
  envioPor: "delivery" | "servientrega" | null;
  infoPedida: string | null;
  reembolsoPagado: number | null;
  reembolsoCuenta: string | null;
  reembolsoFecha: string | null;
  reembolsoReferencia: string | null;
  entregado: boolean;
  lineas: { producto: string; cantidad: number; precio: number | null }[];
  enviarLineas: { producto: string; cantidad: number; precio: number | null }[];
}

export interface Persona {
  id: string;
  nombre: string;
}

const COLUMNAS =
  "item_id, origen, editado_en, nombre, tienda_texto, numero_pedido, orden_id, tipos, responsable_id, responsable_texto, estado, grupo, fecha, seguimiento, valor_envio, reembolso, adjuntos, notificar, fecha_notificacion, creado_monday, retirar, enviar, motivo, costo_envio, observacion, despacho_item_id";
/** Las de la migración 0365 (Responsable = Cliente o Tienda, y el comprobante): sin ella, el tablero se lee sin estas. */
const COLUMNAS_0365 = `${COLUMNAS}, causa, comprobante`;
/** Y las de la 1013 (en Monday). */
const COLUMNAS_1013 = `${COLUMNAS_0365}, monday_id, monday_error`;
/** Y las de la 1249 (plantilla única y los 7 estados). */
const COLUMNAS_1249 = `${COLUMNAS_1013}, etapa, codigo, productos_total, penal_monto, penal_motivo, deducciones, total_solicitud, pago_forma, saldo_pedido, saldo_monto, pruebas, se_retira, envio_por, info_pedida, reembolso_pagado, reembolso_cuenta, reembolso_fecha, reembolso_referencia, entregado_en, lineas, enviar_lineas`;
const lineasDe = (v: unknown) =>
  (Array.isArray(v) ? v : []).map((x) => ({ producto: String((x as { producto?: unknown }).producto ?? ""), cantidad: Number((x as { cantidad?: unknown }).cantidad) || 0, precio: num((x as { precio?: unknown }).precio) }));

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
/** El orden en que se elige el tipo principal: «Reembolso y retiro» se pinta como Reembolso. */
const ORDEN = ["reembolso", "cambio", "complemento", "faltante", "garantia", "envio", "retiro"];

export function aFilaCaso(r: Record<string, unknown>, personas: Map<string, string>): FilaCaso {
  const tipos = Array.isArray(r.tipos) ? (r.tipos as string[]) : [];
  const principal = ORDEN.find((t) => tipos.includes(t)) ?? null;
  const responsableId = (r.responsable_id as string | null) ?? null;
  return {
    itemId: String(r.item_id),
    origen: r.origen === "sistema" ? "sistema" : "monday",
    editadoEn: (r.editado_en as string | null) ?? null,
    nombre: String(r.nombre ?? ""),
    tienda: (r.tienda_texto as string | null)?.replace(/\s+O$/, "") ?? null,
    numero: (r.numero_pedido as string | null) ?? null,
    ordenId: (r.orden_id as string | null) ?? null,
    tipo: principal ? (TIPOS.find((t) => t.clave === principal)?.nombre ?? null) : null,
    tipos,
    responsableId,
    responsable: (responsableId ? personas.get(responsableId) : null) ?? (r.responsable_texto as string | null) ?? null,
    causa: (r.causa as string | null) ?? null,
    comprobante: !!r.comprobante,
    estado: etiquetaDe(ESTADOS, r.estado as string | null),
    grupo: grupoDe(r.grupo as string | null),
    fecha: (r.fecha as string | null) ?? null,
    seguimiento: (r.seguimiento as string | null) ?? null,
    valorEnvio: num(r.valor_envio),
    reembolso: num(r.reembolso),
    adjuntos: Array.isArray(r.adjuntos) ? r.adjuntos.length : 0,
    notificar: etiquetaDe(NOTIFICAR, r.notificar as string | null),
    fechaNotificacion: (r.fecha_notificacion as string | null) ?? null,
    creado: (r.creado_monday as string | null) ?? null,
    retirar: (r.retirar as string | null) ?? null,
    enviar: (r.enviar as string | null) ?? null,
    motivo: (r.motivo as string | null) ?? null,
    costoEnvio: (r.costo_envio as string | null) ?? null,
    observacion: (r.observacion as string | null) ?? null,
    despachoItemId: (r.despacho_item_id as string | null) ?? null,
    enMonday: /^[0-9]+$/.test(String(r.item_id)) || r.monday_id ? true : r.monday_id === null ? false : null,
    mondayError: (r.monday_error as string | null) ?? null,
    solicitudTipo: tipoDeSolicitud(tipos),
    etapa: etapaDeFila(r.etapa, r.estado as string | null),
    codigo: (r.codigo as string | null) ?? null,
    productosTotal: num(r.productos_total),
    penalizacion: num(r.penal_monto),
    penalizacionMotivo: (r.penal_motivo as string | null) ?? null,
    deducciones: (Array.isArray(r.deducciones) ? r.deducciones : []).map((x) => ({ monto: Number((x as Deduccion).monto) || 0, motivo: String((x as Deduccion).motivo ?? "") })),
    totalSolicitud: num(r.total_solicitud),
    pagoForma: r.pago_forma === "saldo" || r.pago_forma === "transferencia" ? r.pago_forma : null,
    saldoPedido: (r.saldo_pedido as string | null) ?? null,
    saldoMonto: num(r.saldo_monto),
    pruebas: Array.isArray(r.pruebas) ? r.pruebas.length : 0,
    seRetira: typeof r.se_retira === "boolean" ? r.se_retira : null,
    envioPor: r.envio_por === "delivery" || r.envio_por === "servientrega" ? r.envio_por : null,
    infoPedida: (r.info_pedida as string | null) ?? null,
    reembolsoPagado: num(r.reembolso_pagado),
    reembolsoCuenta: (r.reembolso_cuenta as string | null) ?? null,
    reembolsoFecha: (r.reembolso_fecha as string | null) ?? null,
    reembolsoReferencia: (r.reembolso_referencia as string | null) ?? null,
    entregado: !!r.entregado_en,
    lineas: lineasDe(r.lineas),
    enviarLineas: lineasDe(r.enviar_lineas),
  };
}

/** Las personas activas del sistema (para la columna Responsable). */
export async function cargarPersonas(supabase: SupabaseClient): Promise<Persona[]> {
  const { data } = await supabase.from("perfiles").select("id, nombre, email").eq("activo", true).order("nombre");
  return (data ?? []).map((p) => ({ id: p.id as string, nombre: (p.nombre as string | null) ?? String(p.email).split("@")[0] }));
}

/**
 * Las solicitudes del tablero: las abiertas (Asuntos de Finanzas y Cambios/Retiros/…) todas, y las realizadas de los últimos `diasRealizados` días
 * (todas si es null). Con `archivados`, solo las archivadas. `faltaMigracion` si falta la 0972.
 */
export async function cargarCasos(
  supabase: SupabaseClient,
  opciones: { diasRealizados: number | null; archivados?: boolean },
): Promise<{ filas: FilaCaso[]; personas: Persona[]; faltaMigracion: boolean; falta0365: boolean }> {
  let faltaMigracion = false;
  let falta0365 = false;
  const personas = await cargarPersonas(supabase);
  const mapa = new Map(personas.map((p) => [p.id, p.nombre]));
  const desde = opciones.diasRealizados === null ? null : new Date(Date.now() - opciones.diasRealizados * 86_400_000).toISOString();
  // Con tiendas limitadas (17 nov 2026), solo las solicitudes de sus tiendas.
  const permitidas = await cargarTiendasPermitidas();
  const leer = (columnas: string) =>
    traerTodasLasFilas<Record<string, unknown>>((d, h) => {
      const q = soloSusTiendas(supabase.from("mon_postventa").select(columnas as "*"), permitidas);
      if (opciones.archivados) return q.not("archivado_en", "is", null).order("item_id").range(d, h);
      const base = q.is("archivado_en", null);
      // Los realizados de hace poco: por cuándo se abrieron o cuándo se cambiaron por última vez.
      return (desde ? base.or(`grupo.is.null,grupo.neq.${GRUPO_REALIZADOS},creado_monday.gte.${desde},actualizado_monday.gte.${desde}`) : base).order("item_id").range(d, h);
    });
  const crudas = await leer(COLUMNAS_1249)
    .catch(() => leer(COLUMNAS_1013))
    .catch(() => leer(COLUMNAS_0365))
    .catch(() => {
      falta0365 = true;
      return leer(COLUMNAS);
    })
    .catch(() => {
      faltaMigracion = true;
      return [] as Record<string, unknown>[];
    });
  const filas = crudas.map((r) => aFilaCaso(r, mapa)).sort((a, b) => (b.creado ?? "").localeCompare(a.creado ?? ""));
  return { filas, personas, faltaMigracion, falta0365 };
}

/** Hoy en Panamá, AAAA-MM-DD. */
export const hoyPanama = (ahora = Date.now()) => diaEnPanama(ahora);
