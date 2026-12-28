"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { compartida } from "@/lib/compartir-lectura";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { cargarTiendas, type PedidoFila } from "@/lib/tienda/datos";
import { cargarPedidosFinanzas, fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { entregasDeOrdenes, guiasDeOrdenes } from "@/lib/tienda/entregas-monday";
import { pedidosDeLosChats } from "@/lib/tienda/chats-pedidos";
import { llaveDeChat, type ChatPorAtender, type PaginaChats } from "@/lib/tienda/por-atender";
import { cargarPorAtender, chatsRecientesDesde } from "@/lib/tienda/por-atender-datos";
import { novedadesPendientes } from "@/lib/tienda/novedades-servientrega-datos";
import { momentoDeFecha } from "@/lib/tienda/ordenes-finanzas";

// «WhatsApp sin responder» en Pedidos (3 dic 2026, pedido de Jhokser): cada conversación pendiente como una fila de la lista, con las columnas de siempre
// y el pedido más reciente de ese cliente (aunque sea de fuera del periodo). La que no tiene pedido sale como «Sin pedido».

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FilasSinResponder {
  filas: PedidoFila[];
  /** Cuántos mensajes sin responder tiene cada fila. */
  mensajes: Record<string, number>;
  avisos: string[];
}

const NADA: FilasSinResponder = { filas: [], mensajes: {}, avisos: [] };

export async function filasSinResponder(tiendaIds: string[], conLeidos = false): Promise<FilasSinResponder> {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"]);
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  if (!ids.length) return NADA;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  // Solo las tiendas del país y de la persona (todas a la vez, no una tras otra).
  const delPais = (await cargarTiendas(supabase, pais.id, true)).tiendas.filter((t) => ids.includes(t.id));
  const permitidas = await Promise.all(delPais.map(async (t) => ((await sinAccesoATiendas(supabase, [t.id])) ? null : t)));
  const tiendas = permitidas.filter((t) => t !== null);
  if (!tiendas.length) return NADA;
  // Velocidad (21 dic 2026): con el filtro encendido esto se volvía a calcular entero (con iComfly) cada vez que se abría o cambiaba de pedido. Lo calculado hace
  // menos de 5 s se comparte, también entre las asesoras que miran las mismas tiendas.
  const clave = `sin-responder|${pais.codigo}|${tiendas.map((t) => t.id).sort().join(",")}|${conLeidos === true}`;
  return compartida(clave, 5_000, async () => {
  const [pendientes, fuente] = await Promise.all([cargarPorAtender(supabase, tiendas, Date.now(), pais.codigo), fuenteFinanzas(supabase, tiendas, pais.codigo)]);
  const chats = conLeidos === true ? [...pendientes.sinResponder, ...pendientes.leidos] : pendientes.sinResponder;
  const avisos = pendientes.avisos.filter((a) => !a.startsWith("Sin conectar"));

  const { deChat, fechas, soloPorCita } = await pedidosDeLosChats(supabase, chats, fuente.unidadDe, pais.codigo);
  const elegidos = [...new Set([...deChat.values()].map((ids) => ids[0]))];
  const dias = elegidos.map((id) => fechas.get(id) ?? "").filter(Boolean).sort();
  const pedidos = elegidos.length && dias.length ? (await cargarPedidosFinanzas(supabase, fuente, tiendas.map((t) => t.id), dias[0], dias.at(-1)!, { soloIds: elegidos })).pedidos : [];
  const enCamino = pedidos.filter((p) => p.estado === "en_camino").map((p) => p.id);
  const [entregas, guias, novedades] = await Promise.all([
    enCamino.length ? entregasDeOrdenes(supabase, enCamino) : null,
    enCamino.length ? guiasDeOrdenes(supabase, enCamino) : null,
    novedadesPendientes(supabase, tiendas.map((t) => t.id)),
  ]);
  const porId = new Map(pedidos.map((p) => [p.id, p]));

  const salida: FilasSinResponder = { filas: [], mensajes: {}, avisos };
  for (const c of chats) {
    const chat = { conversacion: c.conversacion, nombre: c.nombre };
    const pedido = porId.get(deChat.get(llaveDeChat(c))?.[0] ?? "");
    // Dos chats del mismo pedido (el cliente escribe desde otro número): una sola fila, con los mensajes de los dos.
    if (pedido && salida.mensajes[pedido.id] !== undefined) {
      salida.mensajes[pedido.id] += c.cuenta;
      continue;
    }
    const fila: PedidoFila =
      pedido
        ? { ...pedido, chat, porCita: soloPorCita.has(llaveDeChat(c)), leidoPor: c.leidoPor ?? null, entrega: guias?.get(pedido.id) ?? entregas?.get(pedido.id) ?? null, novedadServientrega: novedades.get(pedido.id) ?? null }
        : {
            id: `chat:${llaveDeChat(c)}`,
            chat,
            leidoPor: c.leidoPor ?? null,
            sinPedido: true,
            sinHora: !c.desde,
            tiendaId: c.tiendaId,
            numero: "Sin pedido",
            cliente: c.nombre || "Sin nombre",
            creado: c.desde ?? momentoDeFecha(new Date().toISOString().slice(0, 10)),
            provincia: null,
            ciudad: null,
            moneda: "USD",
            total: 0,
            unidades: 0,
            estado: "nuevo",
            transportista: null,
            guia: null,
          };
    salida.filas.push(fila);
    salida.mensajes[fila.id] = c.cuenta;
  }
  salida.filas.sort((a, b) => b.creado.localeCompare(a.creado));
  return salida;
  });
}

export interface ChatsSinPedido {
  /** Las llaves «tienda:conversación» de los chats recientes sin ningún pedido que se les pueda unir. */
  sinPedido: string[];
  /** Cuántos chats recientes se miraron. */
  total: number;
}

/**
 * «Todos los chats › Sin pedido» (28 dic 2026, pedido de Jhokser): de todos los chats recientes de iComfly, cuáles no tienen ningún pedido (por su teléfono, por el pedido que nombran o por el nombre
 * con los 4 últimos dígitos). Se pide aparte de la lista porque cruza cientos de chats con la base; lo calculado hace menos de 30 s se comparte. Solo las tiendas del país y de la persona.
 */
export async function chatsSinPedido(tiendaIds: string[]): Promise<ChatsSinPedido> {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"]);
  const nada: ChatsSinPedido = { sinPedido: [], total: 0 };
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  if (!ids.length) return nada;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const delPais = (await cargarTiendas(supabase, pais.id, true)).tiendas.filter((t) => ids.includes(t.id));
  const permitidas = await Promise.all(delPais.map(async (t) => ((await sinAccesoATiendas(supabase, [t.id])) ? null : t)));
  const tiendas = permitidas.filter((t) => t !== null);
  if (!tiendas.length) return nada;
  const clave = `chats-sin-pedido|${pais.codigo}|${tiendas.map((t) => t.id).sort().join(",")}`;
  return compartida(clave, 30_000, async () => {
    const [pendientes, fuente] = await Promise.all([cargarPorAtender(supabase, tiendas, Date.now(), pais.codigo), fuenteFinanzas(supabase, tiendas, pais.codigo)]);
    const { deChat } = await pedidosDeLosChats(supabase, pendientes.todos, fuente.unidadDe, pais.codigo);
    return { sinPedido: pendientes.todos.filter((c) => !deChat.get(llaveDeChat(c))?.length).map(llaveDeChat), total: pendientes.todos.length };
  });
}

export interface MasChats {
  chats: ChatPorAtender[];
  /** Las llaves «tienda:conversación» de esos chats que no tienen ningún pedido. */
  sinPedido: string[];
  /** Cuántos chats tiene iComfly y desde dónde seguir. */
  pagina: PaginaChats;
}

/**
 * «Cargar chats más antiguos» (28 dic 2026, pedido de Jhokser: ver todos los chats de iComfly): la página siguiente de los chats recientes de una tienda, con cuáles no tienen pedido. `siguiente` es el
 * texto que entregó iComfly en la página anterior; solo se acepta un valor con esa forma. Solo tiendas del país y de la persona.
 */
export async function masChatsRecientes(tiendaId: string, siguiente: string): Promise<MasChats | { error: string }> {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"]);
  if (!UUID.test(String(tiendaId)) || typeof siguiente !== "string" || !/^[A-Za-z0-9_.=+/-]{1,600}$/.test(siguiente)) return { error: "No se reconoce la página que se pidió." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const tienda = (await cargarTiendas(supabase, pais.id, true)).tiendas.find((t) => t.id === tiendaId);
  if (!tienda || (await sinAccesoATiendas(supabase, [tienda.id]))) return { error: "No tienes acceso a esa tienda." };
  const [pagina, fuente] = await Promise.all([chatsRecientesDesde(supabase, tienda, siguiente, Date.now()), fuenteFinanzas(supabase, [tienda], pais.codigo)]);
  if ("error" in pagina) return pagina;
  const { deChat } = await pedidosDeLosChats(supabase, pagina.chats, fuente.unidadDe, pais.codigo);
  return { chats: pagina.chats, sinPedido: pagina.chats.filter((c) => !deChat.get(llaveDeChat(c))?.length).map(llaveDeChat), pagina: pagina.pagina };
}
