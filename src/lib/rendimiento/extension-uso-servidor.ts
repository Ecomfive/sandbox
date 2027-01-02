// Quién tiene que tener la extensión «Ecomfive · Uso» y si la tiene al día (2 ene 2027). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ROL_ASESOR } from "@/lib/jornada/automaticos";
import { versionAlDia } from "./uso-externo";

/**
 * Lo que se le avisa a una persona sobre la extensión: `"sin"` (no ha avisado ninguna versión), `"vieja"` (la que tiene no es la de ahora) o `null` (está al día o no le toca).
 * Le toca a las asesoras de tienda: el rol «Asesora de tienda» o quien está en la Jornada de asesores y abre Pedidos de tienda. Nunca lanza: si no se puede leer, no avisa.
 */
export async function avisoExtensionUso(supabase: SupabaseClient, usuario: { id: string; rolNombre: string | null; modulos: string[] }): Promise<"sin" | "vieja" | null> {
  return (await estadoExtensionesEquipo(supabase, usuario)).uso;
}

/**
 * Lo mismo, y además si a esta persona le toca tener también la extensión «Ecomfive · Dropi» (`asesora`: las mismas asesoras; esa la detecta el navegador y se avisa desde `AvisoExtensionDropi`).
 */
export async function estadoExtensionesEquipo(
  supabase: SupabaseClient,
  usuario: { id: string; rolNombre: string | null; modulos: string[] },
): Promise<{ uso: "sin" | "vieja" | null; asesora: boolean }> {
  try {
    const esAsesora = (usuario.rolNombre ?? "").trim().toLowerCase() === ROL_ASESOR.toLowerCase();
    if (!esAsesora) {
      if (!usuario.modulos.includes("tienda-pedidos")) return { uso: null, asesora: false };
      const { data } = await supabase.from("jornada_asesores").select("usuario_id").eq("usuario_id", usuario.id).maybeSingle();
      if (!data) return { uso: null, asesora: false };
    }
    const { data, error } = await supabase.from("uso_externo_extensiones").select("version").eq("usuario_id", usuario.id).maybeSingle();
    if (error) return { uso: null, asesora: true };
    if (!data) return { uso: "sin", asesora: true };
    return { uso: versionAlDia(data.version as string | null) ? null : "vieja", asesora: true };
  } catch {
    return { uso: null, asesora: false };
  }
}
