"use server";

// Las conexiones propias de un espacio nuevo (Ajustes del espacio › Conexiones). Las claves entran cifradas a la base y no vuelven a salir: la pantalla solo sabe si están.
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual } from "@/lib/auth";
import { administraIntegraciones } from "@/lib/quickbooks/permiso";
import { createServiceClient, createServiceClientGlobal } from "@/lib/supabase/server";
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { TAREAS_ESPACIO, cualNormal, numeroSinUnoMexico, rutaDe, servicioDe, valorLimpio, variableDe } from "@/lib/espacios/catalogo-conexiones";
import { cifrarConexion, claveDeConexiones, conexionesDe, olvidarCredenciales } from "@/lib/espacios/credenciales";
import { probarConexion } from "@/lib/espacios/probar-conexion";
import { palabraDelEspacio } from "@/lib/espacios/rutas-sin-persona";

type R = { ok: true; mensaje: string } | { ok: false; error: string };
const no = (error: string): R => ({ ok: false, error });
const SIN_PERMISO = no("Solo quien administra este espacio puede cambiar sus conexiones.");

/** Quien puede modificar «Usuarios y roles» EN ESTE espacio. El Espacio 1 sigue con las variables de Vercel. */
async function quien(): Promise<{ usuarioId: string; espacio: string } | null> {
  if (!aislamientoActivo()) return null;
  const u = await getUsuarioActual();
  if (!u?.espacio || u.espacio.id === ESPACIO_1_ID || !administraIntegraciones(u)) return null;
  return { usuarioId: u.id, espacio: u.espacio.id };
}

/** ¿Ya la tiene otra empresa del sistema? Se contesta sin decir cuál. */
async function ocupada(ruta: string, espacio: string): Promise<boolean> {
  const [tipo, valor] = [ruta.slice(0, ruta.indexOf(":")), ruta.slice(ruta.indexOf(":") + 1)];
  const db = createServiceClientGlobal();
  const { data, error } = await db.from("espacio_conexiones").select("id").eq("ruta", ruta).neq("workspace_id", espacio).limit(1);
  if (error || (data ?? []).length) return true;
  if (tipo === "whatsapp") {
    if (Object.keys(process.env).some((n) => { const m = /^D360_(?:API_KEY|WEBHOOK_CLAVE)_(\d+)$/.exec(n); return !!m && numeroSinUnoMexico(m[1]) === valor; })) return true;
    if (numeroSinUnoMexico((process.env.D360_NUMERO ?? "").replace(/\D/g, "")) === valor) return true;
    const { data: numeros, error: e2 } = await db.from("whatsapp_numeros").select("numero").neq("workspace_id", espacio).limit(1000);
    return !!e2 || (numeros ?? []).some((n) => numeroSinUnoMexico(String(n.numero ?? "").replace(/\D/g, "")) === valor);
  }
  const { tiendaDeOtroEspacio } = await import("@/lib/espacios/guardia-externa");
  return tiendaDeOtroEspacio(valor, espacio);
}

/**
 * Guarda (o cambia) una conexión y la prueba al momento: si la plataforma no acepta la clave, queda como estaba antes. Un dato secreto vacío significa «déjalo como está».
 */
