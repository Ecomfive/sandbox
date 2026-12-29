"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { claveLimite, DEMASIADAS_ACCIONES, LIMITES, limitar } from "@/lib/seguridad/limite";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { nombresDeLista, type CruceGuardado, type VeredictoIa } from "@/lib/testing/cruce";
import { cruzarFilas, etiquetasDe, type FilaACruzar } from "@/lib/testing/cruce-datos";
import { compararConGemini } from "@/lib/testing/cruce-ia";

const MODULO = "seleccion-productos";
const ENTIDAD = "wms_seleccion_productos";
const RUTA = "/seleccion-productos";
const FALTA = "Falta correr en Supabase la migración 1261.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Fila = FilaACruzar & { foto_url: string | null; cruce: CruceGuardado | null };

/** La fila, si la persona puede cambiarla. */
async function filaPara(id: string): Promise<{ error: string } | { usuario: Awaited<ReturnType<typeof requireModuloEscritura>>; supabase: ReturnType<typeof createServiceClient>; fila: Fila }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!UUID.test(String(id))) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  if (!(await filaDePaisPermitida(supabase, usuario.paisesPermitidos, ENTIDAD, id))) return { error: SIN_ACCESO_PAIS };
  const { data, error } = await supabase.from(ENTIDAD).select("id, nombre, tuwinner_clave, foto_url, cruce").eq("id", id).maybeSingle();
  if (error) return { error: FALTA };
  return data ? { usuario, supabase, fila: data as Fila } : { error: "El producto ya no existe." };
}

/** «Es otro producto»: se anota con cuál se comparó y ya no frena el paso a Test. `false` lo deshace. */
export async function marcarEsOtro(id: string, esOtro: boolean): Promise<{ error?: string }> {
  const p = await filaPara(id);
  if ("error" in p) return { error: p.error };
  const { usuario, supabase, fila } = p;
  const actual = (await cruzarFilas(supabase, [fila])).de.get(fila.id)?.cruce ?? null;
  if (esOtro && !actual) return { error: "Ya no coincide con nada nuestro: recarga la página." };
  const nombres = esOtro ? [...new Set([...(fila.cruce?.otro?.nombres ?? []), actual!.nombre])] : [];
  const cruce: CruceGuardado = { ...(fila.cruce ?? {}), otro: esOtro ? { nombres, por: usuario.nombre || usuario.email, por_id: usuario.id, en: new Date().toISOString() } : null };
  const { error } = await supabase.from(ENTIDAD).update({ cruce }).eq("id", fila.id);
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: "comparar_seleccion", entidad: ENTIDAD, entidadId: fila.id, detalle: esOtro ? `Es otro producto, no «${actual!.nombre}»` : "Se vuelve a comparar con lo nuestro" });
  revalidatePath(RUTA);
  return {};
}

/** «Comparar con IA»: busca el mismo producto con otro nombre y mira las fotos. Solo informa: decide la persona. */
export async function compararConIA(id: string): Promise<{ error: string } | { ia: VeredictoIa }> {
  const p = await filaPara(id);
  if ("error" in p) return { error: p.error };
  const { usuario, supabase, fila } = p;
  if (!(await limitar(claveLimite("cruce-ia", usuario.id), LIMITES.cruceIa))) return { error: DEMASIADAS_ACCIONES };
  const [{ indices, de }, etiquetas] = await Promise.all([cruzarFilas(supabase, [fila]), etiquetasDe(supabase, [fila])]);
  const r = await compararConGemini(supabase, { nombre: fila.nombre, foto_url: fila.foto_url, etiqueta: etiquetas.get(fila.id) ?? null, cruce: de.get(fila.id)?.cruce ?? null }, indices);
  if ("error" in r) return { error: r.error };
  // Se vuelve a leer: mientras la IA miraba, alguien pudo decir «Es otro».
  const { data } = await supabase.from(ENTIDAD).select("cruce").eq("id", fila.id).maybeSingle();
  const { error } = await supabase.from(ENTIDAD).update({ cruce: { ...((data?.cruce as CruceGuardado | null) ?? {}), ia: r.veredicto } }).eq("id", fila.id);
  if (error) return { error: "No se pudo guardar." };
  revalidatePath(RUTA);
  return { ia: r.veredicto };
}

export interface Vendido {
  id: string;
  nombre: string;
  por: string | null;
  en: string;
}

/** Lo que se vendió sin quedar registrado en el sistema. */
export async function leerVendidos(): Promise<{ error: string } | { vendidos: Vendido[] }> {
  await requireModulo(MODULO);
  const { data, error } = await createServiceClient().from("testing_ya_vendidos").select("id, nombre, creado_por_nombre, creado_en").order("creado_en", { ascending: false }).limit(1000);
  if (error) return { error: FALTA };
  return { vendidos: (data ?? []).map((v) => ({ id: v.id as string, nombre: v.nombre as string, por: v.creado_por_nombre as string | null, en: v.creado_en as string })) };
}

export async function agregarVendidos(texto: string): Promise<{ error?: string; agregados?: number }> {
  const usuario = await requireModuloEscritura(MODULO);
  const supabase = createServiceClient();
  const { data: ya, error: errorLeer } = await supabase.from("testing_ya_vendidos").select("nombre").limit(1000);
  if (errorLeer) return { error: FALTA };
  const nombres = nombresDeLista(String(texto ?? "").slice(0, 50_000), (ya ?? []).map((y) => y.nombre as string));
  if (!nombres.length) return { error: "No hay nombres nuevos: escribe uno por línea." };
  const { error } = await supabase.from("testing_ya_vendidos").insert(nombres.map((nombre) => ({ nombre, creado_por: usuario.id, creado_por_nombre: usuario.nombre || usuario.email })));
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: "agregar_vendidos_sin_registro", entidad: "testing_ya_vendidos", detalle: nombres.join(", ").slice(0, 900) });
  revalidatePath(RUTA);
  return { agregados: nombres.length };
}

export async function quitarVendido(id: string): Promise<{ error?: string }> {
  await requireModuloEscritura(MODULO);
  if (!UUID.test(String(id))) return { error: "No válido." };
  const { data, error } = await createServiceClient().from("testing_ya_vendidos").delete().eq("id", id).select("nombre").maybeSingle();
  if (error || !data) return { error: "No se pudo quitar." };
  await registrarAuditoria({ accion: "quitar_vendido_sin_registro", entidad: "testing_ya_vendidos", entidadId: id, detalle: data.nombre as string });
  revalidatePath(RUTA);
  return {};
}
