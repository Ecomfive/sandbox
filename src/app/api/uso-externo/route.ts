import { NextResponse } from "next/server";
import { leerLlaveUso, llaveDeCabecera, secretosLlaveUso } from "@/lib/rendimiento/llave-uso";
import { enActividadDelSistema, revisarLatidoExterno, rutaExterna, usoHaceSegDeExtension } from "@/lib/rendimiento/uso-externo";
import { fijarEspacioDeLaPeticion, getEspacioActual } from "@/lib/espacios/actual";
import { aislamientoActivo } from "@/lib/espacios/constantes";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Lo que manda la extensión «Ecomfive · Uso» (migración 0240), con la llave de la persona (`llave-uso.ts`): un minuto activo en una plataforma, o la señal de que la
 * extensión está puesta. Solo se aceptan pedidos de una extensión, y el minuto lo pone el servidor: nadie puede anotar tiempo pasado ni a nombre de otro.
 */
export async function POST(request: Request) {
  if (!request.headers.get("origin")?.startsWith("chrome-extension://")) return NextResponse.json({ error: "No permitido." }, { status: 403 });
  // Secreto propio con las llaves viejas aceptadas en la transición (auditoría de seguridad, 18 nov 2026): `secretosLlaveUso`.
  const usuarioId = leerLlaveUso(llaveDeCabecera(request.headers.get("authorization")), secretosLlaveUso().aceptar);
  if (!usuarioId) return NextResponse.json({ error: "Sin llave." }, { status: 401 });
  const latido = revisarLatidoExterno(await request.json().catch(() => null));
  if (!latido) return NextResponse.json({ error: "Datos no válidos." }, { status: 400 });

  // La extensión entra con su llave, no con la sesión: sus minutos van al espacio principal de la persona.
  if (aislamientoActivo()) {
    const espacio = await getEspacioActual(usuarioId);
    if (!espacio) return NextResponse.json({ error: "Sin llave." }, { status: 401 });
    await fijarEspacioDeLaPeticion(espacio.id);
  }
  const supabase = createServiceClient();
  // Una llave sigue valiendo hasta 7 días: si la cuenta se suspendió en ese tiempo, ya no suma minutos (auditoría de seguridad, 18 nov 2026).
  const { data: perfil, error: errorPerfil } = await supabase.from("perfiles").select("activo").eq("id", usuarioId).maybeSingle();
  if (errorPerfil) return NextResponse.json({ error: "No se pudo guardar." }, { status: 503 });
  if (!perfil?.activo) return NextResponse.json({ error: "Sin llave." }, { status: 401 });
  const ahora = new Date();
  const { error } = await supabase.from("uso_externo_extensiones").upsert({ usuario_id: usuarioId, version: latido.version, visto_en: ahora.toISOString() }, { onConflict: "usuario_id" });
  if (error) return NextResponse.json({ error: "No se pudo guardar." }, { status: 503 });
  if (latido.tipo === "minuto" && enActividadDelSistema(latido.plataforma)) {
    // iComfly y Servientrega: el minuto va con los del sistema (`actividad_minutos`), para que Rendimiento y la Jornada lo cuenten. Lo pone el servidor: nadie anota tiempo pasado.
    const llegada = ahora.toISOString();
    ahora.setUTCSeconds(0, 0);
    const fila = { usuario_id: usuarioId, minuto: ahora.toISOString(), ruta: rutaExterna(latido.plataforma) };
    // De lo más completo a lo más simple: sin las migraciones 1059 (uso y hora exacta) o 0242 (dispositivo), el minuto se guarda igual.
    const intentos: Record<string, unknown>[] = [
      { ...fila, dispositivo: "computadora", uso_hace_seg: usoHaceSegDeExtension(latido.estricto), latido_en: llegada },
      { ...fila, dispositivo: "computadora" },
      fila,
    ];
    let guardado = false;
    for (const f of intentos) {
      const { error: e } = await supabase.from("actividad_minutos").upsert(f, { onConflict: "usuario_id,minuto", ignoreDuplicates: true });
      if (!e) {
        guardado = true;
        break;
      }
    }
    if (!guardado) return NextResponse.json({ error: "No se pudo guardar." }, { status: 503 });
  } else if (latido.tipo === "minuto") {
    ahora.setUTCSeconds(0, 0);
    const { error: e } = await supabase
      .from("uso_externo_minutos")
      .upsert({ usuario_id: usuarioId, minuto: ahora.toISOString(), plataforma: latido.plataforma, seccion: latido.seccion }, { onConflict: "usuario_id,minuto", ignoreDuplicates: true });
    if (e) return NextResponse.json({ error: "No se pudo guardar." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
