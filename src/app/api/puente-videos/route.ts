import { NextResponse } from "next/server";
import { ejecutarEnEspacio } from "@/lib/espacios/actual";
import { CABECERA_CUENTA, leerPeticion } from "@/lib/videos/puente";
import { atender, computadoraDeLaPeticion, cuentasDeLaComputadora } from "@/lib/videos/puente-servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * El puente del Generador de videos (28 dic 2026, migración 1237): la computadora de una persona pregunta aquí si hay algo de SUS pedidos, y entrega. Entra con
 * su propia llave (`computadoraDeLaPeticion`), no con una sesión. El programa que la usa es `agentes/puente/puente.py`.
 */
export async function POST(request: Request) {
  const NO = NextResponse.json({ error: "Esta computadora no está conectada." }, { status: 401 });
  // Antes de confirmar la cuenta solo se puede preguntar quién pegó el código.
  if (!request.headers.has(CABECERA_CUENTA)) {
    const cuentas = await cuentasDeLaComputadora(request);
    return cuentas ? NextResponse.json({ cuentas }) : NO;
  }
  const c = await computadoraDeLaPeticion(request);
  if (!c) return NO;
  const texto = await request.text();
  if (texto.length > 200_000) return NextResponse.json({ error: "Datos no válidos." }, { status: 413 });
  let json: unknown = null;
  try {
    json = JSON.parse(texto);
  } catch {
    // Sin forma: se responde lo mismo que a una petición desconocida.
  }
  const p = leerPeticion(json);
  if (!p || p.que === "quien") return NextResponse.json({ error: "Datos no válidos." }, { status: 400 });
  try {
    const r = await ejecutarEnEspacio(c.espacio, () => atender(c, p));
    return NextResponse.json(r.cuerpo, { status: r.estado });
  } catch (e) {
    console.error("puente-videos", p.que, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "No se pudo atender. Vuelve a intentar." }, { status: 500 });
  }
}
