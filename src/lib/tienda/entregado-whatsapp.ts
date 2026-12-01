// El WhatsApp «Entregado a destino» sale **cuando el pago está registrado**, no al marcarse entregado (1 dic 2026, pedido de Jhokser): así, una entrega puesta por error no le escribe al cliente. Antes lo
// mandaba el flujo de iComfly con ese nombre (disparador: la guía pasa a «Entregado»); ese flujo tiene que estar **apagado** en la tienda para que no salga dos veces, y recién entonces se enciende aquí
// (Tiendas Shopify, `tiendas.mensaje_entregado_desde`, migración 0381; apagado = no sale nada). Se manda una sola vez por pedido, con la misma plantilla aprobada. Lo corre la carga programada, después
// de marcar los pagos. Solo servidor.

import { registrarAuditoria } from "@/lib/auditoria";
import type { createServiceClient } from "@/lib/supabase/server";
import { telefonoParaIcomfly } from "./chat-tienda";
import { enviarPlantilla, plantillasAprobadas } from "./chat-tienda-datos";
import { conEspera } from "./guia-cliente";
import { conexionesIcomfly } from "./icomfly";
import { mismaTiendaUnidad } from "./ordenes-finanzas";
import { mensajeEntregado } from "./pago-entrega";

type Supabase = ReturnType<typeof createServiceClient>;

/** Un pago registrado mucho después ya no manda «¿te llegó bien?»: solo entregas de los últimos días. */
const DIAS_MENSAJE = 7;
const AUTOR = "Sistema (pago registrado)";
/** Así empieza la nota del pedido, salga o no: con ella no se vuelve a intentar. */
const MARCA = "Mensaje «Entregado a destino»";

export async function avisarEntregadosPagados(supabase: Supabase, hasta: number): Promise<{ enviados: number; sinEnviar: number }> {
  const r = { enviados: 0, sinEnviar: 0 };
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, estado, escribe_shopify, mensaje_entregado_desde, paises(codigo)"),
    supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda"),
  ]);
  // Sin la migración 0381 la consulta falla y no sale ningún mensaje.
  const activas = (tiendas ?? []).filter((t) => t.estado === "conectada" && t.escribe_shopify && t.mensaje_entregado_desde);
  if (!activas.length) return r;
  const conectadas = await conexionesIcomfly(supabase, activas.map((t) => t.id as string));
  for (const t of activas) {
    if (Date.now() > hasta) break;
    const tiendaId = t.id as string;
    const nombre = t.nombre as string;
    if (!conectadas?.get(tiendaId)?.conectado) continue;
    const unidadIds = (unidades ?? []).filter((u) => mismaTiendaUnidad(nombre, u.nombre as string)).map((u) => u.id as string);
    if (!unidadIds.length) continue;
    const encendido = new Date(String(t.mensaje_entregado_desde)).toISOString();
    const hace = new Date(Date.now() - DIAS_MENSAJE * 86_400_000).toISOString();
    const { data: ordenes, error } = await supabase
      .from("ven_ordenes")
      .select("id, numero")
      .in("unidad_id", unidadIds)
      .eq("estado_entrega", "entregada")
      .ilike("estado_pago", "paid")
      .gte("shopify_entregado_en", encendido > hace ? encendido : hace)
      .order("shopify_entregado_en", { ascending: false })
      .limit(1000);
    if (error || !ordenes?.length) continue;
    const ya = new Set<string>();
    let leidas = true;
    for (let i = 0; i < ordenes.length && leidas; i += 200) {
      const { data: notas, error: eN } = await supabase.from("ven_orden_notas").select("orden_id").in("orden_id", ordenes.slice(i, i + 200).map((o) => o.id as string)).like("texto", `${MARCA}%`);
      if (eN) leidas = false;
      for (const n of notas ?? []) ya.add(String(n.orden_id));
    }
    // Sin saber a quién ya se le escribió, no se manda nada.
    if (!leidas) continue;
    const faltan = ordenes.filter((o) => !ya.has(o.id as string));
    if (!faltan.length) continue;
    const aprobadas = await plantillasAprobadas(supabase, tiendaId);
    if (!Array.isArray(aprobadas)) continue;
    const pais = (Array.isArray(t.paises) ? t.paises[0] : t.paises) as { codigo: string } | null;
    for (const o of faltan) {
      // iComfly puede pedir esperar hasta medio minuto (5 mensajes por minuto): con poco tiempo, el resto va en la próxima pasada.
      if (Date.now() > hasta - 20_000) break;
      const ordenId = o.id as string;
      const [{ data: cliente }, { data: lineas }] = await Promise.all([
        supabase.from("ven_ordenes_clientes").select("nombre, telefono").eq("orden_id", ordenId).maybeSingle(),
        supabase.from("ven_orden_lineas").select("producto, es_servicio").eq("orden_id", ordenId).order("linea"),
      ]);
      const telefono = telefonoParaIcomfly((cliente?.telefono as string | null) ?? null, pais?.codigo ?? "PA");
      const mensaje = mensajeEntregado(aprobadas, (cliente?.nombre as string | null) ?? null, (lineas ?? []) as { producto: string | null; es_servicio: boolean | null }[]);
      // Se anota antes de mandar: si la carga se corta, el cliente no lo recibe dos veces.
      const { data: nota, error: eI } = await supabase.from("ven_orden_notas").insert({ orden_id: ordenId, autor: AUTOR, texto: `${MARCA}: enviándose por WhatsApp (iComfly)` }).select("id").maybeSingle();
      if (eI || !nota) continue;
      let falla = !telefono ? "el pedido no tiene un teléfono válido" : !mensaje ? "la tienda no tiene aprobada la plantilla de entregado" : "";
      if (!falla && telefono && mensaje) {
        const e = await conEspera(() => enviarPlantilla(supabase, tiendaId, telefono, mensaje, { id: null, nombre: AUTOR })).catch((x: unknown) => ({ error: x instanceof Error ? x.message : "iComfly no respondió" }));
        falla = e.error ?? "";
      }
      const texto = falla ? `${MARCA} sin enviar: ${falla}. Se puede mandar desde el chat con 📋 Plantillas.`.slice(0, 500) : `${MARCA} enviado por WhatsApp (iComfly), con el pago registrado`;
      await supabase.from("ven_orden_notas").update({ texto }).eq("id", nota.id);
      if (falla) r.sinEnviar++;
      else {
        r.enviados++;
        await registrarAuditoria({ accion: "chat_tienda_mensaje", entidad: "tiendas", entidadId: tiendaId, detalle: `${nombre}: «Entregado a destino» del pedido ${o.numero}` }).catch(() => null);
      }
    }
  }
  return r;
}
