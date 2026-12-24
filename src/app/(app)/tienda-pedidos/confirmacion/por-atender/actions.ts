"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { colaTelefono, nombresCoinciden } from "@/lib/tienda/chat-tienda";
import { leerChat } from "@/lib/tienda/chat-tienda-datos";
import { cargarTiendas } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { conexionesIcomfly } from "@/lib/tienda/icomfly";
import { telefonoCompleto } from "@/lib/tienda/por-atender";
import { normalizarTelefono, type PaisOp } from "@/lib/ventas/operacion";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PEDIDOS = 12;

export interface PedidoDeChat {
  id: string;
  numero: string;
}

type Fila = { orden_id: string; nombre: string | null; telefono_clave: string | null; ven_ordenes: { id: string; numero: string; fecha: string | null } | { id: string; numero: string; fecha: string | null }[] | null };

/**
 * Los pedidos del cliente de un chat de «Por atender» (2 dic 2026, pedido de Jhokser: al abrir un chat se ve también la ficha del pedido y del cliente). El chat se
 * conoce por su conversación en iComfly, que da el teléfono completo o solo sus 4 últimos dígitos; con el teléfono completo se busca el pedido por ese teléfono y,
 * con solo los 4 dígitos, además tiene que compartir una palabra del nombre (la misma regla del logo de WhatsApp de la lista de Pedidos: mejor sin pedido que
 * el de otro cliente). Solo lectura. Del más reciente al más viejo; vacío si no se encuentra ninguno.
 */
export async function pedidosDeChat(tiendaId: string, conversacion: number, nombre: string): Promise<PedidoDeChat[]> {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"]);
  const idConversacion = Number(conversacion);
  if (!UUID.test(String(tiendaId)) || !Number.isSafeInteger(idConversacion) || idConversacion <= 0) return [];
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas } = await cargarTiendas(supabase, pais.id, tiendaId);
  const tienda = tiendas.find((t) => t.id === tiendaId);
  if (!tienda || (await sinAccesoATiendas(supabase, [tienda.id]))) return [];
  const unidad = (await fuenteFinanzas(supabase, [tienda], pais.codigo)).unidadDe.get(tienda.id);
  if (!unidad) return [];

  // El teléfono: el que ya se guardó de ese chat o, si no, el que da iComfly (puede venir oculto: «•••1958»).
  const { data: guardado } = await supabase.from("tienda_chat_conversaciones").select("telefono").eq("tienda_id", tienda.id).eq("conversacion_id", idConversacion).maybeSingle();
  let bruto = (guardado?.telefono as string | null) ?? null;
  if (!telefonoCompleto(bruto, pais.codigo)) {
    const con = await conexionesIcomfly(supabase, [tienda.id]);
    if (con?.get(tienda.id)?.conectado) {
      const c = await leerChat(supabase, tienda.id, { conversacion: idConversacion });
      if (!("error" in c) && c.telefonoContacto) bruto = c.telefonoContacto;
    }
  }
  // El pedido que la conversación nombra («hice el pedido #45054»), aunque escriba desde otro número: va primero.
  const citados: PedidoDeChat[] = [];
  const { data: cita } = await supabase.from("tienda_chat_conversaciones").select("pedido_citado").eq("tienda_id", tienda.id).eq("conversacion_id", idConversacion).maybeSingle();
  const numeroCitado = String(cita?.pedido_citado ?? "");
  if (/^\d{3,7}$/.test(numeroCitado)) {
    const { data: o } = await supabase.from("ven_ordenes").select("id, numero").eq("unidad_id", unidad).in("numero", [numeroCitado, `#${numeroCitado}`]).order("fecha", { ascending: false }).limit(1);
    for (const x of o ?? []) citados.push({ id: x.id as string, numero: String(x.numero ?? "") });
  }
  const cola = colaTelefono(bruto);
  if (!cola || !/^\d{4}$/.test(cola)) return citados;
  const completo = telefonoCompleto(bruto, pais.codigo);
  const pedidoPais = (["PA", "CR", "MX"].includes(pais.codigo) ? pais.codigo : "PA") as PaisOp;
  const clave = completo ? normalizarTelefono(pedidoPais, completo) : null;

  const { data } = await supabase
    .from("ven_ordenes_clientes")
    .select("orden_id, nombre, telefono_clave, ven_ordenes!inner(id, numero, fecha, unidad_id)")
    .eq("ven_ordenes.unidad_id", unidad)
    .like("telefono_clave", `%${cola}`)
    .limit(200);
  const filas = ((data ?? []) as unknown as Fila[])
    .map((f) => ({ f, o: Array.isArray(f.ven_ordenes) ? f.ven_ordenes[0] : f.ven_ordenes }))
    .filter((x): x is { f: Fila; o: { id: string; numero: string; fecha: string | null } } => !!x.o)
    .filter(({ f }) => (clave?.valido && clave.clave ? f.telefono_clave === clave.clave : nombresCoinciden(f.nombre, nombre)));
  const suyos = filas.sort((a, b) => String(b.o.fecha ?? "").localeCompare(String(a.o.fecha ?? ""))).map(({ o }) => ({ id: o.id, numero: o.numero }));
  return [...citados, ...suyos.filter((x) => !citados.some((c) => c.id === x.id))].slice(0, MAX_PEDIDOS);
}
