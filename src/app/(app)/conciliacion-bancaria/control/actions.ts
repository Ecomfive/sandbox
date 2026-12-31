"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { diasValidos, FUENTES_BANCO, leerAjustesAvisos, NOMBRE_FUENTE_BANCO, type FuenteBanco } from "@/lib/conciliacion/avisos-bancos";
import { CLAVE_AVISOS } from "@/lib/conciliacion/avisos-bancos-servidor";
import { MAX_REMITENTES, normalizarRemitente } from "@/lib/conciliacion/correo-bancos";
import { desconectarBuzon, leerBuzon, leerCorreoBancos } from "@/lib/conciliacion/correo-bancos-servidor";
import { MODULO_CONTROL, personasDeBancos } from "@/lib/conciliacion/personas-bancos";
import { ENTIDAD_BANCOS } from "@/lib/conciliacion/registro-bancos";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

type R = { error?: string; aviso?: string };
const RUTA = "/conciliacion-bancaria/control";
const entrar = () => exigirAcceso({ modulo: MODULO_CONTROL, escritura: true, todaLaEmpresa: true });

/** Quién recibe el aviso y a los cuántos días sin datos sale cada archivo. */
export async function guardarAvisosBancos(personas: string[], dias: Record<FuenteBanco, number>): Promise<R> {
  const a = await entrar();
  if (a.error !== undefined) return { error: a.error };
  if (!dias || FUENTES_BANCO.some((f) => !diasValidos(dias[f]))) return { error: "Los días van de 1 a 60." };
  const supabase = createServiceClient();
  try {
    const conAcceso = await personasDeBancos(supabase);
    const nuevas = conAcceso.filter((p) => Array.isArray(personas) && personas.includes(p.id));
    const { data } = await supabase.from("fin_config").select("valor").eq("clave", CLAVE_AVISOS).maybeSingle();
    const antes = leerAjustesAvisos(data?.valor);
    const limpio = Object.fromEntries(FUENTES_BANCO.map((f) => [f, dias[f]]));
    const { error } = await supabase.from("fin_config").upsert([{ clave: CLAVE_AVISOS, valor: { personas: nuevas.map((p) => p.id), dias: limpio }, actualizado_por: a.usuario.id, actualizado_en: new Date().toISOString() }]);
    if (error) return { error: "No se pudo guardar." };
    const texto = (ids: string[], d: Record<FuenteBanco, number>) => ({
      "Lo reciben": conAcceso.filter((p) => ids.includes(p.id)).map((p) => p.nombre).join(", ") || "Nadie",
      Días: FUENTES_BANCO.map((f) => `${NOMBRE_FUENTE_BANCO[f]} ${d[f]}`).join(", "),
    });
    await registrarAuditoria({ accion: "avisos_bancos", entidad: ENTIDAD_BANCOS, antes: texto(antes.personas, antes.dias), despues: texto(nuevas.map((p) => p.id), dias) });
  } catch {
    return { error: "No se pudo guardar." };
  }
  revalidatePath(RUTA);
  return {};
}

/** De quién se aceptan archivos. */
export async function guardarRemitentesBancos(texto: string): Promise<R> {
  const a = await entrar();
  if (a.error !== undefined) return { error: a.error };
  const partes = String(texto ?? "").split(/[\s,;]+/).filter(Boolean);
  const malos = partes.filter((p) => !normalizarRemitente(p));
  if (malos.length) return { error: `No sirve: ${malos.slice(0, 3).join(", ")}. Va el correo completo o el dominio de la empresa.` };
  const remitentes = [...new Set(partes.map((p) => normalizarRemitente(p)!))];
  if (remitentes.length > MAX_REMITENTES) return { error: `Máximo ${MAX_REMITENTES} remitentes.` };
  const supabase = createServiceClient();
  const b = await leerBuzon(supabase);
  if (!b || "error" in b) return { error: b?.error ?? "Primero conecta el correo." };
  const { error } = await supabase.from("conc_buzon").update({ remitentes, actualizado_en: new Date().toISOString() }).eq("id", b.id);
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: "remitentes_bancos", entidad: ENTIDAD_BANCOS, antes: { Remitentes: b.remitentes.join(", ") || "Ninguno" }, despues: { Remitentes: remitentes.join(", ") || "Ninguno" } });
  revalidatePath(RUTA);
  return {};
}

export async function leerCorreoAhora(): Promise<R> {
  const a = await entrar();
  if (a.error !== undefined) return { error: a.error };
  const r = await leerCorreoBancos(createServiceClient(), Date.now() + 45_000);
  revalidatePath(RUTA);
  if (r.estado === "apagado") return { error: "El correo no está conectado." };
  if (r.estado === "sin_remitentes") return { error: "Falta decir de quién se aceptan archivos." };
  return r.error ? { error: r.error } : { aviso: r.nuevos === 1 ? "Llegó 1 archivo" : r.nuevos ? `Llegaron ${r.nuevos} archivos` : "No hay archivos nuevos" };
}

export async function desconectarCorreoBancos(): Promise<R> {
  const a = await entrar();
  if (a.error !== undefined) return { error: a.error };
  const r = await desconectarBuzon(createServiceClient());
  if (r.error) return { error: r.error };
  await registrarAuditoria({ accion: "desconectar_correo_bancos", entidad: ENTIDAD_BANCOS, detalle: r.correo });
  revalidatePath(RUTA);
  return {};
}
