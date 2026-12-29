/**
 * Cliente de la API de Lilibot (`https://panel.lilibot.co/api`, 29 dic 2026), el chat de la tienda Oferta VE (iComfly no existe en Venezuela). Documentación: panel.lilibot.co/api/swagger.
 *
 * - Entra con la cabecera `X-ACCESS-TOKEN: <LILIBOT_API_TOKEN>` (token de la cuenta del bot, en Ajustes › Integraciones › API). Vive solo en el servidor (variable de Vercel, nunca `NEXT_PUBLIC_`)
 *   y no se escribe en ningún registro.
 * - Lee (GET) y, solo para la prueba de escritura, cambia un campo de bot (POST con `value` como formulario): la API no tiene lectura de conversaciones ni mensajes, y los campos de bot se leen y escriben de a uno por su número.
 */

import { credenciales } from "@/lib/espacios/credenciales";
import type { TasaDeHoy } from "@/lib/moneda/bcv";
import { bloqueConTasa, cuantosEncajan, montosDeBloque, TASA_BASE_SUPUESTA } from "./precios";
import { CAMPOS_PRODUCTO_LILIBOT, nombreDeCampoLilibot, precioDeCampoLilibot } from "./productos";

export const LILIBOT_API = "https://panel.lilibot.co/api";

export type RespuestaLilibot = { ok: true; cuerpo: unknown } | { ok: false; status: number; error: string };

export function mensajeErrorLilibot(status: number): string {
  if (status === 401 || status === 403) return "Lilibot no aceptó el token: es inválido o se regeneró. Se crea en Lilibot › Ajustes › Integraciones › API.";
  if (status === 404) return "Lilibot no encontró lo pedido (la dirección o el número del campo cambió).";
  if (status === 429) return "Lilibot limitó las consultas. Prueba de nuevo en un minuto.";
  if (status >= 500) return `Lilibot no respondió bien (error ${status}). Prueba más tarde.`;
  return `Lilibot respondió con el error ${status}.`;
}

export async function tokenLilibot(): Promise<string | null> {
  const k = (await credenciales()).LILIBOT_API_TOKEN?.trim();
  return k ? k : null;
}