export async function guardarConexion(servicioClave: string, cualTexto: string, valores: Record<string, string>): Promise<R> {
  const q = await quien();
  if (!q) return SIN_PERMISO;
  const servicio = servicioDe(String(servicioClave));
  if (!servicio) return no("Esa conexión no existe.");
  const cual = cualNormal(servicio, String(cualTexto ?? ""));
  if (cual === null) return no(servicio.repetible === "numero" ? "Escribe el número con el código del país." : servicio.repetible === "pais" ? "Elige el país." : "Escribe el nombre de la tienda.");
  const clave = claveDeConexiones();
  if (!clave) return no("El sistema todavía no puede guardar claves: falta INTEGRACIONES_TOKEN_KEY en el servidor.");

  const antes = await conexionesDe(q.espacio);
  const nuevos: Record<string, string> = {};
  const quitar: string[] = [];
  for (const campo of servicio.campos) {
    const variable = variableDe(campo.variable, cual);
    const crudo = String(valores?.[campo.variable] ?? "").trim();
    if (!crudo) {
      if (campo.formato === "clave" ? antes[variable] !== undefined : false) continue;
      if (!campo.opcional) return no(`Falta: ${campo.etiqueta}.`);
      if (antes[variable] !== undefined) quitar.push(variable);
      continue;
    }
    const r = valorLimpio(campo, crudo);
    if ("error" in r) return no(r.error);
    if (r.valor !== antes[variable]) nuevos[variable] = r.valor;
  }
  for (const v of servicio.inventa ?? []) {
    const variable = variableDe(v, cual);
    if (!antes[variable]) nuevos[variable] = palabraDelEspacio(q.espacio, randomBytes(32).toString("hex"));
  }

  const ruta = rutaDe(servicio, cual, { ...antes, ...nuevos });
  const YA_ESTA = no("Esa tienda o ese número ya está conectado al sistema. Si es tuyo, escríbele a quien administra la plataforma.");
  if (ruta && (await ocupada(ruta.ruta, q.espacio))) return YA_ESTA;
  if (servicio.clave === "landings" && nuevos.SHOPIFY_TIENDA && (await ocupada(`shopify:${nuevos.SHOPIFY_TIENDA}`, q.espacio))) return YA_ESTA;

  const db = createServiceClient();
  const { data: filasAntes, error: eAntes } = await db.from("espacio_conexiones").select("servicio, cual, variable, valor_cifrado, ruta, actualizado_por, actualizado_en").eq("servicio", servicio.clave).eq("cual", cual);
  if (eAntes) return no("No se pudo guardar (¿falta la migración 1209?).");
  const guardarFilas = async (filas: Record<string, unknown>[], fuera: string[]) => {
    if (fuera.length) {
      const { error } = await db.from("espacio_conexiones").delete().in("variable", fuera);
      if (error) return error;
    }
    const { error } = filas.length ? await db.from("espacio_conexiones").upsert(filas, { onConflict: "workspace_id,variable" }) : { error: null };
    olvidarCredenciales(q.espacio);
    return error;
  };
  const ahora = new Date().toISOString();
  const error = await guardarFilas(
    Object.entries(nuevos).map(([variable, valor]) => ({
      servicio: servicio.clave,
      cual,
      variable,
      valor_cifrado: cifrarConexion(q.espacio, variable, valor, clave),
      ruta: ruta?.variable === variable ? ruta.ruta : null,
      actualizado_por: q.usuarioId,
      actualizado_en: ahora,
    })),
    quitar,
  );
  if (error) return (error as { code?: string }).code === "23505" ? YA_ESTA : no("No se pudo guardar la conexión.");

  const prueba = await probarConexion(servicio, cual).catch(() => ({ ok: false as const, error: "No se pudo probar la conexión." }));
  if (prueba && !prueba.ok) {
    const previas = (filasAntes ?? []) as { variable: string }[];
    await guardarFilas(previas, Object.keys(nuevos).filter((n) => !previas.some((f) => f.variable === n)));
    return no(`No se guardó: ${prueba.error}`);
  }

  // La primera vez, su tarea automática queda encendida: conectar algo que no se lee solo no sirve de nada. Después manda lo que diga el interruptor.
  const tarea = TAREAS_ESPACIO.find((t) => t.necesita.includes(servicio.clave));
  if (tarea && !(filasAntes ?? []).length) await db.from("espacio_tareas").upsert({ tarea: tarea.clave, activa: true, actualizado_por: q.usuarioId }, { onConflict: "workspace_id,tarea", ignoreDuplicates: true });
  await registrarAuditoria({ accion: "guardar_conexion_espacio", entidad: "espacio_conexiones", detalle: `${servicio.nombre}${cual ? ` · ${cual}` : ""}` });
  revalidatePath("/conexiones");
  return { ok: true, mensaje: prueba ? `${servicio.nombre}: conectado y probado.` : `${servicio.nombre}: guardado.` };
}

export async function quitarConexion(servicioClave: string, cual: string): Promise<R> {
  const q = await quien();
  if (!q) return SIN_PERMISO;
  const servicio = servicioDe(String(servicioClave));
  if (!servicio) return no("Esa conexión no existe.");
  const { data, error } = await createServiceClient().from("espacio_conexiones").delete().eq("servicio", servicio.clave).eq("cual", String(cual ?? "")).select("id");
  olvidarCredenciales(q.espacio);
  if (error || !(data ?? []).length) return no("No se pudo quitar la conexión.");
  await registrarAuditoria({ accion: "quitar_conexion_espacio", entidad: "espacio_conexiones", detalle: `${servicio.nombre}${cual ? ` · ${cual}` : ""}` });
  revalidatePath("/conexiones");
  return { ok: true, mensaje: `${servicio.nombre}: desconectado.` };
}

export async function cambiarTarea(clave: string, activa: boolean): Promise<R> {
  const q = await quien();
  if (!q) return SIN_PERMISO;
  const tarea = TAREAS_ESPACIO.find((t) => t.clave === clave);
  if (!tarea) return no("Esa tarea no existe.");
  const { error } = await createServiceClient()
    .from("espacio_tareas")
    .upsert({ tarea: tarea.clave, activa: activa === true, actualizado_por: q.usuarioId, actualizado_en: new Date().toISOString() }, { onConflict: "workspace_id,tarea" });
  if (error) return no("No se pudo cambiar la tarea (¿falta la migración 1209?).");
  await registrarAuditoria({ accion: activa ? "encender_tarea_espacio" : "apagar_tarea_espacio", entidad: "espacio_tareas", detalle: tarea.nombre });
  revalidatePath("/conexiones");
  return { ok: true, mensaje: `${tarea.nombre}: ${activa ? "encendida" : "apagada"}.` };
}
