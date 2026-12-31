"use server";

import { quitarAvisoPrecio } from "@/lib/despacho/aviso-precio-servidor";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, requireModuloEscritura } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { nombreRepartidor } from "@/lib/despacho/panel-repartidor";
import { leerRespuestaPrecio, porCobrarConAprobado } from "@/lib/despacho/otro-precio";
import { sincronizarCambioEnMonday } from "@/lib/monday/escribir";
import { createServiceClient } from "@/lib/supabase/server";

// «El cliente dice otro precio» (29 dic 2026, pedido de María José, Ficha A4): atención al cliente lo ve al momento en Pedidos de tienda, con el delivery
// esperando en la puerta, y decide. Lo aprueba atención al cliente, no el delivery ni Despacho. Aprobado, el «por cobrar» de la fila (y en Monday) y el cobro
// esperado del pedido quedan en el monto aprobado: el cierre del delivery y la conciliación comparan contra ese.

const BUCKET = "despacho-comprobantes";
const MODULO = "tienda-pedidos";

export interface PrecioPorAprobar {
  itemId: string;
  numero: string;
  tienda: string | null;
  delivery: string;
  original: number;
  cliente: number;
  foto: string | null;
  pedidoEn: string | null;
}

const vivo = (estado: unknown) => !estado || estado === "RECOLECTADO";

/** Los pedidos de precio que esperan respuesta, de las tiendas que se miran y que la persona puede ver. Uno sin tienda (los del usuario de prueba) lo ve quien ve todas. Sin la migración 1259, ninguno. */
export async function preciosPorAprobar(unidades: string[]): Promise<{ precios: PrecioPorAprobar[]; puedeResponder: boolean } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !usuario.modulos.includes(MODULO)) return { error: "Sin acceso." };
  const permitidas = await cargarTiendasPermitidas();
  const mias = new Set((Array.isArray(unidades) ? unidades : []).filter((u) => typeof u === "string" && /^[0-9a-f-]{36}$/i.test(u) && puedeVerUnidad(permitidas, u)));
  if (!mias.size && permitidas !== null) return { precios: [], puedeResponder: false };
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("mon_despachos")
    .select("item_id, numero_pedido, nombre, courier, tienda_texto, unidad_id, estado, precio_orden_id, precio_original, precio_cliente, precio_foto, precio_pedido_en, precio_pedido_por")
    .eq("precio_estado", "pendiente")
    .is("archivado_en", null)
    .order("precio_pedido_en", { ascending: true })
    .limit(50);
  if (error) return { precios: [], puedeResponder: false };
  const filas = ((data ?? []) as Record<string, unknown>[]).filter((f) => vivo(f.estado));
  const ordenes = [...new Set(filas.map((f) => f.precio_orden_id as string | null).filter(Boolean) as string[])];
  const { data: os } = ordenes.length ? await supabase.from("ven_ordenes").select("id, numero, unidad_id").in("id", ordenes) : { data: [] };
  const ordenDe = new Map(((os ?? []) as Record<string, unknown>[]).map((o) => [String(o.id), o]));
  const precios: PrecioPorAprobar[] = [];
  for (const f of filas) {
    const o = f.precio_orden_id ? ordenDe.get(String(f.precio_orden_id)) : undefined;
    const unidad = String(o?.unidad_id ?? f.unidad_id ?? "");
    if (unidad ? !mias.has(unidad) : permitidas !== null) continue;
    const ruta = String(f.precio_foto ?? "").replace(/^storage:/, "");
    const firmado = ruta ? await supabase.storage.from(BUCKET).createSignedUrl(ruta, 60 * 60) : null;
    precios.push({
      itemId: String(f.item_id),
      numero: String(o?.numero ?? f.numero_pedido ?? f.nombre ?? "").replace(/^#/, "") || "sin número",
      tienda: (f.tienda_texto as string | null) ?? null,
      delivery: (f.precio_pedido_por as string | null) || nombreRepartidor(f.courier as string | null) || "El delivery",
      original: Number(f.precio_original ?? 0),
      cliente: Number(f.precio_cliente ?? 0),
      foto: firmado?.data?.signedUrl ?? null,
      pedidoEn: (f.precio_pedido_en as string | null) ?? null,
    });
  }
  return { precios, puedeResponder: !usuario.modulosSoloLectura.includes(MODULO) };
}

