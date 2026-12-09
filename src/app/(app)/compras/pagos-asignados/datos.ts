// Compras › Pagos asignados: lo que toca la base (5 dic 2026, pedido de Hernán). Solo servidor. La lógica (montos, qué falta pagar) está en `src/lib/compras/pagos-finanzas.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import type { UsuarioActual } from "@/lib/auth";
import { EVENTO_DE_TIPO } from "@/lib/compras/llegadas-avisos";
import { destinatariosDe } from "@/lib/compras/llegadas-servidor";
import { pendientesDeFinanzas, QUIEN_PAGA, type CompraParaPago, type NumeroPago } from "@/lib/compras/pagos-finanzas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { sinAccesoACompras } from "../acceso-compras";
import { etiquetaEtapa, numeroOC } from "../def-compras";
import { restriccionesDe, vePagosProveedor } from "../permisos-compras";

/** Los valores de «Quién paga» que son de Finanzas, para la consulta. */
const FINANZAS = QUIEN_PAGA.map((q) => q.valor).join(",");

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
  /** El día de referencia: el del primer pago al proveedor, o el de llegada de la mercancía. */
  fecha: string | null;
  monto: number | null;
}

export interface FilaPagado extends FilaPago {
  id: string;
  dia: string;
  pagadoPor: string | null;
  puedeDeshacer: boolean;
}

export interface PanelPagos {
  primeros: FilaPago[];
  recibida: FilaPago[];
  pagados: FilaPagado[];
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
  const vacio: PanelPagos = { primeros: [], recibida: [], pagados: [], verMontos: permisos.verMontos, puedeMarcar: permisos.puedeMarcar, hoy, sinMigracion: false };

  const { data, error } = await supabase
    .from("wms_compras")
    .select(COLUMNAS)
    .or(`pago1_quien.in.(${FINANZAS}),pago2_quien.in.(${FINANZAS})`)
    .is("anulada_en", null)
    .order("numero", { ascending: true })
    .limit(2000);
  if (error) return { ...vacio, sinMigracion: /pago1_quien|pago2_quien|column/i.test(error.message) };
  const compras = await visibles(((data ?? []) as Leida[]).map(aCompra), usuario, permisos.todas);

  const desdePagados = new Date(Date.now() - DIAS_PAGADOS * 86_400_000).toISOString();
  const { data: marcas, error: errMarcas } = await supabase
    .from("compras_pagos_finanzas")
    .select("id, compra_id, pago, monto, dia, pagado_por, pagado_por_nombre, creado_en")
    .order("creado_en", { ascending: false })
    .limit(5000);
  if (errMarcas) return { ...vacio, sinMigracion: true };
  const filasMarcas = (marcas ?? []) as { id: string; compra_id: string; pago: number; monto: number | string; dia: string; pagado_por: string | null; pagado_por_nombre: string | null; creado_en: string }[];
  const pagadas = new Set(filasMarcas.map((m) => `${m.compra_id}:${m.pago}`));

  const p = pendientesDeFinanzas(compras, pagadas);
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
    }));

  return {
    ...vacio,
    primeros: p.primeros.map((x) => aFila(x.compra, 1, x.monto, permisos.verMontos)),
    recibida: p.recibida.map((x) => aFila(x.compra, 2, x.monto, permisos.verMontos)),
    pagados,
  };
}
