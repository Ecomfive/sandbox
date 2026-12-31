/**
 * La propina que el cliente pagó en el banco junto con su pedido (31 dic 2026, pedido de María José): no es venta de la tienda, se le paga al repartidor en su pago
 * semanal, dentro de la tienda del pedido. Si él ya la anotó al entregar («$2 PROPINA»), Control de envíos ya la suma y aquí no se repite. Solo servidor.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { ajustesGuardados, inicioSemanaPago, propinaDeFila, type Ajuste } from "./control-envios";
import { cargarDeliverys } from "./datos-control";
import { nombreRepartidor, sumarDias } from "./panel-repartidor";

export interface PagoConPropina {
  id: string;
  ordenId: string;
  numero: string;
  /** «Oferfy». */
  tienda: string;
  propina: number;
}

const claveDe = (pagoId: string) => `cobro:${pagoId}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** La primera semana desde la que se puede pagar: la de la entrega si es la de ahora o la anterior; si no, la anterior. */
export function semanaDeLaPropina(entregado: string, hoy: string): string {
  const suya = inicioSemanaPago(entregado);
  const anterior = sumarDias(inicioSemanaPago(hoy), -7);
  return suya > anterior ? suya : anterior;
}

/** Lo que hay que sumarle al pago semanal: nada si el repartidor ya la anotó (los centavos de redondeo no cuentan). */
export function propinaPorSumar(delBanco: number, anotada: number | null): number {
  const falta = r2(delBanco - (anotada ?? 0));
  return falta < 1 && (anotada ?? 0) > 0 ? 0 : falta;
}

/** Quién entregó el pedido y la propina que anotó. */
async function entregaDe(supabase: SupabaseClient, ordenId: string): Promise<{ courier: string; dia: string; anotada: number | null } | null> {
  const { data, error } = await supabase
    .from("mon_despachos")
    .select("courier, fecha_despacho, estado, turno, comentario")
    .or(`orden_id.eq.${ordenId},otras_ordenes.cs.{${ordenId}}`)
    .eq("clase", "ciudad")
    .eq("estado", "ENTREGADO")
    .is("archivado_en", null)
    .not("courier", "is", null)
    .not("fecha_despacho", "is", null)
    .order("fecha_despacho", { ascending: false })
    .limit(5);
  if (error) throw new Error(error.message);
  if (!data?.length) return null;
  const anotadas = data.map((f) => propinaDeFila({ estado: f.estado as string, turno: f.turno as string | null, comentario: f.comentario as string | null }) ?? 0);
  return { courier: String(data[0].courier), dia: String(data[0].fecha_despacho).slice(0, 10), anotada: Math.max(...anotadas) || null };
}

/** Suma un renglón a la primera semana del delivery que todavía no se le mandó. null: las próximas ya están cerradas. */
async function anotarEnSemana(supabase: SupabaseClient, deliveryId: string, desde: string, ajuste: Ajuste): Promise<string | null> {
  for (let i = 0, jueves = desde; i < 6; i++, jueves = sumarDias(jueves, 7)) {
    // Si alguien cambió los ajustes de esa semana mientras tanto, se vuelve a leer.
    for (let intento = 0; intento < 3; intento++) {
      const { data, error } = await supabase.from("despacho_semanas").select("id, estado, ajustes, actualizado_en").eq("delivery_id", deliveryId).eq("semana", jueves).maybeSingle();
      if (error) throw new Error(error.message);
      if (data && data.estado !== "abierta") break;
      const ahora = new Date().toISOString();
      if (!data) {
        const { error: falla } = await supabase.from("despacho_semanas").insert({ delivery_id: deliveryId, semana: jueves, ajustes: [ajuste], actualizado_en: ahora });
        if (!falla) return jueves;
        continue;
      }
      const { data: quedo } = await supabase
        .from("despacho_semanas")
        .update({ ajustes: [...ajustesGuardados(data.ajustes), ajuste], actualizado_en: ahora })
        .eq("id", data.id)
        .eq("estado", "abierta")
        .eq("actualizado_en", data.actualizado_en)
        .select("id");
      if (quedo?.length) return jueves;
    }
  }
  return null;
}

/** Deja la propina en el pago semanal de quien entregó el pedido. null: todavía no se sabe quién lo entregó, o no fue un repartidor. */
export async function pagarPropina(supabase: SupabaseClient, p: PagoConPropina): Promise<{ para: string; semana: string } | null> {
  const e = await entregaDe(supabase, p.ordenId);
  if (!e) return null;
  const d = ((await cargarDeliverys(supabase)) ?? []).find((x) => x.couriers.some((c) => nombreRepartidor(c) === nombreRepartidor(e.courier)));
  if (!d) return null;
  const desde = semanaDeLaPropina(e.dia, hoyPanama());
  const monto = propinaPorSumar(p.propina, e.anotada);
  // Primero se aparta: dos cruces a la vez no la pagan dos veces.
  const { data: mia, error } = await supabase.from("cob_pedidos").update({ propina_para: d.nombre, propina_semana: monto ? desde : inicioSemanaPago(e.dia) }).eq("id", p.id).is("propina_semana", null).select("id");
  if (error) throw new Error(error.message);
  if (!mia?.length) return null;
  if (!monto) return { para: d.nombre, semana: inicioSemanaPago(e.dia) };
  const soltar = () => supabase.from("cob_pedidos").update({ propina_para: null, propina_semana: null }).eq("id", p.id);
  try {
    const semana = await anotarEnSemana(supabase, d.id, desde, { tipo: "propina", monto, motivo: `#${p.numero}, pagada con el pedido`, tienda: p.tienda.toUpperCase(), clave: claveDe(p.id) });
    if (!semana) {
      await soltar();
      return null;
    }
    if (semana !== desde) await supabase.from("cob_pedidos").update({ propina_semana: semana }).eq("id", p.id);
    return { para: d.nombre, semana };
  } catch (falla) {
    await soltar();
    throw falla;
  }
}

