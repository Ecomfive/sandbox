// Las conexiones con otras plataformas (Shopify, WhatsApp, Meta, Monday, Effi, Dropi, QuickBooks, IA…) usan claves que hoy viven en Vercel y son del Espacio 1. Un espacio
// nuevo nace sin conexiones: desde él, ninguna petición con una de esas claves puede salir, o traería (o escribiría) datos de la empresa del Espacio 1.
// Se revisa en un solo sitio, el `fetch` del servidor, y así vale para todo lo que ya existe y lo que se agregue. Cuando una conexión tenga su clave por espacio, se abre aquí.
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { compartido } from "@/lib/espacios/global";

/** Servicios que solo se usan con una clave nuestra: se frenan aunque la clave no se reconozca en la petición. */
const SERVICIOS = [
  "myshopify.com", "graph.facebook.com", "graph.instagram.com", "360dialog.io", "monday.com", "effi.com.co", "effisystems.com", "intuit.com", "zadarma.com",
  "chatmaid.net", "chatmaid.com", "icomfly.com", "resend.com", "anthropic.com", "openai.com", "generativelanguage.googleapis.com", "gmail.googleapis.com", "oauth2.googleapis.com", "giphy.com",
];
const CABECERAS_CON_CLAVE = /^(authorization|cookie|.*(api-?key|access-token|auth-token|secret).*)$/i;
const PARAMETROS_CON_CLAVE = /^(access_token|api_?key|key|token|client_secret)$/i;

export const SIN_CONEXION = "Este espacio todavía no tiene conectada esa plataforma.";

/** ¿Esta petición sale con una clave de la empresa? Los archivos y páginas públicas (fotos, videos) no llevan clave y pasan. */
export function llevaClave(url: URL, cabeceras: Headers): boolean {
  const host = url.hostname.toLowerCase();
  if (SERVICIOS.some((s) => host === s || host.endsWith(`.${s}`))) return true;
  if ([...cabeceras.keys()].some((k) => CABECERAS_CON_CLAVE.test(k))) return true;
  return [...url.searchParams.keys()].some((k) => PARAMETROS_CON_CLAVE.test(k));
}

export async function permitirSalida(url: URL, cabeceras: Headers, resolver: () => Promise<string | null>, propios: readonly string[]): Promise<boolean> {
  if (propios.includes(url.origin) || !/^https?:$/.test(url.protocol) || !llevaClave(url, cabeceras)) return true;
  return (await resolver()) === ESPACIO_1_ID;
}

/** Para lo que no sale por `fetch` (el correo por SMTP). */
export async function exigirConexionesDelEspacio(): Promise<void> {
  if (aislamientoActivo() && (await (compartido.resolver?.() ?? null)) !== ESPACIO_1_ID) throw new Error(SIN_CONEXION);
}

/** Pone la guardia en el `fetch` del servidor, una sola vez. Con los espacios apagados no hace nada. */
export function instalarGuardiaExterna(): void {
  if (!aislamientoActivo() || compartido.fetchOriginal || typeof window !== "undefined") return;
  const original = globalThis.fetch;
  compartido.fetchOriginal = original;
  const propios = [process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : ""].filter(Boolean);
  const guardado = async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // Next se llama a sí mismo (con la cookie de la persona) para pasar una acción a otra parte de la app o para la página a la que redirige: no sale a ningún servicio.
    if ((init as { next?: { internal?: unknown } } | undefined)?.next?.internal === 1) return original(entrada, init);
    let url: URL | null = null;
    try {
      url = new URL(typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url);
    } catch {
      // Dirección relativa o rara: que conteste el `fetch` de siempre.
    }
    if (url) {
      const cabeceras = new Headers(init?.headers ?? (entrada instanceof Request ? entrada.headers : undefined));
      if (!(await permitirSalida(url, cabeceras, async () => compartido.resolver?.() ?? null, propios))) throw new Error(SIN_CONEXION);
    }
    return original(entrada, init);
  };
  globalThis.fetch = Object.assign(guardado, original) as typeof fetch;
}
