// Monday › filas que se borraron o se unieron allá (29 dic 2026, pedido de María José). La lectura de Monday solo trae lo que cambió: cuando Despacho une
// dos pedidos en un ítem nuevo («150953 / CS22973») o borra un ítem, el sistema se quedaba con las filas viejas (el 28/12 sobraban 8). Esta revisión
// pide a Monday, por su id, los ítems de los últimos días que el sistema tiene vivos y archiva los que Monday ya no tiene o tiene borrados. Archivar no
// borra: la fila queda en Envíos Delivery › Archivados, con la nota en su actividad, y se puede restaurar. Solo lectura de Monday.

import type { SupabaseClient } from "@supabase/supabase-js";
import { inicioSemanaPago } from "@/lib/despacho/control-envios";
import { consultarMonday, mondayConfigurado } from "./sincronizar";
import { diaCorto, queHacerConBorrada } from "@/lib/despacho/pospuesto-borrado";
import { personasConModulos } from "@/lib/whatsapp/personas-crm";

/** Cuántos días hacia atrás se revisan (lo de antes ya se cerró y pagó). */
export const DIAS_REVISION = 8;
const POR_CONSULTA = 100;
export const NOTA_BORRADO = "Archivada sola: Monday ya no tiene este ítem (se borró o se unió con otro)";

export const NOTA_ARCHIVADO = "Archivada sola: Monday la tiene archivada y se quedó sin cerrar (el pedido siguió en otro ítem)";
/** Los estados de una fila que todavía no se cerró. */
const SIN_CERRAR: readonly string[] = ["", "RECOLECTADO"];

/**
 * Las filas de días pasados que Monday tiene archivadas y que el sistema seguía mostrando sin cerrar (31 dic 2026: a Deimibel le quedaron 43 «Recolectado» del
 * 28 y el 29 que en Monday ya no se ven). Una cerrada (entregado, fallido, por devolver) nunca se toca: así se paga aunque en Monday archiven el mes. Tampoco lo de hoy.
 */
export function archivadosSinCerrar(filas: readonly { item_id: string; estado: string | null; fecha_despacho: string | null }[], devueltos: readonly ItemEstado[], hoy: string): string[] {
  const archivados = new Set(devueltos.filter((i) => i.state === "archived").map((i) => String(i.id)));
  return filas.filter((f) => archivados.has(String(f.item_id)) && !!f.fecha_despacho && f.fecha_despacho < hoy && SIN_CERRAR.includes((f.estado ?? "").trim().toUpperCase())).map((f) => String(f.item_id));
}

export interface ItemEstado {
  id: string;
  state: string | null;
}

/**
 * Cuáles de los ítems pedidos ya no están en Monday: los que vuelven «deleted» y los que no vuelven. Si Monday no devolvió ninguno de un lote, no se
 * archiva nada de ese lote por no estar (puede ser que la clave dejó de ver el tablero), solo lo que vuelve «deleted».
 */
export function borradosEnMonday(pedidos: string[], devueltos: ItemEstado[]): string[] {
  const porId = new Map(devueltos.map((i) => [String(i.id), i.state]));
  const algunoVivo = devueltos.some((i) => i.state !== "deleted");
  return pedidos.filter((id) => {
    if (!porId.has(id)) return algunoVivo;
    return porId.get(id) === "deleted";
  });
}

const CONSULTA_ESTADOS = `query ($ids: [ID!], $limit: Int) { items(ids: $ids, limit: $limit) { id state } }`;

/** Las semanas de pago desde `desde` que ya se le mandaron al delivery o que ya firmó, como «COURIER|jueves». */
export async function semanasCerradas(supabase: SupabaseClient, desde: string): Promise<Set<string>> {
  const cerradas = new Set<string>();
  const { data: semanas } = await supabase.from("despacho_semanas").select("semana, estado, despacho_deliverys(couriers)").neq("estado", "abierta").gte("semana", inicioSemanaPago(desde));
  for (const s of (semanas ?? []) as { semana: string; despacho_deliverys: { couriers: string[] | null } | { couriers: string[] | null }[] | null }[]) {
    const d = Array.isArray(s.despacho_deliverys) ? s.despacho_deliverys[0] : s.despacho_deliverys;
    for (const c of d?.couriers ?? []) cerradas.add(`${c}|${String(s.semana).slice(0, 10)}`);
  }
  return cerradas;
}

