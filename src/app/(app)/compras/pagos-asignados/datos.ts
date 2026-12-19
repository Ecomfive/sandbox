// Compras › Pagos asignados: lo que toca la base (5 dic 2026, pedido de Hernán). Solo servidor. La lógica (montos, qué falta pagar) está en `src/lib/compras/pagos-finanzas.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import type { UsuarioActual } from "@/lib/auth";
import { EVENTO_DE_TIPO } from "@/lib/compras/llegadas-avisos";
import { destinatariosDe } from "@/lib/compras/llegadas-servidor";
import { esPagoFinanzas, esQuienPaga, pendientesDePagos, type CompraParaPago, type NumeroPago } from "@/lib/compras/pagos-finanzas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { sinAccesoACompras } from "../acceso-compras";
import { etiquetaEtapa, numeroOC } from "../def-compras";
import { restriccionesDe, vePagosProveedor } from "../permisos-compras";

/** Cuántos días de lo ya pagado se muestran en «Pagados». */
export const DIAS_PAGADOS = 60;

export interface CompraPago extends CompraParaPago {
  orden: string;
  codigo: string | null;
  pais: string | null;
  productos: string[];
  foto: string | null;
  unidades: number | null;
  fechaPago1: string | null;
  fechaLlegada: string | null;
}

export interface FilaPago {
  compraId: string;
  pago: NumeroPago;
  orden: string;
  codigo: string | null;
  pais: string | null;
  productos: string[];
  foto: string | null;
  unidades: number | null;
  etapa: string;
  /** A quién de Finanzas le toca: «finanzas_pa», «finanzas_mx» o «finanzas_cr» (9 dic 2026). */
  quien: string | null;
  /** No lo paga Finanzas (financiamiento, préstamo, tarjeta…): se ve y se filtra, pero no se marca pagado aquí (19 dic 2026). */
  soloVer: boolean;
  /** El día de referencia: el del primer pago al proveedor, o el de llegada de la mercancía. */
  fecha: string | null;
  monto: number | null;
}

export interface FilaPagado extends FilaPago {
  id: string;
  dia: string;
  pagadoPor: string | null;
  puedeDeshacer: boolean;
  /** El pago (la transferencia) en que se pagó, con las demás órdenes de ese mismo comprobante (9 dic 2026). null = marcado antes de la migración 1009. */
  comprobanteId: string | null;
  /** La factura de la compra (migración 1016): su nombre y un enlace firmado de una hora, solo para quien ve los montos. */
  facturaNombre: string | null;
  facturaUrl: string | null;
}

/** Un pago de Finanzas: el día, la referencia y el comprobante con que se pagaron varias órdenes juntas. */
export interface PagoComprobante {
  id: string;
  dia: string;
  referencia: string | null;
  nombreArchivo: string | null;
  /** Enlace firmado (una hora) para ver el comprobante; solo para quien ve los montos. */
  url: string | null;
  creadoPor: string | null;
}

export interface PanelPagos {
  primeros: FilaPago[];
  recibida: FilaPago[];
  pagados: FilaPagado[];
  /** Los pagos (con su comprobante) de lo que está en «Pagados», por id. */
  comprobantes: Record<string, PagoComprobante>;
  /** Falta correr la migración 1009 (comprobantes): se puede marcar pagado, pero sin comprobante. */
  sinComprobantes: boolean;
  /** Falta correr la migración 1016: no se pueden subir facturas. */
  sinFacturas: boolean;
  verMontos: boolean;
  puedeMarcar: boolean;
  hoy: string;
  /** Falta correr la migración 1005. */
  sinMigracion: boolean;
}

