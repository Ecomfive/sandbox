// Quién sabe el espacio de la petición. Vive aparte (sin importar nada de Next) para que `cache-ttl.ts`, que también entra en componentes del navegador, no arrastre código del
// servidor: `src/lib/supabase/server.ts` lo registra al cargarse en el servidor; en el navegador nunca se registra y el espacio es «ninguno».
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { compartido } from "@/lib/espacios/global";

export function registrarResolverDeEspacio(fn: () => Promise<string | null>): void {
  compartido.resolver = fn;
}

export async function espacioRegistrado(): Promise<string | null> {
  return compartido.resolver ? compartido.resolver() : null;
}

/**
 * Lo que va delante de la clave de TODO lo que se guarda en la memoria del servidor (la comparten las personas de todos los espacios): así un espacio nunca recibe lo que
 * calculó otro. Con los espacios apagados es "" y la clave queda como siempre.
 */
export async function prefijoDelEspacio(): Promise<string> {
  if (process.env.MULTIESPACIO_ACTIVO !== "1") return "";
  return `${(await espacioRegistrado()) ?? "ninguno"}|`;
}

/** Si lo que se está viendo es el Espacio 1. Con los espacios apagados, siempre. */
export async function esEspacioPrincipal(): Promise<boolean> {
  return !aislamientoActivo() || (await espacioRegistrado()) === ESPACIO_1_ID;
}
