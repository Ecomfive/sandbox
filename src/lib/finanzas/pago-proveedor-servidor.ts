// Financiamientos › pago al proveedor (migración 1064): leer, registrar y quitar el pago que el financista le hizo al proveedor
// (su comprobante y las órdenes que cubrió). No toca `fin_grupo_movimientos`: el estado del financiamiento no cambia. Escribe con
// el cliente de servicio; los permisos los revisa quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { codigoPagoProveedor, revisarLineasProveedor } from "./pago-proveedor";

export const SIN_MIGRACION_1064 = "Falta correr la migración 1064 (comprobante del pago al proveedor) en Supabase.";
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export interface PagoProveedor {
  id: string;
  codigo: string;
  fecha: string;
  monto: number;
  nota: string | null;
  comprobanteRuta: string | null;
  comprobanteNombre: string | null;
  lineas: { clave: string; monto: number }[];
}

/** Todos los pagos al proveedor con sus órdenes. `sinMigracion` si falta la 1064 (la página sigue igual, sin ellos). */
export async function pagosProveedor(supabase: SupabaseClient): Promise<{ pagos: PagoProveedor[]; sinMigracion: boolean }> {
  const [p, l] = await Promise.all([
    supabase.from("fin_financiamiento_desembolsos").select("id, numero, fecha, monto, nota, comprobante_ruta, comprobante_nombre").order("numero").limit(5000),
    supabase.from("fin_financiamiento_desembolso_ordenes").select("desembolso_id, financiamiento, monto").order("creado_en").limit(20000),
  ]);
  if (p.error || l.error) return { pagos: [], sinMigracion: true };
  const lineas = new Map<string, { clave: string; monto: number }[]>();
  for (const x of l.data ?? []) {
    const k = String(x.desembolso_id);
    lineas.set(k, [...(lineas.get(k) ?? []), { clave: String(x.financiamiento), monto: Number(x.monto) }]);
  }
  return {
    sinMigracion: false,
    pagos: (p.data ?? []).map((x) => ({
      id: String(x.id),
      codigo: codigoPagoProveedor(Number(x.numero)),
      fecha: String(x.fecha).slice(0, 10),
      monto: Number(x.monto),
      nota: (x.nota as string | null) ?? null,
      comprobanteRuta: (x.comprobante_ruta as string | null) ?? null,
      comprobanteNombre: (x.comprobante_nombre as string | null) ?? null,
      lineas: lineas.get(String(x.id)) ?? [],
    })),
  };
}

/**
 * Registra un pago al proveedor nuevo (con su comprobante) o suma órdenes a uno que ya existe (`pagoId`). El monto del pago es la
 * suma de sus órdenes. Si algo falla a medias, se deshace lo de esta llamada.
 */
