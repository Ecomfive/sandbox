"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { cargarTiendas, type PedidoFila } from "@/lib/tienda/datos";
import { cargarPedidosFinanzas, fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { entregasDeOrdenes, guiasDeOrdenes } from "@/lib/tienda/entregas-monday";
import { colaTelefono } from "@/lib/tienda/chat-tienda";
import { llaveDeChat, pedidoDeCadaChat, type PedidoDeUnCliente } from "@/lib/tienda/por-atender";
import { cargarPorAtender } from "@/lib/tienda/por-atender-datos";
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

export async function filasSinResponder(tiendaIds: string[]): Promise<FilasSinResponder> {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"]);
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  if (!ids.length) return NADA;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  // Solo las tiendas del país y de la persona.
  const tiendas = [];
  for (const t of (await cargarTiendas(supabase, pais.id)).tiendas) if (ids.includes(t.id) && !(await sinAccesoATiendas(supabase, [t.id]))) tiendas.push(t);
  if (!tiendas.length) return NADA;
  const [pendientes, fuente] = await Promise.all([cargarPorAtender(supabase, tiendas, Date.now()), fuenteFinanzas(supabase, tiendas, pais.codigo)]);
  const chats = pendientes.sinResponder;
  const avisos = pendientes.avisos.filter((a) => !a.startsWith("Sin conectar"));

  // Los pedidos de los clientes de esos chats, por los 4 últimos dígitos (son solo números: pueden ir en el filtro).
  const tiendaDeUnidad = new Map([...fuente.unidadDe].map(([tienda, unidad]) => [unidad, tienda]));
  const colas = [...new Set(chats.map((c) => c.cola ?? "").filter((c) => /^\d{4}$/.test(c)))];
  const candidatos: PedidoDeUnCliente[] = [];
  const fechas = new Map<string, string>();
  if (colas.length && tiendaDeUnidad.size) {
    for (let i = 0; i < colas.length; i += 60) {
      const { data } = await supabase
        .from("ven_ordenes_clientes")
        .select("nombre, telefono, telefono_clave, ven_ordenes!inner(id, unidad_id, fecha, numero)")
        .in("ven_ordenes.unidad_id", [...tiendaDeUnidad.keys()])
        .or(colas.slice(i, i + 60).map((c) => `telefono_clave.like.*${c}`).join(","))
        .limit(5000);
      for (const f of (data ?? []) as unknown as { nombre: string | null; telefono: string | null; telefono_clave: string | null; ven_ordenes: { id: string; unidad_id: string; fecha: string; numero: string | null } | { id: string; unidad_id: string; fecha: string; numero: string | null }[] }[]) {
        const o = Array.isArray(f.ven_ordenes) ? f.ven_ordenes[0] : f.ven_ordenes;
        if (!o) continue;
        fechas.set(o.id, o.fecha);
        // El número desempata los pedidos del mismo día.
        candidatos.push({ id: o.id, tiendaId: tiendaDeUnidad.get(o.unidad_id) ?? "", nombre: f.nombre, cola: colaTelefono(f.telefono ?? f.telefono_clave), fecha: `${o.fecha} ${(o.numero ?? "").padStart(12, "0")}` });
      }
    }
  }
  const deChat = pedidoDeCadaChat(chats, candidatos);
  const elegidos = [...new Set(deChat.values())];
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
    const pedido = porId.get(deChat.get(llaveDeChat(c)) ?? "");
    // Dos chats del mismo pedido (el cliente escribe desde otro número): una sola fila, con los mensajes de los dos.
    if (pedido && salida.mensajes[pedido.id] !== undefined) {
      salida.mensajes[pedido.id] += c.cuenta;
      continue;
    }
    const fila: PedidoFila =
      pedido
        ? { ...pedido, chat, entrega: guias?.get(pedido.id) ?? entregas?.get(pedido.id) ?? null, novedadServientrega: novedades.get(pedido.id) ?? null }
        : {
            id: `chat:${llaveDeChat(c)}`,
            chat,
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
}
