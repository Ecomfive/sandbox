// Lo ÚNICO del sistema que escribe en Meta Ads (24 dic 2026, pedido de Hernán). Solo CREA, y siempre EN PAUSA: el estado lo pone esta función por encima de lo que le
// pasen, y no hay ninguna que active, cambie ni borre. Usa su propia clave (`META_ADS_ESCRITURA_TOKEN`, con `ads_management`), distinta de la de lectura: sin ella, crear
// queda apagado. Solo la empresa principal: la cuenta donde se crea es suya. Solo servidor.

import { credenciales, sonLasDelPrincipal } from "@/lib/espacios/credenciales";
import { VERSION_API } from "./api";

export const tokenDeEscritura = async (): Promise<string | null> => {
  const env = await credenciales();
  return sonLasDelPrincipal(env) ? env.META_ADS_ESCRITURA_TOKEN?.trim() || null : null;
};

export type TipoMeta = "campaigns" | "adsets" | "ads" | "adcreatives" | "advideos";
/** Lo que se puede encender o apagar. Un video o un creativo no gasta ni tiene ese estado. */
const CON_ESTADO: readonly TipoMeta[] = ["campaigns", "adsets", "ads"];

export function cuerpoDeCreacion(tipo: TipoMeta, datos: Record<string, unknown>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(datos)) if (v !== undefined && v !== null) r[k] = typeof v === "string" ? v : JSON.stringify(v);
  delete r.status;
  if (CON_ESTADO.includes(tipo)) r.status = "PAUSED";
  return r;
}

export function errorAlCrear(estado: number, cuerpo: unknown): string {
  const e = ((cuerpo as { error?: Record<string, unknown> } | null)?.error ?? {}) as Record<string, unknown>;
  const codigo = Number(e.code);
  if (codigo === 190 || estado === 401) return "La clave de escritura de Meta venció o se revocó: hay que generar otra.";
  if ([4, 17, 32, 613, 80000, 80004].includes(codigo)) return "Meta pidió esperar (demasiadas peticiones). Espera unos minutos y pulsa «Continuar».";
  const detalle = [e.error_user_title, e.error_user_msg].filter((x) => typeof x === "string" && x).join(": ") || (typeof e.message === "string" ? e.message : "");
  if (codigo === 10 || codigo === 3 || (codigo >= 200 && codigo < 300)) return `A la clave de escritura le falta permiso en Meta (ads_management, la cuenta, la página o el píxel).${detalle ? ` Meta dice: ${detalle.slice(0, 250)}` : ""}`;
  return detalle ? `Meta respondió: ${detalle.slice(0, 350)}` : `Meta respondió con el error ${estado}.`;
}

/** Crea una pieza y devuelve su id. Nunca reintenta sola: si Meta no contestó, la pieza pudo haberse creado (quien llama la busca antes de repetir). */
export async function crearEnMeta(act: string, tipo: TipoMeta, datos: Record<string, unknown>, token: string): Promise<{ id: string; error?: undefined } | { error: string; id?: undefined }> {
  if (!/^act_\d{5,25}$/.test(act)) return { error: "La cuenta publicitaria no es válida." };
  try {
    const r = await fetch(`https://graph.facebook.com/${VERSION_API}/${act}/${tipo}`, {
      method: "POST",
      body: new URLSearchParams({ ...cuerpoDeCreacion(tipo, datos), access_token: token }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(45_000),
    });
    const cuerpo: unknown = await r.json().catch(() => null);
    const id = String((cuerpo as { id?: unknown } | null)?.id ?? "");
    return r.ok && /^\d{5,25}$/.test(id) ? { id } : { error: errorAlCrear(r.status, cuerpo) };
  } catch {
    return { error: "Meta no contestó a tiempo. Pulsa «Continuar»: se revisa lo que alcanzó a crearse antes de seguir." };
  }
}