export async function registrarPagoProveedor(
  supabase: SupabaseClient,
  p: {
    pagoId: string | null;
    fecha: string | null;
    nota: string | null;
    comprobante: { ruta: string; nombre: string; tipo: string } | null;
    lineas: { clave: unknown; monto: unknown }[];
    usuarioId: string | null;
  },
): Promise<{ id: string; codigo: string; total: number; claves: string[] } | { error: string }> {
  const claves = p.lineas.map((l) => String(l?.clave ?? "")).filter(Boolean);
  const [{ data: movs, error: e1 }, { data: enOtro, error: e2 }] = await Promise.all([
    supabase.from("fin_grupo_movimientos").select("financiamiento, ordenes").in("financiamiento", claves.slice(0, 300)),
    supabase.from("fin_financiamiento_desembolso_ordenes").select("financiamiento, desembolso_id, fin_financiamiento_desembolsos(numero)").in("financiamiento", claves.slice(0, 300)),
  ]);
  if (e2) return { error: SIN_MIGRACION_1064 };
  if (e1) return { error: e1.message };
  const nombres = new Map((movs ?? []).map((m) => [String(m.financiamiento), ((m.ordenes as string[] | null) ?? []).join(", ") || String(m.financiamiento)]));
  const uno = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { numero?: number } | null;
  const yaEnOtro = new Map((enOtro ?? []).map((x) => [String(x.financiamiento), codigoPagoProveedor(uno(x.fin_financiamiento_desembolsos)?.numero ?? null)]));
  const rev = revisarLineasProveedor(p.lineas, new Set(nombres.keys()), yaEnOtro, (c) => nombres.get(c) ?? c);
  if ("error" in rev) return rev;

  let id = p.pagoId;
  let codigo: string;
  let creado = false;
  if (id) {
    const { data, error } = await supabase.from("fin_financiamiento_desembolsos").select("numero").eq("id", id).maybeSingle();
    if (error) return { error: SIN_MIGRACION_1064 };
    if (!data) return { error: "Ese pago al proveedor ya no existe." };
    codigo = codigoPagoProveedor(Number(data.numero));
  } else {
    if (!p.fecha) return { error: "Elige la fecha del pago al proveedor." };
    const { data, error } = await supabase
      .from("fin_financiamiento_desembolsos")
      .insert({
        fecha: p.fecha,
        monto: rev.total,
        nota: p.nota,
        comprobante_ruta: p.comprobante?.ruta ?? null,
        comprobante_nombre: p.comprobante?.nombre ?? null,
        comprobante_tipo: p.comprobante?.tipo ?? null,
        ...(p.usuarioId ? { creado_por: p.usuarioId } : {}),
      })
      .select("id, numero")
      .single();
    if (error || !data) return { error: error?.code === "42P01" || /desembolso/.test(error?.message ?? "") ? SIN_MIGRACION_1064 : (error?.message ?? "No se pudo guardar el pago al proveedor.") };
    id = String(data.id);
    codigo = codigoPagoProveedor(Number(data.numero));
    creado = true;
  }
  const { error: eL } = await supabase.from("fin_financiamiento_desembolso_ordenes").insert(rev.lineas.map((l) => ({ desembolso_id: id, financiamiento: l.clave, monto: l.monto })));
  if (eL) {
    if (creado) await supabase.from("fin_financiamiento_desembolsos").delete().eq("id", id);
    return { error: /unique|duplicate/i.test(eL.message) ? "Una de las órdenes ya está en otro pago al proveedor." : eL.message };
  }
  const total = await recalcularMonto(supabase, id!);
  return { id: id!, codigo, total: total ?? rev.total, claves: rev.lineas.map((l) => l.clave) };
}

/** El monto del pago al proveedor es la suma de sus órdenes. */
async function recalcularMonto(supabase: SupabaseClient, id: string): Promise<number | null> {
  const { data } = await supabase.from("fin_financiamiento_desembolso_ordenes").select("monto").eq("desembolso_id", id);
  const total = r2((data ?? []).reduce((a, x) => a + Number(x.monto), 0));
  if (total > 0) await supabase.from("fin_financiamiento_desembolsos").update({ monto: total }).eq("id", id);
  return total > 0 ? total : null;
}

/**
 * Quita un financiamiento de su pago al proveedor. Si era la única orden, el pago entero se borra y se devuelve la ruta del
 * comprobante para borrarlo del almacén.
 */
export async function quitarDePagoProveedor(supabase: SupabaseClient, clave: string): Promise<{ codigo: string; borrado: boolean; ruta: string | null } | { error: string }> {
  const { data: l, error } = await supabase.from("fin_financiamiento_desembolso_ordenes").select("desembolso_id").eq("financiamiento", clave).maybeSingle();
  if (error) return { error: SIN_MIGRACION_1064 };
  if (!l) return { error: "Este financiamiento no tiene pago al proveedor." };
  const id = String(l.desembolso_id);
  const { data: pago } = await supabase.from("fin_financiamiento_desembolsos").select("numero, comprobante_ruta").eq("id", id).maybeSingle();
  const codigo = codigoPagoProveedor(Number(pago?.numero ?? 0));
  const { error: e2 } = await supabase.from("fin_financiamiento_desembolso_ordenes").delete().eq("financiamiento", clave);
  if (e2) return { error: e2.message };
  const total = await recalcularMonto(supabase, id);
  if (total !== null) return { codigo, borrado: false, ruta: null };
  await supabase.from("fin_financiamiento_desembolsos").delete().eq("id", id);
  return { codigo, borrado: true, ruta: (pago?.comprobante_ruta as string | null) ?? null };
}

