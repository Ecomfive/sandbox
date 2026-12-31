import { NextResponse } from "next/server";
import { descartarSalidaPendiente, guardarSalidaAlCerrar, type DestinoChat } from "@/app/(app)/tienda-pedidos/chat-actions";
import { getUsuarioActual } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Lo que la pantalla le avisa al servidor sobre un mensaje del chat sin terminar (31 dic 2026, pedido de Jhokser). Va por esta ruta y no por una acción del servidor porque tiene que salir
 * mientras se cierra la página (`keepalive`) y sin hacer fila detrás del envío. Cada paso revisa por su cuenta el permiso y la tienda de la persona.
 *  - `guardar`: se cierra la página con un texto o una plantilla sin enviar; el servidor lo termina de mandar.
 *  - `descartar`: la persona quitó un mensaje que no salió; el servidor deja de reintentarlo.
 */
export async function POST(request: Request) {
  const origen = request.headers.get("origin");
  if (!origen || new URL(origen).host !== request.headers.get("host")) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
  if (!(await getUsuarioActual())) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  const c = (await request.json().catch(() => null)) as { op?: unknown; clave?: unknown; texto?: unknown; destino?: unknown; plantilla?: unknown } | null;
  if (!c || typeof c.clave !== "string") return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
  if (c.op === "descartar") return NextResponse.json(await descartarSalidaPendiente(c.clave));
  if (c.op === "guardar" && typeof c.texto === "string" && c.destino && typeof c.destino === "object") return NextResponse.json(await guardarSalidaAlCerrar(c.destino as DestinoChat, c.texto, c.clave, c.plantilla && typeof c.plantilla === "object" ? (c.plantilla as { nombre: string; idioma: string; valores: string[] }) : undefined));
  return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
}