/** Aprobar el precio del cliente, poner otro monto (con el motivo) o no aprobar. Lo que se decide le sale al delivery en su app al momento. */
export async function responderPrecio(itemId: string, decision: string, monto?: string, motivo?: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (typeof itemId !== "string" || !/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(itemId)) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: fila, error: eFila } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).maybeSingle();
  if (eFila || !fila) return { error: "Ese pedido ya no está." };
  if (!("precio_estado" in fila)) return { error: "Falta correr en Supabase la migración 1259 (otro precio)." };
  if (fila.precio_estado !== "pendiente") return { error: "Ese precio ya se respondió." };
  const ordenId = (fila.precio_orden_id as string | null) ?? (fila.orden_id as string | null) ?? null;
  const { data: orden } = ordenId ? await supabase.from("ven_ordenes").select("id, numero, unidad_id, cod_esperado").eq("id", ordenId).maybeSingle() : { data: null };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (orden?.unidad_id as string | null) ?? (fila.unidad_id as string | null) ?? null)) return { error: "Ese pedido es de una tienda que no puedes ver." };
  const quien = (usuario.nombre || usuario.email || "Atención al cliente").trim();
  const ahora = new Date().toISOString();
  const numero = String(orden?.numero ?? fila.numero_pedido ?? "").replace(/^#/, "");
  const original = Number(fila.precio_original ?? 0);
  const cliente = Number(fila.precio_cliente ?? 0);
  const plata = (n: number) => `$${n.toFixed(2)}`;
  // El delivery ya marcó el pedido (no esperó): se cierra sin cambiar el monto.
  if (!(!fila.estado || fila.estado === "RECOLECTADO")) {
    await supabase.from("mon_despachos").update({ precio_estado: "no_aprobado", precio_motivo: "El delivery marcó el pedido antes de la respuesta", precio_resuelto_por_nombre: quien, precio_resuelto_en: ahora }).eq("item_id", itemId).eq("precio_estado", "pendiente");
    await quitarAvisoPrecio(supabase, itemId);
    return { error: "El delivery ya marcó el pedido: se cerró sin cambiar el monto." };
  }
  const r = leerRespuestaPrecio(decision, monto, motivo, { cliente, original });
  if ("error" in r) return r;
  const nuevoPorCobrar = r.aprobado !== null ? porCobrarConAprobado(fila.por_cobrar === null ? null : Number(fila.por_cobrar), original, r.aprobado) : null;
  const { data: hecho, error } = await supabase
    .from("mon_despachos")
    .update({
      precio_estado: r.aprobado !== null ? "aprobado" : "no_aprobado",
      precio_aprobado: r.aprobado,
      precio_motivo: r.motivo,
      precio_resuelto_por_nombre: quien,
      precio_resuelto_en: ahora,
      ...(nuevoPorCobrar !== null ? { por_cobrar: nuevoPorCobrar, editado_en: ahora, editado_por: usuario.id } : {}),
    })
    .eq("item_id", itemId)
    .eq("precio_estado", "pendiente")
    .select("item_id");
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  if (!hecho?.length) return { error: "Ese precio ya se respondió." };
  await quitarAvisoPrecio(supabase, itemId);
  let avisoMonday = "";
  if (nuevoPorCobrar !== null) {
    // El «por cobrar» también en Monday (si no, la lectura de Monday lo devolvería al de antes) y el cobro esperado del pedido (Conciliación).
    const sync = await sincronizarCambioEnMonday(supabase, { itemId, tableroId: fila.tablero_id as string | null, campo: "por_cobrar", valor: nuevoPorCobrar });
    if ("error" in sync) avisoMonday = ` Monday no respondió: cambia ahí «$ Por cobrar» a ${plata(nuevoPorCobrar)}.`;
    if (orden && orden.cod_esperado !== null && orden.cod_esperado !== undefined) await supabase.from("ven_ordenes").update({ cod_esperado: r.aprobado }).eq("id", orden.id);
  }
  const linea =
    r.aprobado !== null
      ? `Precio aprobado: se cobra ${plata(r.aprobado)} (en el sistema ${plata(original)}, el cliente mostró ${plata(cliente)}). Motivo: ${r.motivo}. Lo aprobó ${quien}.`
      : `Precio no aprobado: se cobra ${plata(original)} (el cliente mostró ${plata(cliente)})${r.motivo ? `. Motivo: ${r.motivo}` : ""}. Lo decidió ${quien}.`;
  if (orden) await supabase.from("ven_orden_notas").insert({ orden_id: orden.id, texto: linea.slice(0, 1000), autor: quien });
  await supabase.from("despacho_actividad").insert({ item_id: itemId, texto: linea.slice(0, 500), autor_id: usuario.id, autor_nombre: quien });
  await registrarAuditoria({
    accion: "atc_otro_precio",
    entidad: "mon_despachos",
    entidadId: itemId,
    detalle: `#${numero}: ${r.aprobado !== null ? `aprobado ${plata(r.aprobado)}` : "no aprobado"} (sistema ${plata(original)}, cliente ${plata(cliente)})`,
  });
  revalidatePath("/despacho-ciudad");
  return { ok: true, texto: `${r.aprobado !== null ? `Aprobado: el delivery cobra ${plata(r.aprobado)}.` : `No aprobado: el delivery cobra ${plata(original)}.`}${avisoMonday}` };
}
