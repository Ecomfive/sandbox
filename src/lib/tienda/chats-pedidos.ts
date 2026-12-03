// De qué pedidos es cada conversación pendiente (3 dic 2026). Solo servidor: usa el teléfono completo guardado de cada chat, que no sale al navegador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizarTelefono, type PaisOp } from "@/lib/ventas/operacion";
import { colaTelefono } from "./chat-tienda";
import { llaveDeChat, pedidosDeCadaChat, type ChatPorAtender, type PedidoDeUnCliente } from "./por-atender";

type Orden = { id: string; unidad_id: string; fecha: string; numero: string | null };
type Fila = { nombre: string | null; telefono: string | null; telefono_clave: string | null; ven_ordenes: Orden | Orden[] };

/** Hasta cuántos días atrás vale un número de pedido nombrado en el chat (los números se parecen entre años). */
const DIAS_CITA = 120;

/**
 * Los pedidos del cliente de cada chat (llave «tienda:conversación») y el día de cada uno. Primero el que la conversación nombra («hice el pedido #45054»,
 * aunque escriba desde otro número) y después los de su teléfono, del más reciente al más viejo. `soloPorCita`: los chats cuyo teléfono no encontró nada.
 */
export async function pedidosDeLosChats(
  supabase: SupabaseClient,
  chats: ChatPorAtender[],
  /** La unidad de Finanzas de cada tienda. */
  unidadDe: ReadonlyMap<string, string>,
  codigoPais: string,
): Promise<{ deChat: Map<string, string[]>; fechas: Map<string, string>; soloPorCita: Set<string> }> {
  const fechas = new Map<string, string>();
  const tiendaDeUnidad = new Map([...unidadDe].map(([tienda, unidad]) => [unidad, tienda]));
  if (!chats.length || !tiendaDeUnidad.size) return { deChat: new Map(), fechas, soloPorCita: new Set() };
  const pais = (["PA", "CR", "MX"].includes(codigoPais) ? codigoPais : "PA") as PaisOp;
  const { data: guardados } = await supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, telefono").in("tienda_id", [...unidadDe.keys()]).not("telefono", "is", null).order("actualizado_en", { ascending: false }).limit(2000);
  const telefonos = new Map(((guardados ?? []) as { tienda_id: string; conversacion_id: number; telefono: string }[]).map((g) => [`${g.tienda_id}:${Number(g.conversacion_id)}`, g.telefono]));
  const conClave = chats.map((c) => {
    const n = normalizarTelefono(pais, telefonos.get(llaveDeChat(c)));
    return { ...c, clave: n.valido ? n.clave : null };
  });

  const candidatos: PedidoDeUnCliente[] = [];
  const sumar = (filas: Fila[]) => {
    for (const f of filas) {
      const o = Array.isArray(f.ven_ordenes) ? f.ven_ordenes[0] : f.ven_ordenes;
      if (!o) continue;
      fechas.set(o.id, o.fecha);
      // El número desempata los pedidos del mismo día.
      candidatos.push({ id: o.id, tiendaId: tiendaDeUnidad.get(o.unidad_id) ?? "", nombre: f.nombre, cola: colaTelefono(f.telefono ?? f.telefono_clave), clave: f.telefono_clave, fecha: `${o.fecha} ${(o.numero ?? "").padStart(12, "0")}` });
    }
  };
  const base = () => supabase.from("ven_ordenes_clientes").select("nombre, telefono, telefono_clave, ven_ordenes!inner(id, unidad_id, fecha, numero)").in("ven_ordenes.unidad_id", [...tiendaDeUnidad.keys()]).limit(5000);
  const claves = [...new Set(conClave.flatMap((c) => (c.clave ? [c.clave] : [])))];
  for (let i = 0; i < claves.length; i += 100) sumar(((await base().in("telefono_clave", claves.slice(i, i + 100))).data ?? []) as unknown as Fila[]);
  // De los que aún no se sabe el número completo, por los 4 últimos dígitos (son solo números: pueden ir en el filtro).
  const colas = [...new Set(conClave.flatMap((c) => (!c.clave && /^\d{4}$/.test(c.cola ?? "") ? [c.cola!] : [])))];
  for (let i = 0; i < colas.length; i += 60) sumar(((await base().or(colas.slice(i, i + 60).map((c) => `telefono_clave.like.*${c}`).join(","))).data ?? []) as unknown as Fila[]);
  const deChat = pedidosDeCadaChat(conClave, candidatos);

  // El pedido que se nombra en la conversación: solo si existe en esa tienda y es reciente.
  const soloPorCita = new Set<string>();
  const numeros = [...new Set(chats.flatMap((c) => (/^\d{3,7}$/.test(c.citado ?? "") ? [c.citado!] : [])))];
  if (numeros.length) {
    const desde = new Date(Date.now() - DIAS_CITA * 86_400_000).toISOString().slice(0, 10);
    const { data } = await supabase
      .from("ven_ordenes")
      .select("id, unidad_id, numero, fecha")
      .in("unidad_id", [...tiendaDeUnidad.keys()])
      .in("numero", numeros.flatMap((n) => [n, `#${n}`]))
      .gte("fecha", desde)
      .limit(1000);
    const porNumero = new Map<string, { id: string; fecha: string }>();
    for (const o of (data ?? []) as Orden[]) porNumero.set(`${tiendaDeUnidad.get(o.unidad_id)}:${String(o.numero ?? "").replace(/^#/, "")}`, { id: o.id, fecha: o.fecha });
    for (const c of chats) {
      const o = c.citado ? porNumero.get(`${c.tiendaId}:${c.citado}`) : undefined;
      if (!o) continue;
      const llave = llaveDeChat(c);
      const antes = deChat.get(llave) ?? [];
      if (!antes.includes(o.id)) soloPorCita.add(llave);
      fechas.set(o.id, o.fecha);
      deChat.set(llave, [o.id, ...antes.filter((x) => x !== o.id)]);
    }
  }
  return { deChat, fechas, soloPorCita };
}