/** Una consulta de solo lectura (`GET`). La ruta empieza con «/», por ejemplo «/accounts/me». */
export async function consultarLilibot(ruta: string): Promise<RespuestaLilibot> {
  const token = await tokenLilibot();
  if (!token) return { ok: false, status: 0, error: "Falta el token de Lilibot (variable LILIBOT_API_TOKEN en Vercel)." };
  let res: Response;
  try {
    res = await fetch(`${LILIBOT_API}${ruta}`, { method: "GET", headers: { "X-ACCESS-TOKEN": token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    return { ok: false, status: 0, error: "No se pudo llegar a Lilibot (sin respuesta o tardó más de 20 s)." };
  }
  const crudo = await res.text().catch(() => "");
  let cuerpo: unknown = null;
  try {
    cuerpo = JSON.parse(crudo);
  } catch {
    cuerpo = null;
  }
  if (!res.ok) return { ok: false, status: res.status, error: mensajeErrorLilibot(res.status) };
  if (cuerpo === null) return { ok: false, status: res.status, error: `Lilibot no mandó JSON (empieza con «${crudo.slice(0, 60).replace(/\s+/g, " ")}»).` };
  return { ok: true, cuerpo };
}

/** El texto de un campo de bot sin importar cómo lo envuelva Lilibot (`{ data: { value } }`, `{ value }`, `{ data: "texto" }`…). Null si no se reconoce. */
export function valorDeCampoBot(cuerpo: unknown): string | null {
  const mirar = (x: unknown, nivel: number): string | null => {
    if (typeof x === "string") return x;
    if (!x || typeof x !== "object" || nivel > 3) return null;
    const o = x as Record<string, unknown>;
    for (const k of ["value", "valor", "data", "field", "bot_field"]) if (k in o) { const r = mirar(o[k], nivel + 1); if (r !== null) return r; }
    return null;
  };
  return mirar(cuerpo, 0);
}

export interface FilaProductoLilibot {
  numero: number;
  campo: number;
  nombre: string | null;
  precio: string | null;
  /** El bloque del precio con su promoción, tal como está escrito. */
  bloque: string | null;
  /** El mismo bloque con los montos puestos a la tasa del BCV de hoy (solo se calcula, no se escribe) y su primer monto. */
  nuevoBloque?: string | null;
  nuevoPrecio?: string | null;
  /** Si todos los montos del bloque quedan en «x,99 dólares» con la tasa supuesta: si no, el cálculo es aproximado. */
  encaja?: boolean;
  error?: string;
}

export interface ResumenConexionLilibot {
  /** Los nombres de los datos de la cuenta que mandó Lilibot (nunca sus valores). */
  cuenta: string[];
  productos: FilaProductoLilibot[];
  /** La tasa del BCV con la que se calcularon los precios nuevos (null si no se consiguió) y la tasa con la que se supone que se escribieron los de hoy. */
  tasa: { usd: number; fechaValor: string; origen: "guardada" | "pagina" | "manual" } | null;
  /** Por qué no se consiguió la tasa, si no se consiguió. */
  tasaError?: string;
  tasaBase: number;
  /** Cuántos montos de los 24 campos quedan en «x,99 dólares» con la tasa supuesta, de cuántos hay. */
  encajan: { n: number; de: number };
}

/** «Probar conexión con Lilibot»: la cuenta y los 24 «Producto NN» (en tandas de 6), solo lectura. */
export async function probarConexionLilibot(tasaHoy: TasaDeHoy | null = null, tasaError?: string): Promise<{ ok: true; resumen: ResumenConexionLilibot } | { ok: false; error: string }> {
  const yo = await consultarLilibot("/accounts/me");
  if (!yo.ok) return { ok: false, error: yo.error };
  const cuenta = yo.cuerpo && typeof yo.cuerpo === "object" ? Object.keys((yo.cuerpo as Record<string, unknown>).data && typeof (yo.cuerpo as Record<string, unknown>).data === "object" ? ((yo.cuerpo as Record<string, unknown>).data as object) : (yo.cuerpo as object)).slice(0, 20) : [];

  const entradas = Object.entries(CAMPOS_PRODUCTO_LILIBOT).map(([n, id]) => ({ numero: Number(n), campo: id }));
  const productos: FilaProductoLilibot[] = [];
  for (let i = 0; i < entradas.length; i += 6) {
    const tanda = await Promise.all(
      entradas.slice(i, i + 6).map(async (e): Promise<FilaProductoLilibot> => {
        const r = await consultarLilibot(`/accounts/bot_fields/${e.campo}`);
        if (!r.ok) return { ...e, nombre: null, precio: null, bloque: null, error: r.error };
        const texto = valorDeCampoBot(r.cuerpo);
        if (texto === null) return { ...e, nombre: null, precio: null, bloque: null, error: "Lilibot respondió, pero no se reconoce dónde viene el texto del campo." };
        const p = precioDeCampoLilibot(texto);
        return { ...e, nombre: nombreDeCampoLilibot(texto), precio: p?.precio ?? null, bloque: p?.bloque ?? null };
      }),
    );
    productos.push(...tanda);
  }
  const montos = productos.flatMap((p) => (p.bloque ? montosDeBloque(p.bloque) : []));
  if (tasaHoy) {
    for (const p of productos) {
      if (!p.bloque) continue;
      const n = bloqueConTasa(p.bloque, TASA_BASE_SUPUESTA, tasaHoy.tasa.usd);
      p.nuevoBloque = n.bloque;
      p.nuevoPrecio = n.precio;
      p.encaja = n.encaja;
    }
  }
  return {
    ok: true,
    resumen: {
      cuenta,
      productos,
      tasa: tasaHoy ? { usd: tasaHoy.tasa.usd, fechaValor: tasaHoy.tasa.fechaValor, origen: tasaHoy.origen } : null,
      tasaError: tasaHoy ? undefined : tasaError,
      tasaBase: TASA_BASE_SUPUESTA,
      encajan: { n: cuantosEncajan(montos, TASA_BASE_SUPUESTA), de: montos.length },
    },
  };
}

/** Cambia el texto de un campo de bot (`POST /accounts/bot_fields/{id}`, el valor va como formulario). Lilibot responde `{ success: true }`. */
export async function escribirCampoBotLilibot(id: number, valor: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const token = await tokenLilibot();
  if (!token) return { ok: false, error: "Falta el token de Lilibot (variable LILIBOT_API_TOKEN en Vercel)." };
  let res: Response;
  try {
    res = await fetch(`${LILIBOT_API}/accounts/bot_fields/${id}`, {
      method: "POST",
      headers: { "X-ACCESS-TOKEN": token, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ value: valor }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, error: "No se pudo llegar a Lilibot (sin respuesta o tardó más de 20 s)." };
  }
  if (!res.ok) return { ok: false, error: mensajeErrorLilibot(res.status) };
  const cuerpo = (await res.json().catch(() => null)) as { success?: boolean } | null;
  return cuerpo?.success === false ? { ok: false, error: "Lilibot respondió, pero no aceptó el cambio." } : { ok: true };
}

/** El campo que se usa para la prueba de escritura: «Producto 09» (Bandas de resistencia, sin producto activo en la tienda). */
export const CAMPO_DE_PRUEBA_LILIBOT = { numero: 9, id: CAMPOS_PRODUCTO_LILIBOT[9] } as const;

export interface PasoEscritura {
  paso: string;
  ok: boolean;
  detalle?: string;
}

export interface ResultadoEscrituraLilibot {
  /** La prueba entera salió bien: el cambio se vio y el campo quedó como estaba. */
  ok: boolean;
  /** El campo volvió a su texto original (se comprobó leyéndolo otra vez). */
  restaurado: boolean;
  /** Lilibot mostró el cambio al leerlo de nuevo. */
  cambioVisible: boolean;
  pasos: PasoEscritura[];
}

const sinRetornos = (s: string) => s.replace(/\r\n/g, "\n");

/**
 * Prueba que se puede escribir en Lilibot sin cambiar nada de verdad: lee el «Producto 09», le agrega « .» al final, lo vuelve a leer para ver el cambio y lo devuelve a su texto original (y lo comprueba
 * leyéndolo otra vez). Si el cambio no se pudo hacer o no se vio, igual intenta devolverlo. Ese campo es de un producto que no está activo en la tienda.
 */
export async function probarEscrituraLilibot(): Promise<ResultadoEscrituraLilibot | { error: string }> {
  const { id, numero } = CAMPO_DE_PRUEBA_LILIBOT;
  const pasos: PasoEscritura[] = [];
  const leer = async () => {
    const r = await consultarLilibot(`/accounts/bot_fields/${id}`);
    return r.ok ? valorDeCampoBot(r.cuerpo) : null;
  };

  const original = await leer();
  if (original === null) return { error: "No se pudo leer el campo de prueba: no se cambió nada." };
  pasos.push({ paso: `Leer el Producto ${String(numero).padStart(2, "0")}`, ok: true, detalle: `${original.length} letras` });

  const marca = `${original} .`;
  const escritura = await escribirCampoBotLilibot(id, marca);
  pasos.push({ paso: "Agregarle « .» al final", ok: escritura.ok, detalle: escritura.ok ? undefined : escritura.error });
  const vista = escritura.ok ? await leer() : null;
  const cambioVisible = vista !== null && sinRetornos(vista) === sinRetornos(marca);
  if (escritura.ok) pasos.push({ paso: "Leerlo otra vez para ver el cambio", ok: cambioVisible, detalle: cambioVisible ? undefined : "Lilibot no mostró el cambio tal como se mandó." });

  // Siempre se intenta devolver, aunque el cambio no se haya visto.
  const devuelto = await escribirCampoBotLilibot(id, original);
  const final = devuelto.ok ? await leer() : null;
  const restaurado = final !== null && sinRetornos(final) === sinRetornos(original);
  pasos.push({ paso: "Devolverlo a su texto original y comprobarlo", ok: restaurado, detalle: restaurado ? undefined : devuelto.ok ? "Al leerlo otra vez no quedó igual al original." : devuelto.error });
  if (!restaurado) console.error("[lilibot] el campo de prueba no volvió a su texto original", id, JSON.stringify(original));

  return { ok: cambioVisible && restaurado, restaurado, cambioVisible, pasos };
}
