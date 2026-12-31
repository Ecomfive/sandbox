import { NextResponse } from "next/server";
import { chatsDelPedido, leerChatTienda, pendientesWhatsapp, plantillasChat, salidasPendientes } from "@/app/(app)/tienda-pedidos/chat-actions";
import { llamadasDelPedido, registroLlamadas } from "@/app/(app)/tienda-pedidos/llamadas-actions";
import { pedidosDeChat } from "@/app/(app)/tienda-pedidos/confirmacion/por-atender/actions";
import { chatsSinLeerIcomfly } from "@/app/(app)/tienda-pedidos/respaldo-chats-actions";
import { chatsSinPedido, filasSinResponder, masChatsRecientes } from "@/app/(app)/tienda-pedidos/sin-responder-actions";
import { pedidosNuevos } from "@/app/(app)/tienda-pedidos/avisos-actions";
import { comprobantesPedido } from "@/app/(app)/tienda-pedidos/comprobantes-actions";
import { obtenerPedidoTienda } from "@/app/(app)/tienda-pedidos/ficha-actions";
import { motivosDeAnulacion } from "@/app/(app)/tienda-pedidos/gestion-actions";
import { fichasDelPedido } from "@/app/(app)/tienda-pedidos/producto-actions";
import { getUsuarioActual } from "@/lib/auth";
import { firmaDespacho } from "@/lib/despacho/firma-actions";
import { avisosParaPantalla } from "@/lib/avisos-pantalla-actions";
import { empacar } from "@/lib/lecturas/paquete";
import { conMemoDeLectura } from "@/lib/seguridad/memo-lectura";
import { pendientesPersonales } from "@/lib/pendientes-vivos-actions";
import { quienesEnLinea } from "@/lib/presencia-actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Las lecturas que la pantalla pide sola o al abrir algo (7 dic 2026, pedido de Jhokser: «el chat tarda en cargar»). Como acciones del servidor iban
 * en fila, una detrás de otra: al abrir un pedido el chat esperaba al conteo de WhatsApp y a los avisos, y tardaba más de 8 segundos. Por esta ruta
 * van a la vez. Solo entran las de esta lista y cada una revisa por su cuenta el módulo y la tienda de la persona.
 */
const LECTURAS = {
  chat: leerChatTienda,
  pedido: obtenerPedidoTienda,
  chatsDelPedido,
  fichasDelPedido,
  motivosDeAnulacion,
  comprobantesPedido,
  // Se carga solo cuando se pide (17 dic 2026): importarla arriba metía la Confirmación con IA entera (ChatGPT, Claude, iComfly) en el arranque de esta ruta, que es la más llamada del sistema.
  mensajeDato: async (analisisId: string) => (await import("@/app/(app)/tienda-pedidos/confirmacion/ia-actions")).vistaPreviaMensajeDato(analisisId),
  pendientesWhatsapp,
  // Mensajes del chat sin enviar que el servidor sigue reintentando (31 dic 2026): se ven marcados para todos.
  salidasPendientes,
  // Velocidad (21 dic 2026): estas tres iban como acciones del servidor y hacían fila delante de «Enviar» y de las plantillas.
  plantillas: plantillasChat,
  filasSinResponder,
  chatsSinPedido,
  masChatsRecientes,
  chatsSinLeerIcomfly,
  pedidosDeChat,
  firmaDespacho,
  llamadasDelPedido,
  registroLlamadas,
  pedidosNuevos,
  avisos: avisosParaPantalla,
  enLinea: quienesEnLinea,
  pendientes: pendientesPersonales,
};

export type Lecturas = typeof LECTURAS;

export async function POST(request: Request) {
  // La sesión y los permisos se leen una sola vez por petición, no una por cada función que los revisa.
  return conMemoDeLectura(() => atender(request));
}

async function atender(request: Request) {
  const origen = request.headers.get("origin");
  if (!origen || new URL(origen).host !== request.headers.get("host")) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
  if (!(await getUsuarioActual())) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  const cuerpo = (await request.json().catch(() => null)) as { que?: unknown; con?: unknown } | null;
  const que = typeof cuerpo?.que === "string" && Object.hasOwn(LECTURAS, cuerpo.que) ? (cuerpo.que as keyof Lecturas) : null;
  if (!que || !Array.isArray(cuerpo?.con) || cuerpo.con.length > 3) return NextResponse.json({ error: "Lectura no válida." }, { status: 400 });
  const empezo = performance.now();
  const dato = await (LECTURAS[que] as (...con: unknown[]) => Promise<unknown>)(...cuerpo.con);
  return new Response(empacar(dato), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Server-Timing": `${que};dur=${Math.round(performance.now() - empezo)}` },
  });
}