/** Revisa y archiva. Devuelve el resumen para la tarea (vacío si no hubo nada). */
export async function archivarBorradosEnMonday(supabase: SupabaseClient, limite: number, hoy: string): Promise<string> {
  if (!(await mondayConfigurado()) || Date.now() > limite) return "";
  const desde = new Date(Date.parse(`${hoy}T12:00:00Z`) - DIAS_REVISION * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from("mon_despachos")
    .select("item_id, tablero_id, courier, fecha_despacho, estado, numero_pedido, comentario, motivo_devolver, reprogramado_para")
    .eq("origen", "monday")
    .is("archivado_en", null)
    .gte("fecha_despacho", desde)
    .limit(5000);
  if (error || !data?.length) return "";
  const filas = data as { item_id: string; tablero_id: string | null; courier: string | null; fecha_despacho: string | null; estado: string | null; numero_pedido: string | null; comentario: string | null; motivo_devolver: string | null; reprogramado_para: string | null }[];

  // Lo de una semana ya enviada o firmada al delivery no se toca solo: se avisa en el resumen.
  const cerradas = await semanasCerradas(supabase, desde);

  const borrados: string[] = [];
  const archivados = new Set<string>();
  const porId = new Map(filas.map((f) => [String(f.item_id), f]));
  // Tablero por tablero: si la clave deja de ver un tablero, Monday no devuelve nada de él y no se archiva nada de ese tablero.
  const porTablero = new Map<string, string[]>();
  for (const f of filas) if (/^\d+$/.test(String(f.item_id))) porTablero.set(String(f.tablero_id), [...(porTablero.get(String(f.tablero_id)) ?? []), String(f.item_id)]);
  for (const ids of porTablero.values()) {
    const devueltos: ItemEstado[] = [];
    for (let i = 0; i < ids.length; i += POR_CONSULTA) {
      if (Date.now() > limite) return "";
      const json = (await consultarMonday(CONSULTA_ESTADOS, { ids: ids.slice(i, i + POR_CONSULTA), limit: POR_CONSULTA })) as { data?: { items?: { id: string; state?: string }[] } };
      devueltos.push(...(json?.data?.items ?? []).map((x) => ({ id: String(x.id), state: x.state ?? null })));
    }
    borrados.push(...borradosEnMonday(ids, devueltos));
    for (const id of archivadosSinCerrar(ids.map((x) => porId.get(x)!), devueltos, hoy)) archivados.add(id);
  }
  // Un pospuesto que borraron en Monday sin pasarlo a Devoluciones (31 dic 2026): no se archiva, queda en Reprogramados con su fecha y se avisa a Despacho.
  const pospuestos = await guardarPospuestosBorrados(supabase, borrados.filter((id) => !archivados.has(id)).map((id) => porId.get(id)!).filter(Boolean));
  const quedan = new Set(pospuestos.quedan);
  borrados.splice(0, borrados.length, ...borrados.filter((id) => !quedan.has(id)));
  borrados.push(...archivados);
  if (!borrados.length) return pospuestos.resumen;

  const archivar = borrados.filter((id) => {
    const f = porId.get(id);
    return !(f?.courier && f.fecha_despacho && cerradas.has(`${f.courier}|${inicioSemanaPago(f.fecha_despacho)}`));
  });
  const enCerradas = borrados.length - archivar.length;
  const ahora = new Date().toISOString();
  for (let i = 0; i < archivar.length; i += 200) {
    const lote = archivar.slice(i, i + 200);
    const { error: e } = await supabase.from("mon_despachos").update({ archivado_en: ahora, orden_id: null }).in("item_id", lote).is("archivado_en", null);
    if (e) return `Filas borradas en Monday: no se pudieron archivar (${e.message}).`;
    await supabase.from("despacho_actividad").insert(lote.map((item_id) => ({ item_id, texto: archivados.has(item_id) ? NOTA_ARCHIVADO : NOTA_BORRADO, autor_id: null, autor_nombre: "Sistema" })));
  }
  return [
    pospuestos.resumen,
    archivar.length ? `${archivar.length} fila${archivar.length === 1 ? "" : "s"} borrada${archivar.length === 1 ? "" : "s"} o unida${archivar.length === 1 ? "" : "s"} en Monday, archivada${archivar.length === 1 ? "" : "s"}.` : "",
    enCerradas ? `${enCerradas} más en semanas ya enviadas o firmadas: revísalas a mano.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export const NOTA_POSPUESTO_BORRADO = "Borrada en Monday estando pospuesta: no se archivó, quedó en Reprogramados";

/**
 * Los pospuestos que Monday borró: en vez de archivarlos, se ponen en Reprogramados (`reprogramado_para` con la fecha del comentario, o «fuera de ruta» si no
 * hay fecha) y se avisa a quien edita Envíos Delivery. Si el pedido ya salió en otra fila de un día posterior, se archiva como siempre. Devuelve los que se quedan.
 */
async function guardarPospuestosBorrados(
  supabase: SupabaseClient,
  filas: { item_id: string; courier: string | null; fecha_despacho: string | null; estado: string | null; numero_pedido: string | null; comentario: string | null; motivo_devolver: string | null; reprogramado_para: string | null }[],
): Promise<{ quedan: string[]; resumen: string }> {
  const candidatas = filas.filter((f) => (f.estado ?? "").trim().toUpperCase() === "POSPUESTO" && f.fecha_despacho);
  if (!candidatas.length) return { quedan: [], resumen: "" };
  // ¿Salió otra vez? Una fila viva del mismo número en un día posterior.
  const numeros = [...new Set(candidatas.map((f) => String(f.numero_pedido ?? "").trim()).filter(Boolean))];
  const posteriores = new Map<string, string>();
  if (numeros.length) {
    const { data } = await supabase.from("mon_despachos").select("numero_pedido, fecha_despacho").in("numero_pedido", numeros).is("archivado_en", null).eq("clase", "ciudad").limit(2000);
    for (const r of (data ?? []) as { numero_pedido: string; fecha_despacho: string | null }[]) {
      const antes = posteriores.get(r.numero_pedido);
      if (r.fecha_despacho && (!antes || r.fecha_despacho > antes)) posteriores.set(r.numero_pedido, r.fecha_despacho);
    }
  }
  const quedan: string[] = [];
  const nuevos: string[] = [];
  for (const f of candidatas) {
    const numero = String(f.numero_pedido ?? "").trim();
    const ultima = numero ? posteriores.get(numero) : undefined;
    const que = queHacerConBorrada(
      { itemId: f.item_id, numero, fecha: f.fecha_despacho, estado: f.estado, comentario: f.comentario, motivo: f.motivo_devolver, para: f.reprogramado_para },
      !!ultima && ultima > f.fecha_despacho!,
    );
    if (que === "archivar") continue;
    quedan.push(f.item_id);
    if (que === "dejar") continue;
    const { error } = await supabase
      .from("mon_despachos")
      .update({ reprogramado_para: que.para, motivo_devolver: que.motivo, reprogramado_por_nombre: "Monday (fila borrada)" })
      .eq("item_id", f.item_id)
      .is("motivo_devolver", null);
    if (error) {
      // Sin poder ponerlo en Reprogramados, igual no se archiva: sigue en Envíos Delivery como pospuesto.
      console.error("[borrados] pospuesto", error.message);
      continue;
    }
    await supabase.from("despacho_actividad").insert({ item_id: f.item_id, texto: `${NOTA_POSPUESTO_BORRADO} ${que.para ? `para el ${diaCorto(que.para)}` : "sin fecha (¿quién lo lleva?)"}.`, autor_id: null, autor_nombre: "Sistema" });
    nuevos.push(`#${numero || f.item_id} (${f.courier ?? "sin repartidor"}${que.para ? `, ${diaCorto(que.para)}` : ", sin fecha"})`);
  }
  if (nuevos.length) await avisarPospuestosBorrados(supabase, nuevos);
  return { quedan, resumen: nuevos.length ? `${nuevos.length} pospuesto${nuevos.length === 1 ? "" : "s"} borrado${nuevos.length === 1 ? "" : "s"} en Monday, puesto${nuevos.length === 1 ? "" : "s"} en Reprogramados.` : "" };
}

/** El aviso a quien edita Envíos Delivery (sin Admin ni CEO, salvo que no haya nadie más): que confirmen en bodega que tienen el paquete. */
async function avisarPospuestosBorrados(supabase: SupabaseClient, pedidos: string[]): Promise<void> {
  try {
    const personas = (await personasConModulos(supabase, ["despacho-ciudad"])).filter((p) => !p.soloLectura);
    const { data: roles } = personas.length ? await supabase.from("perfiles").select("id, roles(nombre)").in("id", personas.map((p) => p.id)) : { data: [] };
    const rol = new Map((roles ?? []).map((x) => [x.id as string, String((Array.isArray(x.roles) ? x.roles[0] : (x.roles as { nombre?: string } | null))?.nombre ?? "")]));
    const trabajan = personas.filter((p) => !/^(admin|ceo)$/i.test(rol.get(p.id) ?? ""));
    const destinos = (trabajan.length ? trabajan : personas).map((p) => p.id);
    if (!destinos.length) return;
    const uno = pedidos.length === 1;
    await supabase.from("notificaciones_usuario").insert(
      destinos.map((id) => ({
        usuario_id: id,
        tipo: "tarea",
        titulo: uno ? `Borraron en Monday un pospuesto: ${pedidos[0]}` : `Borraron en Monday ${pedidos.length} pospuestos`,
        texto: `${pedidos.join(", ")}. Se borr${uno ? "ó" : "aron"} en Monday sin pasar${uno ? "lo" : "los"} a Devoluciones. Quedó en Reprogramados con su fecha: confirma en bodega que el paquete está.`.slice(0, 1000),
        href: "/despacho-ciudad/reprogramados",
        autor_id: null,
        autor_nombre: "Sistema",
      })),
    );
  } catch (e) {
    console.error("[borrados] aviso pospuestos", e instanceof Error ? e.message : e);
  }
}