/** Quién ve los montos y quién marca pagado: un administrador, quien recibe el aviso de En Bodega (María José) o quien modifica Compras y ve los pagos al proveedor. */
export async function permisosDePagos(supabase: SupabaseClient, usuario: UsuarioActual): Promise<{ todas: boolean; verMontos: boolean; puedeMarcar: boolean }> {
  const admin = esAdministrador(usuario);
  const finanzas = (await destinatariosDe(supabase, EVENTO_DE_TIPO.bodega)).includes(usuario.id);
  const conCompras = usuario.modulos.includes("compras");
  const vePagos = conCompras && vePagosProveedor(restriccionesDe(usuario.afinado.compras));
  const verMontos = admin || finanzas || vePagos;
  return { todas: admin || finanzas, verMontos, puedeMarcar: verMontos && (admin || finanzas || !usuario.modulosSoloLectura.includes("compras")) };
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const uno = <T,>(r: unknown): T | null => (Array.isArray(r) ? ((r[0] as T) ?? null) : ((r as T) ?? null));

const COLUMNAS =
  "id, numero, codigo, nombre, foto_url, etapa, tipo, anulada_en, monto_total, primer_pago, segundo_pago, pagado_a_proveedor, fecha_pago_1, fecha_llegada, qty_total, pago1_quien, pago2_quien, paises(codigo), wms_compra_items(creado_en, skus_maestros(nombre, foto_url))";

type Leida = Record<string, unknown>;

function aCompra(c: Leida): CompraPago {
  const lineas = [...((c.wms_compra_items as { creado_en: string; skus_maestros: unknown }[] | null) ?? [])].sort((a, b) => a.creado_en.localeCompare(b.creado_en));
  const skus = lineas.map((l) => uno<{ nombre: string; foto_url: string | null }>(l.skus_maestros)).filter((s): s is { nombre: string; foto_url: string | null } => !!s);
  return {
    id: String(c.id),
    etapa: String(c.etapa),
    anulada: !!c.anulada_en,
    montoTotal: num(c.monto_total),
    primerPago: num(c.primer_pago),
    segundoPago: num(c.segundo_pago),
    pagadoAProveedor: num(c.pagado_a_proveedor),
    pago1Quien: (c.pago1_quien as string | null) ?? null,
    pago2Quien: (c.pago2_quien as string | null) ?? null,
    orden: num(c.numero) == null ? "OC" : numeroOC(num(c.numero)!),
    codigo: (c.codigo as string | null) ?? null,
    pais: c.tipo === "importacion" ? "Importadora" : (uno<{ codigo: string }>(c.paises)?.codigo ?? null),
    productos: skus.length ? skus.map((s) => s.nombre) : c.nombre ? [String(c.nombre)] : [],
    foto: skus.find((s) => s.foto_url)?.foto_url ?? ((c.foto_url as string | null) ?? null),
    unidades: num(c.qty_total),
    fechaPago1: (c.fecha_pago_1 as string | null) ?? null,
    fechaLlegada: (c.fecha_llegada as string | null) ?? null,
  };
}

function aFila(c: CompraPago, pago: NumeroPago, monto: number | null, verMontos: boolean): FilaPago {
  return {
    compraId: c.id,
    pago,
    orden: c.orden,
    codigo: c.codigo,
    pais: c.pais,
    productos: c.productos,
    foto: c.foto,
    unidades: c.unidades,
    etapa: etiquetaEtapa(c.etapa),
    quien: pago === 1 ? c.pago1Quien : c.pago2Quien,
    soloVer: !esPagoFinanzas(pago === 1 ? c.pago1Quien : c.pago2Quien),
    fecha: pago === 1 ? c.fechaPago1 : c.fechaLlegada,
    // Sin ver los pagos al proveedor, el dinero no se manda a la pantalla.
    monto: verMontos ? monto : null,
  };
}

/** De esas compras, las que la persona puede ver (país y alcance de Compras). */
async function visibles<T extends { id: string }>(compras: T[], usuario: UsuarioActual, todas: boolean): Promise<T[]> {
  if (todas || compras.length === 0) return compras;
  const ok = await Promise.all(compras.map(async (c) => (await sinAccesoACompras([c.id], usuario)) === null));
  return compras.filter((_, i) => ok[i]);
}

export async function cargarPanelPagos(supabase: SupabaseClient, usuario: UsuarioActual): Promise<PanelPagos> {
  const hoy = hoyPanama();
  const permisos = await permisosDePagos(supabase, usuario);
  const vacio: PanelPagos = { primeros: [], recibida: [], pagados: [], comprobantes: {}, sinComprobantes: false, sinFacturas: false, verMontos: permisos.verMontos, puedeMarcar: permisos.puedeMarcar, hoy, sinMigracion: false };

  const { data, error } = await supabase
    .from("wms_compras")
    .select(COLUMNAS)
    // Todas las opciones de «Quién paga» (19 dic 2026, pedido de Hernán), no solo Finanzas.
    .or("pago1_quien.not.is.null,pago2_quien.not.is.null")
    .is("anulada_en", null)
    .order("numero", { ascending: true })
    .limit(2000);
  if (error) return { ...vacio, sinMigracion: /pago1_quien|pago2_quien|column/i.test(error.message) };
  const compras = await visibles(((data ?? []) as Leida[]).map(aCompra), usuario, permisos.todas);

  const desdePagados = new Date(Date.now() - DIAS_PAGADOS * 86_400_000).toISOString();
  const leerMarcas = (columnas: string) => supabase.from("compras_pagos_finanzas").select(columnas).order("creado_en", { ascending: false }).limit(5000);
  const BASE = "id, compra_id, pago, monto, dia, pagado_por, pagado_por_nombre, creado_en";
  let marcas = await leerMarcas(`${BASE}, comprobante_id`);
  // Sin la migración 1009 la página sigue funcionando, sin comprobantes.
  const sinComprobantes = !!marcas.error;
  if (marcas.error) marcas = await leerMarcas(BASE);
  if (marcas.error) return { ...vacio, sinMigracion: true };
  const filasMarcas = (marcas.data ?? []) as unknown as { id: string; compra_id: string; pago: number; monto: number | string; dia: string; pagado_por: string | null; pagado_por_nombre: string | null; creado_en: string; comprobante_id?: string | null }[];
  const pagadas = new Set(filasMarcas.map((m) => `${m.compra_id}:${m.pago}`));

  const p = pendientesDePagos(compras, pagadas, esQuienPaga);
  const porId = new Map(compras.map((c) => [c.id, c]));
  const admin = esAdministrador(usuario);
  const pagados: FilaPagado[] = filasMarcas
    .filter((m) => m.creado_en >= desdePagados && porId.has(m.compra_id))
    .sort((a, b) => b.dia.localeCompare(a.dia) || b.creado_en.localeCompare(a.creado_en))
    .map((m) => ({
      ...aFila(porId.get(m.compra_id)!, m.pago as NumeroPago, num(m.monto), permisos.verMontos),
      id: m.id,
      dia: m.dia,
      pagadoPor: m.pagado_por_nombre,
      puedeDeshacer: permisos.puedeMarcar && (admin || m.pagado_por === usuario.id),
      comprobanteId: m.comprobante_id ?? null,
      facturaNombre: null as string | null,
      facturaUrl: null as string | null,
    }));

  // La factura de cada compra pagada (migración 1016). Sin la migración, la página sigue igual, sin facturas.
  const idsCompras = [...new Set(pagados.map((f) => f.compraId))];
  let sinFacturas = false;
  if (idsCompras.length) {
    const { data: conFactura, error: errFactura } = await supabase.from("wms_compras").select("id, factura_ruta, factura_nombre").in("id", idsCompras).not("factura_ruta", "is", null);
    sinFacturas = !!errFactura;
    const leidas = (conFactura ?? []) as { id: string; factura_ruta: string; factura_nombre: string | null }[];
    const firmadas = permisos.verMontos && leidas.length ? ((await supabase.storage.from("wms-compras").createSignedUrls(leidas.map((c) => c.factura_ruta), 3600)).data ?? []) : [];
    const urlDe = new Map(firmadas.map((f) => [f.path, f.signedUrl]));
    const deCompra = new Map(leidas.map((c) => [c.id, c]));
    for (const f of pagados) {
      const c = deCompra.get(f.compraId);
      if (!c) continue;
      f.facturaNombre = c.factura_nombre ?? "Factura";
      f.facturaUrl = urlDe.get(c.factura_ruta) ?? null;
    }
  }

  const comprobantes: Record<string, PagoComprobante> = {};
  const idsPagos = [...new Set(pagados.map((f) => f.comprobanteId).filter((x): x is string => !!x))];
  if (idsPagos.length) {
    const { data: filas } = await supabase.from("compras_pagos_comprobantes").select("id, dia, referencia, ruta, nombre_archivo, creado_por_nombre").in("id", idsPagos);
    const leidos = (filas ?? []) as { id: string; dia: string; referencia: string | null; ruta: string | null; nombre_archivo: string | null; creado_por_nombre: string | null }[];
    const rutas = permisos.verMontos ? leidos.map((c) => c.ruta).filter((r): r is string => !!r) : [];
    const firmadas = rutas.length ? ((await supabase.storage.from("wms-compras").createSignedUrls(rutas, 3600)).data ?? []) : [];
    const urlDe = new Map(firmadas.map((f) => [f.path, f.signedUrl]));
    for (const c of leidos)
      comprobantes[c.id] = { id: c.id, dia: c.dia, referencia: c.referencia, nombreArchivo: c.nombre_archivo, url: c.ruta ? (urlDe.get(c.ruta) ?? null) : null, creadoPor: c.creado_por_nombre };
  }

  return {
    ...vacio,
    primeros: p.primeros.map((x) => aFila(x.compra, 1, x.monto, permisos.verMontos)),
    recibida: p.recibida.map((x) => aFila(x.compra, 2, x.monto, permisos.verMontos)),
    pagados,
    comprobantes,
    sinComprobantes,
    sinFacturas,
  };
}