/** Las propinas ya separadas que esperaban saber quién entregó el pedido. */
export async function repasarPropinas(supabase: SupabaseClient, nombreDe: ReadonlyMap<string, string>): Promise<number> {
  const { data, error } = await supabase.from("cob_pedidos").select("id, orden_id, numero, unidad_id, propina").gt("propina", 0).is("propina_semana", null).order("creado_en").limit(100);
  if (error) throw new Error(error.message);
  let puestas = 0;
  for (const p of data ?? []) if (await pagarPropina(supabase, { id: p.id as string, ordenId: p.orden_id as string, numero: String(p.numero), tienda: nombreDe.get(p.unidad_id as string) ?? "", propina: Number(p.propina) })) puestas++;
  return puestas;
}

/** La quita del pago semanal. Lo que ya iba en una semana mandada se descuenta en la siguiente abierta. Repetirla no descuenta dos veces. */
export async function quitarPropina(supabase: SupabaseClient, pagoId: string): Promise<void> {
  const clave = claveDe(pagoId);
  const descuento = `${clave}:menos`;
  const leer = async (c: string) => {
    const { data, error } = await supabase.from("despacho_semanas").select("id, delivery_id, semana, estado, ajustes, actualizado_en").contains("ajustes", JSON.stringify([{ clave: c }]));
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const [conElla, conDescuento] = await Promise.all([leer(clave), leer(descuento)]);
  // Lo que ya no se puede quitar, menos lo que ya se le descontó.
  let mandado = -conDescuento.flatMap((s) => ajustesGuardados(s.ajustes)).filter((a) => a.clave === descuento).reduce((t, a) => t - a.monto, 0);
  let ultima: { deliveryId: string; semana: string; suya: Ajuste } | null = null;
  for (const s of conElla) {
    const ajustes = ajustesGuardados(s.ajustes);
    const suyas = ajustes.filter((a) => a.clave === clave);
    if (s.estado === "abierta") {
      const { data: quedo } = await supabase.from("despacho_semanas").update({ ajustes: ajustes.filter((a) => a.clave !== clave), actualizado_en: new Date().toISOString() }).eq("id", s.id).eq("estado", "abierta").eq("actualizado_en", s.actualizado_en).select("id");
      if (!quedo?.length) throw new Error("Alguien cambió el pago semanal de ese repartidor: vuelve a intentarlo.");
      continue;
    }
    mandado += suyas.reduce((t, a) => t + a.monto, 0);
    ultima = { deliveryId: s.delivery_id as string, semana: String(s.semana).slice(0, 10), suya: suyas[0] };
  }
  if (ultima && r2(mandado) > 0) {
    const { suya } = ultima;
    const semana = await anotarEnSemana(supabase, ultima.deliveryId, sumarDias(ultima.semana, 7), { tipo: "ajuste", monto: -r2(mandado), motivo: `Propina ${suya.motivo}: se desconcilió su pago`, ...(suya.tienda ? { tienda: suya.tienda } : {}), clave: descuento });
    if (!semana) throw new Error("Las próximas semanas de ese repartidor ya están cerradas: no se le pudo descontar la propina.");
  }
  await supabase.from("cob_pedidos").update({ propina_para: null, propina_semana: null }).eq("id", pagoId);
}
