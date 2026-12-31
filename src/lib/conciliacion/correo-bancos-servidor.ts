// El correo donde llegan los archivos de los bancos (30 dic 2026): conectarlo (Google, solo lectura) y guardar sus Excel y CSV para que una persona los cargue. Usa la misma app
// de Google y la misma clave de cifrado de Facturas del equipo. Nunca se envía, borra ni marca nada en el correo.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { diaEnPanama } from "@/lib/dia-panama";
import { decodificarBase64Url } from "@/lib/finanzas/facturas-correo";
import { buscarMensajes, configGmail, revocarGmail, tokenGmail, traerAdjunto, traerMensaje } from "@/lib/finanzas/facturas-gmail";
import type { ConfigGmail, TokensGmail } from "@/lib/finanzas/facturas-gmail-oauth";
import { cifrar } from "@/lib/seguridad/cifrado-tokens";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { adjuntosDeBanco, consultaBancos, leerCadaMensaje, MAX_ARCHIVO_CORREO, pareceHoja, remitenteAutorizado } from "./correo-bancos";

export const ALMACEN_CORREO = "conc-correo";
export const SIN_MIGRACION_BANCOS = "Falta correr la migración 1265 en Supabase.";
/** Cuánto hacia atrás se vuelve a mirar en cada lectura: lo ya visto no se repite. */
const DIAS_ATRAS = 14;
const MAX_MENSAJES = 100;

export interface Buzon {
  id: string;
  correo: string;
  access_token_cifrado: string;
  refresh_token_cifrado: string;
  access_expira: string;
  remitentes: string[];
  leer_desde: string;
  ultima_lectura: string | null;
  ultimo_error: string | null;
  conectado_por_nombre: string | null;
}

export async function leerBuzon(supabase: SupabaseClient): Promise<Buzon | null | { error: string }> {
  const { data, error } = await supabase.from("conc_buzon").select("id, correo, access_token_cifrado, refresh_token_cifrado, access_expira, remitentes, leer_desde, ultima_lectura, ultimo_error, conectado_por_nombre").maybeSingle();
  if (error) return { error: SIN_MIGRACION_BANCOS };
  return (data as Buzon | null) ?? null;
}

/** Guarda el permiso cifrado. Hay un solo buzón: conectar otro reemplaza al anterior y conserva los remitentes. */
export async function guardarBuzon(supabase: SupabaseClient, cfg: ConfigGmail, quien: { id: string; nombre: string }, correo: string, t: TokensGmail): Promise<{ error?: string }> {
  if (!t.refreshToken) return { error: "Google no devolvió el permiso permanente." };
  const hay = await leerBuzon(supabase);
  if (hay && "error" in hay) return { error: hay.error };
  const ahora = new Date().toISOString();
  const datos = {
    correo: correo.toLowerCase(),
    access_token_cifrado: cifrar(t.accessToken, cfg.clave),
    refresh_token_cifrado: cifrar(t.refreshToken, cfg.clave),
    access_expira: t.accessExpira,
    ultimo_error: null,
    conectado_por: quien.id,
    conectado_por_nombre: quien.nombre,
    conectado_en: ahora,
    actualizado_en: ahora,
  };
  const { error } = hay ? await supabase.from("conc_buzon").update(datos).eq("id", hay.id) : await supabase.from("conc_buzon").insert({ ...datos, leer_desde: diaEnPanama() });
  return error ? { error: error.message } : {};
}

/** Quita el acceso. En Google se revoca solo si ese correo no se usa también en Facturas del equipo: allá el permiso es el mismo. */
export async function desconectarBuzon(supabase: SupabaseClient): Promise<{ error?: string; correo?: string }> {
  const b = await leerBuzon(supabase);
  if (!b) return { error: "No hay ningún correo conectado." };
  if ("error" in b) return b;
  const { data: enFacturas } = await supabase.from("fac_gmail").select("id").eq("correo", b.correo).limit(1);
  const cfg = configGmail();
  if (cfg && !enFacturas?.length) await revocarGmail(cfg, b.refresh_token_cifrado);
  const { error } = await supabase.from("conc_buzon").delete().eq("id", b.id);
  return error ? { error: error.message } : { correo: b.correo };
}

export interface LecturaCorreo {
  estado: "apagado" | "sin_remitentes" | "leido" | "error";
  nuevos: number;
  error?: string;
}

