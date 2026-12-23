// De dónde salen las claves de las conexiones (Shopify, WhatsApp, Meta, Monday, IA, correo…) en CADA petición. Es el único sitio que lo decide:
//  · Espacio 1 (o los espacios apagados): las variables de Vercel, como siempre.
//  · Otro espacio: SOLO lo que ese espacio guardó en `espacio_conexiones` (cifrado). Lo que no guardó no existe para él: nunca se usa la del Espacio 1 en su lugar.
//  · Sin espacio (nadie con sesión): ninguna.
// Todo lo que use una conexión empieza por `await credenciales()` en vez de `process.env`; `guardia-codigo.test.ts` avisa si algo la lee por fuera. Solo servidor.
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { DE_PLATAFORMA, esDeConexion } from "@/lib/espacios/catalogo-conexiones";
import { espacioRegistrado } from "@/lib/espacios/registro";
import { cifrar, claveDesdeTexto, descifrar } from "@/lib/seguridad/cifrado-tokens";

export type Credenciales = Record<string, string | undefined>;

/** La clave de la plataforma con que se cifra lo guardado (la misma de los tokens de tiendas). */
export const claveDeConexiones = (env: Credenciales = process.env) => claveDesdeTexto(env.INTEGRACIONES_TOKEN_KEY ?? env.QBO_TOKEN_KEY);

/** Lo cifrado lleva dentro de quién es y qué es: una fila copiada a otro espacio, o puesta en otra variable, no sirve. */
export const cifrarConexion = (espacio: string, variable: string, valor: string, clave: Buffer) => cifrar(JSON.stringify([espacio.toLowerCase(), variable, valor]), clave);
export function descifrarConexion(espacio: string, variable: string, cifrado: string, clave: Buffer): string | null {
  const texto = descifrar(cifrado, clave);
  if (texto === null) return null;
  try {
    const [e, v, valor] = JSON.parse(texto) as unknown[];
    return e === espacio.toLowerCase() && v === variable && typeof valor === "string" ? valor : null;
  } catch {
    return null;
  }
}

/** Las variables que ve un espacio que no es el 1: las de la plataforma y, encima, las suyas. */
export function armarCredenciales(propias: Record<string, string>, env: Credenciales = process.env): Credenciales {
  const r: Credenciales = {};
  for (const v of DE_PLATAFORMA) if (env[v] !== undefined) r[v] = env[v];
  for (const [v, valor] of Object.entries(propias)) if (esDeConexion(v)) r[v] = valor;
  // Quien no dijo con qué nombre salen sus correos: su propia cuenta, nunca el nombre de la empresa del Espacio 1.
  if (r.SMTP_USER && !r.SMTP_FROM) r.SMTP_FROM = r.SMTP_USER;
  return r;
}

/** Lo guardado se recuerda poco: una clave cambiada o quitada deja de usarse en menos de medio minuto en todos los servidores (en el que la cambió, al momento). */
const DURA_MS = 20_000;
const recordadas = new Map<string, { hasta: number; valor: Promise<Record<string, string>> }>();
export const olvidarCredenciales = (espacio: string) => void recordadas.delete(espacio);

async function leerPropias(espacio: string): Promise<Record<string, string>> {
  const clave = claveDeConexiones();
  if (!clave) return {};
  const { createServiceClientGlobal } = await import("@/lib/supabase/server");
  const db = createServiceClientGlobal();
  const [filas, activo] = await Promise.all([
    db.from("espacio_conexiones").select("variable, valor_cifrado").eq("workspace_id", espacio),
    db.from("workspaces").select("id").eq("id", espacio).eq("activo", true).maybeSingle(),
  ]);
  // Sin la migración 1209, o si la base no contesta: sin conexiones (nunca las de otro).
  if (filas.error || activo.error || !activo.data) return {};
  const r: Record<string, string> = {};
  for (const f of (filas.data ?? []) as { variable: string; valor_cifrado: string }[]) {
    const valor = descifrarConexion(espacio, f.variable, f.valor_cifrado, clave);
    if (valor !== null) r[f.variable] = valor;
  }
  return r;
}

/** Las conexiones guardadas de un espacio que no es el 1, descifradas. Nunca salen del servidor. */
export function conexionesDe(espacio: string): Promise<Record<string, string>> {
  const ya = recordadas.get(espacio);
  if (ya && ya.hasta > Date.now()) return ya.valor;
  const valor = leerPropias(espacio).catch(() => {
    recordadas.delete(espacio);
    return {};
  });
  recordadas.set(espacio, { hasta: Date.now() + DURA_MS, valor });
  return valor;
}

export async function credencialesDe(espacio: string | null): Promise<Credenciales> {
  if (!aislamientoActivo() || espacio === ESPACIO_1_ID) return process.env;
  return armarCredenciales(espacio ? await conexionesDe(espacio) : {});
}

/** Las variables con las que se conecta el espacio de esta petición. */
export async function credenciales(): Promise<Credenciales> {
  return aislamientoActivo() ? credencialesDe(await espacioRegistrado()) : process.env;
}

/** ¿Son las de la empresa del Espacio 1? (para los valores que el código trae puestos de ella). */
export const sonLasDelPrincipal = (env: Credenciales) => env === process.env;

/** De qué espacio (que no sea el 1) es una tienda o un número, para los avisos que llegan de afuera. */
export async function espacioDeRuta(ruta: string): Promise<string | null> {
  const { createServiceClientGlobal } = await import("@/lib/supabase/server");
  const { data } = await createServiceClientGlobal().from("espacio_conexiones").select("workspace_id").eq("ruta", ruta).maybeSingle();
  return (data?.workspace_id as string | undefined) ?? null;
}
