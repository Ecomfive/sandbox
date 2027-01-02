// Tasa del dólar del Banco Central de Venezuela (BCV) (28 dic 2026, pedido de Jhokser: los precios de Oferta VE van en dólares pero se muestran en bolívares a la tasa del BCV, y esa tasa cambia).
// El BCV publica una tasa por día hábil, con su «fecha valor» (la tarde anterior ya publica la del día siguiente). Se lee de su página pública y se guarda en `ven_config`
// (`bcv_tasa|AAAA-MM-DD`, una fila por fecha valor). La tasa que rige hoy es la de la fecha valor más reciente que no pase de hoy. Lectura y cuentas puras, con su prueba.

import type { SupabaseClient } from "@supabase/supabase-js";
import { descargarConDetalle } from "@/lib/seguridad/url-externa";

export const URL_BCV = "https://www.bcv.org.ve/";
const PREFIJO = "bcv_tasa|";

export interface TasaBcv {
  /** Bolívares por 1 dólar. */
  usd: number;
  /** Bolívares por 1 euro, si la página lo trae. */
  euro: number | null;
  /** AAAA-MM-DD: desde cuándo rige. */
  fechaValor: string;
}

/** «949,22260000» → 949.2226 (la coma es el decimal y el punto, de miles). */
export function numeroBcv(texto: string): number | null {
  const t = String(texto).trim().replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const montoDe = (html: string, id: string): number | null => {
  const i = html.indexOf(`id="${id}"`);
  if (i < 0) return null;
  const m = /<strong[^>]*>\s*([\d.,]+)\s*<\/strong>/.exec(html.slice(i, i + 1500));
  return m ? numeroBcv(m[1]) : null;
};

/** La tasa del dólar (y la del euro) y su fecha valor, sacadas de la página del BCV. Null si la página cambió y no se reconoce. */
export function leerBcv(html: string): TasaBcv | null {
  const usd = montoDe(html, "dolar");
  const fecha = /Fecha\s+Valor:[\s\S]{0,400}?content="(\d{4}-\d{2}-\d{2})T/i.exec(html)?.[1];
  if (!usd || !fecha) return null;
  return { usd, euro: montoDe(html, "euro"), fechaValor: fecha };
}

export interface TasaGuardada extends TasaBcv {
  leidoEn: string;
}

/** La tasa que rige en `hoy` (AAAA-MM-DD): la de la fecha valor más reciente que no pase de hoy, y la próxima ya publicada (si la hay). */
export function tasaVigente(tasas: TasaBcv[], hoy: string): { vigente: TasaBcv | null; proxima: TasaBcv | null } {
  const orden = [...tasas].sort((a, b) => b.fechaValor.localeCompare(a.fechaValor));
  const vigente = orden.find((t) => t.fechaValor <= hoy) ?? null;
  const proxima = [...orden].reverse().find((t) => t.fechaValor > hoy) ?? null;
  return { vigente, proxima };
}

/** Un cambio tan grande de un día para otro es casi seguro un error de lectura (el bolívar se mueve poco por día): no se guarda solo. */
export const CAMBIO_MAXIMO = 0.3;
export const cambioSospechoso = (anterior: number | null, nueva: number): boolean => anterior !== null && Math.abs(nueva - anterior) / anterior > CAMBIO_MAXIMO;

/** Un precio en dólares pasado a bolívares con la tasa (2 decimales). */
export const aBolivares = (usd: number, tasa: number): number => Math.round(usd * tasa * 100) / 100;

/** «33.589,00 bs»: así se escriben los precios de la tienda. */
export const formatoBolivares = (monto: number): string => `${new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(monto)} bs`;

/** Las tasas guardadas (las más recientes). Sin la tabla o con un error, ninguna. */
export async function tasasGuardadas(supabase: SupabaseClient, limite = 10): Promise<TasaGuardada[]> {
  const { data } = await supabase.from("ven_config").select("clave, valor").like("clave", `${PREFIJO}%`).order("clave", { ascending: false }).limit(limite);
  const filas: TasaGuardada[] = [];
  for (const f of data ?? []) {
    const v = f.valor as { usd?: number; euro?: number | null; leidoEn?: string } | null;
    if (v && Number.isFinite(v.usd) && Number(v.usd) > 0) filas.push({ usd: Number(v.usd), euro: v.euro ?? null, leidoEn: v.leidoEn ?? "", fechaValor: String(f.clave).slice(PREFIJO.length) });
  }
  return filas;
}

export interface TasaDeHoy {
  tasa: TasaBcv;
  /** «guardada»: la que guarda el cron en `ven_config`; «pagina»: leída ahora de la página del BCV porque no había ninguna vigente (no se guarda); «manual»: la que escribió una persona (no se guarda). */
  origen: "guardada" | "pagina" | "manual";
}

/** Una tasa escrita a mano solo sirve si es un número razonable de bolívares por dólar (el dólar del BCV anda cerca de 950). */
export const tasaManualValida = (n: number): boolean => Number.isFinite(n) && n >= 10 && n <= 100_000;

/** Por qué falló una lectura del BCV, en una frase (con la causa corta de la conexión si la hay). */
export const motivoDeLecturaBcv = (r: { error: string; causa?: string }): string => `No se pudo abrir la página del BCV (${r.error}${r.causa ? ` · ${r.causa}` : ""}).`;

/**
 * La tasa que rige hoy: la guardada o, si no hay, la de la página del BCV leída en ese momento. Si no se consigue ninguna, dice por qué. `manual` (una tasa escrita por una persona) manda sobre
 * las demás y no se guarda. Nunca lanza.
 */
export async function tasaParaHoy(supabase: SupabaseClient, manual?: number): Promise<{ hoy: TasaDeHoy } | { motivo: string }> {
  if (manual !== undefined) {
    if (!tasaManualValida(manual)) return { motivo: "La tasa escrita no es un número razonable de bolívares por dólar." };
    return { hoy: { tasa: { usd: manual, euro: null, fechaValor: hoyEnVenezuela() }, origen: "manual" } };
  }
  const { vigente } = tasaVigente(await tasasGuardadas(supabase, 10), hoyEnVenezuela());
  if (vigente) return { hoy: { tasa: vigente, origen: "guardada" } };
  const r = await descargarConDetalle(URL_BCV, 800_000, { accept: "text/html", "accept-language": "es" });
  if ("error" in r) return { motivo: motivoDeLecturaBcv(r) };
  const tasa = leerBcv(new TextDecoder("utf-8").decode(r.bytes));
  return tasa ? { hoy: { tasa, origen: "pagina" } } : { motivo: "La página del BCV cambió: no se reconoce la tasa ni la fecha valor." };
}

/** Hoy en Venezuela (AAAA-MM-DD). */
export const hoyEnVenezuela = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" });

export type ResultadoBcv =
  | { estado: "nueva"; tasa: TasaBcv }
  | { estado: "igual"; tasa: TasaBcv }
  | { estado: "sospechosa"; tasa: TasaBcv; anterior: number }
  | { estado: "error"; motivo: string };

/** Deja las últimas tasas guardadas en `tipos_cambio` (VED): con ellas Finanzas pasa a dólares las ventas de Oferta VE (migración 1270). Devuelve el error, si lo hay. */
export async function llevarAFinanzas(supabase: SupabaseClient): Promise<string | null> {
  const filas = (await tasasGuardadas(supabase, 10)).map((t) => ({ fecha: t.fechaValor, moneda: "VED", por_usd: t.usd, fuente: "bcv.org.ve" }));
  if (!filas.length) return null;
  const { error } = await supabase.from("tipos_cambio").upsert(filas, { onConflict: "fecha,moneda" });
  return error ? `No se pudo llevar la tasa a Finanzas: ${error.message}` : null;
}

/** Lee la página del BCV y, si trae una fecha valor que todavía no está, la guarda. Nunca lanza. */
export async function actualizarTasaBcv(supabase: SupabaseClient): Promise<ResultadoBcv> {
  const r = await descargarConDetalle(URL_BCV, 800_000, { accept: "text/html", "accept-language": "es" });
  if ("error" in r) return { estado: "error", motivo: motivoDeLecturaBcv(r) };
  const tasa = leerBcv(new TextDecoder("utf-8").decode(r.bytes));
  if (!tasa) return { estado: "error", motivo: "La página del BCV cambió: no se reconoce la tasa ni la fecha valor." };
  const guardadas = await tasasGuardadas(supabase, 5);
  if (guardadas.some((g) => g.fechaValor === tasa.fechaValor)) {
    const falla = await llevarAFinanzas(supabase);
    return falla ? { estado: "error", motivo: falla } : { estado: "igual", tasa };
  }
  const anterior = guardadas.find((g) => g.fechaValor < tasa.fechaValor)?.usd ?? null;
  if (anterior !== null && cambioSospechoso(anterior, tasa.usd)) return { estado: "sospechosa", tasa, anterior };
  const valor = { usd: tasa.usd, euro: tasa.euro, leidoEn: new Date().toISOString() };
  const { error } = await supabase.from("ven_config").insert({ clave: `${PREFIJO}${tasa.fechaValor}`, valor, actualizado_en: new Date().toISOString() });
  if (error) return { estado: "error", motivo: `No se pudo guardar la tasa: ${error.message}` };
  const falla = await llevarAFinanzas(supabase);
  return falla ? { estado: "error", motivo: falla } : { estado: "nueva", tasa };
}
