// Las claves de Vercel (Shopify, WhatsApp, Meta, Monday, Effi, IA…) son de la empresa del Espacio 1. Un espacio nuevo nace sin conexiones y después pone las suyas
// (`credenciales.ts`): desde él solo sale lo que lleva SUS claves; una del Espacio 1 no sale nunca, o traería (o escribiría) datos de esa empresa.
// Es la segunda cerradura (la primera es que `credenciales()` no se las da) y está en un solo sitio, el `fetch` del servidor: vale para lo que ya existe y lo que se agregue.
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { esDeConexion } from "@/lib/espacios/catalogo-conexiones";
import { conexionesDe, type Credenciales } from "@/lib/espacios/credenciales";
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

/** Los accesos que cada espacio consigue entrando con su cuenta (o el token de su tienda) y guarda en su propia tabla: no hay una clave fija que buscar en la petición. */
const CON_CUENTA = ["intuit.com", "gmail.googleapis.com", "oauth2.googleapis.com", "icomfly.com"];
const es = (host: string, dominios: readonly string[]) => dominios.some((s) => host === s || host.endsWith(`.${s}`));

/** Los nombres de variable cuyo valor es un secreto (no un dominio, un correo ni un número). */
const ES_SECRETO = /(KEY|TOKEN|SECRET|PASS|CLAVE|CLIENT_ID|TIENDAS)(_\d+)?$/;
const secretos = (env: Credenciales): string[] =>
  Object.entries(env).flatMap(([n, v]) => {
    const t = (v ?? "").trim();
    if (!esDeConexion(n) || !ES_SECRETO.test(n) || t.length < 12) return [];
    // La lista de tiendas de Vercel es un JSON: cuenta cada token que lleva.
    return n === "SHOPIFY_TIENDAS" ? (t.match(/shp[a-z]{2}_[A-Za-z0-9]{12,}/g) ?? []) : [t];
  });

/** Todo lo que se puede leer de la petición (dirección, cabeceras y cuerpo de texto), también con los valores sin codificar. */
function textoDeLaPeticion(url: URL, cabeceras: Headers, cuerpo: unknown): string {
  const partes = [url.href, ...[...url.searchParams.values()], ...[...cabeceras.values()]];
  const basica = /^basic (.+)$/i.exec(cabeceras.get("authorization") ?? "");
  if (basica) partes.push(Buffer.from(basica[1], "base64").toString("utf8"));
  if (cuerpo instanceof URLSearchParams) partes.push(...cuerpo.values());
  else if (typeof cuerpo === "string") {
    partes.push(cuerpo);
    if (/^[\w.%+*-]+=/.test(cuerpo)) partes.push(...new URLSearchParams(cuerpo).values());
  }
  return partes.join("\n");
}

/**
 * Desde un espacio que no es el 1 solo sale lo que lleva SUS claves: (1) nunca una del Espacio 1; (2) a un servicio de clave fija, tiene que ir una de las suyas; (3) a una
 * tienda de Shopify, que no sea de otro; (4) lo que se conecta entrando con la cuenta usa el acceso que ese espacio guardó en su tabla. Cualquier otro destino con clave, no.
 */
function saleConLoSuyo(url: URL, texto: string, propias: Record<string, string>, tiendaAjena: (dominio: string) => Promise<boolean>): boolean | Promise<boolean> {
  const mias = secretos(propias);
  // Si las dos empresas usan la misma clave porque este espacio también la escribió, es suya.
  if (secretos(process.env).some((s) => !mias.includes(s) && texto.includes(s))) return false;
  const host = url.hostname.toLowerCase();
  if (es(host, ["myshopify.com"])) return Object.entries(propias).some(([n, v]) => /^SHOPIFY_(.+_DOMINIO|TIENDA)$/.test(n) && v === host) || tiendaAjena(host).then((si) => !si);
  if (es(host, CON_CUENTA)) return true;
  return mias.some((s) => texto.includes(s));
}

/** ¿Ese dominio de Shopify es del Espacio 1 o de otro espacio? */
export async function tiendaDeOtroEspacio(dominio: string, espacio: string): Promise<boolean> {
  const corto = dominio.replace(/\.myshopify\.com$/, "");
  const nombra = (v: string) => (v.toLowerCase().match(/[a-z0-9][a-z0-9.-]*/g) ?? []).some((t) => t === dominio || t === corto);
  if (Object.entries(process.env).some(([n, v]) => /^SHOPIFY_(.+_DOMINIO|TIENDAS?)$/.test(n) && nombra(v ?? ""))) return true;
  const { createServiceClientGlobal } = await import("@/lib/supabase/server");
  const db = createServiceClientGlobal();
  const r = await Promise.all([
    db.from("espacio_conexiones").select("id").eq("ruta", `shopify:${dominio}`).neq("workspace_id", espacio).limit(1),
    db.from("ven_tiendas_conexion").select("unidad_id").eq("dominio", dominio).neq("workspace_id", espacio).limit(1),
    db.from("tiendas").select("id").eq("dominio", dominio).neq("workspace_id", espacio).limit(1),
  ]);
  return r.some((x) => x.error || (x.data ?? []).length > 0);
}

export interface Salida {
  resolver: () => Promise<string | null>;
  /** Nuestra propia base. */
  propios: readonly string[];
  cuerpo?: unknown;
  /** Las claves que guardó ese espacio, y de quién es una tienda (se cambian en las pruebas). */
  conexiones?: (espacio: string) => Promise<Record<string, string>>;
  tiendaAjena?: (dominio: string, espacio: string) => Promise<boolean>;
}

export async function permitirSalida(url: URL, cabeceras: Headers, { resolver, propios, cuerpo, conexiones = conexionesDe, tiendaAjena = tiendaDeOtroEspacio }: Salida): Promise<boolean> {
  if (propios.includes(url.origin) || !/^https?:$/.test(url.protocol)) return true;
  const llega = llevaClave(url, cabeceras);
  // Aunque el destino parezca público: si dentro va una clave de la empresa, cuenta.
  const texto = textoDeLaPeticion(url, cabeceras, cuerpo);
  if (!llega && !secretos(process.env).some((s) => texto.includes(s))) return true;
  const espacio = await resolver();
  if (espacio === ESPACIO_1_ID) return true;
  return espacio ? saleConLoSuyo(url, texto, await conexiones(espacio), (d) => tiendaAjena(d, espacio)) : false;
}

/** Para lo que no sale por `fetch` (el correo por SMTP): un espacio nuevo solo manda desde la cuenta que él mismo puso. */
export async function exigirConexionesDelEspacio(usuario: string, clave: string): Promise<void> {
  if (!aislamientoActivo()) return;
  const espacio = await (compartido.resolver?.() ?? null);
  if (espacio === ESPACIO_1_ID) return;
  const suyas = espacio ? await conexionesDe(espacio) : {};
  if (suyas.SMTP_USER !== usuario || suyas.SMTP_PASS?.replace(/\s+/g, "") !== clave) throw new Error(SIN_CONEXION);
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
      if (!(await permitirSalida(url, cabeceras, { resolver: async () => compartido.resolver?.() ?? null, propios, cuerpo: init?.body }))) throw new Error(SIN_CONEXION);
    }
    return original(entrada, init);
  };
  globalThis.fetch = Object.assign(guardado, original) as typeof fetch;
}