/**
 * Edita un pago al proveedor: fecha, comentario, comprobante (si llega uno nuevo) y la lista entera de órdenes con sus montos. Las
 * órdenes que se quitan quedan sin pago al proveedor. Si las órdenes no se pueden guardar, se vuelven a poner las de antes.
 * Devuelve la ruta del comprobante anterior cuando se cambió, para borrarlo del almacén.
 */
export async function editarPagoProveedor(
  supabase: SupabaseClient,
  p: { pagoId: string; fecha: string; nota: string | null; comprobante: { ruta: string; nombre: string; tipo: string } | null; lineas: { clave: unknown; monto: unknown }[] },
): Promise<{ codigo: string; total: number; claves: string[]; rutaVieja: string | null } | { error: string }> {
  const { data: pago, error } = await supabase.from("fin_financiamiento_desembolsos").select("numero, comprobante_ruta").eq("id", p.pagoId).maybeSingle();
  if (error) return { error: SIN_MIGRACION_1064 };
  if (!pago) return { error: "Ese pago al proveedor ya no existe." };
  const codigo = codigoPagoProveedor(Number(pago.numero));
  const { data: antes, error: eA } = await supabase.from("fin_financiamiento_desembolso_ordenes").select("financiamiento, monto").eq("desembolso_id", p.pagoId);
  if (eA) return { error: eA.message };
  const claves = p.lineas.map((l) => String(l?.clave ?? "")).filter(Boolean);
  const [{ data: movs, error: e1 }, { data: enOtro, error: e2 }] = await Promise.all([
    supabase.from("fin_grupo_movimientos").select("financiamiento, ordenes").in("financiamiento", claves.slice(0, 300)),
    supabase.from("fin_financiamiento_desembolso_ordenes").select("financiamiento, desembolso_id, fin_financiamiento_desembolsos(numero)").in("financiamiento", claves.slice(0, 300)).neq("desembolso_id", p.pagoId),
  ]);
  if (e1 || e2) return { error: (e1 ?? e2)!.message };
  const nombres = new Map((movs ?? []).map((m) => [String(m.financiamiento), ((m.ordenes as string[] | null) ?? []).join(", ") || String(m.financiamiento)]));
  const uno = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { numero?: number } | null;
  const yaEnOtro = new Map((enOtro ?? []).map((x) => [String(x.financiamiento), codigoPagoProveedor(uno(x.fin_financiamiento_desembolsos)?.numero ?? null)]));
  const rev = revisarLineasProveedor(p.lineas, new Set(nombres.keys()), yaEnOtro, (c) => nombres.get(c) ?? c);
  if ("error" in rev) return rev;

  const { error: eD } = await supabase.from("fin_financiamiento_desembolso_ordenes").delete().eq("desembolso_id", p.pagoId);
  if (eD) return { error: eD.message };
  const { error: eI } = await supabase.from("fin_financiamiento_desembolso_ordenes").insert(rev.lineas.map((l) => ({ desembolso_id: p.pagoId, financiamiento: l.clave, monto: l.monto })));
  if (eI) {
    if (antes?.length) await supabase.from("fin_financiamiento_desembolso_ordenes").insert(antes.map((x) => ({ desembolso_id: p.pagoId, financiamiento: x.financiamiento, monto: x.monto })));
    return { error: /unique|duplicate/i.test(eI.message) ? "Una de las órdenes ya está en otro pago al proveedor." : eI.message };
  }
  const cambios: Record<string, unknown> = { fecha: p.fecha, nota: p.nota, monto: rev.total };
  if (p.comprobante) Object.assign(cambios, { comprobante_ruta: p.comprobante.ruta, comprobante_nombre: p.comprobante.nombre, comprobante_tipo: p.comprobante.tipo });
  const { error: eU } = await supabase.from("fin_financiamiento_desembolsos").update(cambios).eq("id", p.pagoId);
  if (eU) return { error: eU.message };
  const vieja = (pago.comprobante_ruta as string | null) ?? null;
  return { codigo, total: rev.total, claves: rev.lineas.map((l) => l.clave), rutaVieja: p.comprobante && vieja !== p.comprobante.ruta ? vieja : null };
}