/** Lee lo nuevo de los remitentes autorizados y guarda sus archivos. Lo que no se alcanza queda para la próxima. */
export async function leerCorreoBancos(supabase: SupabaseClient, limite: number): Promise<LecturaCorreo> {
  const cfg = configGmail();
  const b = await leerBuzon(supabase);
  if (!cfg || !b) return { estado: "apagado", nuevos: 0 };
  if ("error" in b) return { estado: "error", nuevos: 0, error: b.error };
  const hace = diaEnPanama(Date.now() - DIAS_ATRAS * 86_400_000);
  const q = consultaBancos(b.remitentes, b.leer_desde > hace ? b.leer_desde : hace);
  if (!q) return { estado: "sin_remitentes", nuevos: 0 };
  let nuevos = 0;
  let fallo: string | null = null;
  try {
    const token = await tokenGmail(supabase, cfg, b, "conc_buzon");
    const ids = await buscarMensajes(token, q, MAX_MENSAJES);
    const { data: vistos, error } = ids.length ? await supabase.from("conc_correo_archivos").select("mensaje_id").in("mensaje_id", ids) : { data: [], error: null };
    if (error) throw new Error(error.message);
    const ya = new Set((vistos ?? []).map((v) => v.mensaje_id as string));
    // De los más viejos a los más nuevos: si se acaba el tiempo, lo reciente sigue en la próxima.
    const r = await leerCadaMensaje(ids.filter((x) => !ya.has(x)).reverse(), limite, (id) => guardarMensaje(supabase, token, id, b.remitentes));
    nuevos = r.nuevos;
    fallo = r.fallo;
  } catch (e) {
    fallo = e instanceof Error ? e.message.slice(0, 200) : "no se pudo leer";
  }
  const ahora = new Date().toISOString();
  await supabase.from("conc_buzon").update({ ultimo_error: fallo, ...(fallo ? {} : { ultima_lectura: ahora }), actualizado_en: ahora }).eq("id", b.id);
  return fallo ? { estado: "error", nuevos, error: fallo } : { estado: "leido", nuevos };
}

/** Guarda los archivos de un mensaje, todos o ninguno: se bajan y se suben primero, y se anotan juntos al final. Si algo falla, el mensaje queda sin anotar y se vuelve a leer entero. */
export async function guardarMensaje(supabase: SupabaseClient, token: string, id: string, remitentes: readonly string[]): Promise<number> {
  const m = await traerMensaje(token, id);
  const cabecera = (n: string) => (m.payload?.headers ?? []).find((h) => (h.name ?? "").toLowerCase() === n)?.value?.trim().slice(0, 300) ?? "";
  const ms = Number(m.internalDate);
  const base = { mensaje_id: id, de: cabecera("from") || "—", asunto: cabecera("subject") || null, recibido_en: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null };
  // Un archivo que ya había llegado (la misma huella) no se repite.
  const anotar = async (filas: Record<string, unknown>[]): Promise<number> => {
    const { data, error } = await supabase.from("conc_correo_archivos").upsert(filas.map((f) => ({ ...base, ...f })), { onConflict: "huella", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  };
  const archivos: { nombre: string; bytes: number; huella: string; ruta: string }[] = [];
  let motivo = "No trae un Excel ni un CSV";
  if (!remitenteAutorizado(m, remitentes)) motivo = "No se pudo comprobar quién lo mandó";
  else
    for (const a of adjuntosDeBanco(m)) {
      const bytes = a.data ? decodificarBase64Url(a.data) : await traerAdjunto(token, id, a.attachmentId!);
      if (bytes.length > MAX_ARCHIVO_CORREO || !pareceHoja(bytes)) {
        motivo = `${a.nombre}: no es una hoja de cálculo`;
        continue;
      }
      const huella = createHash("sha256").update(bytes).digest("hex");
      const ruta = `${huella.slice(0, 32)}/${nombreArchivoSeguro(a.nombre)}`;
      const { error } = await supabase.storage.from(ALMACEN_CORREO).upload(ruta, bytes, { contentType: "application/octet-stream", upsert: true });
      if (error) throw new Error("no se pudo guardar un archivo");
      archivos.push({ nombre: a.nombre, bytes: bytes.length, huella, ruta });
    }
  const guardados = archivos.length ? await anotar(archivos) : 0;
  if (archivos.length && !guardados) motivo = `${archivos.at(-1)!.nombre}: ya había llegado`;
  // Un mensaje sin nada que guardar también se anota, para no volver a bajarlo cada hora.
  if (!guardados) await anotar([{ nombre: motivo.slice(0, 150), huella: `mensaje:${id}`, estado: "sin_archivo" }]);
  return guardados;
}
