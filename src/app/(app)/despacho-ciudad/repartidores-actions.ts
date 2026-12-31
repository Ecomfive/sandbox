"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getUsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { ETIQUETAS } from "@/lib/despacho/etiquetas";
import { repartidoresParaCuenta } from "@/lib/despacho/panel-repartidor";
import { esAdministrador } from "@/lib/permisos/acceso";
import { MODULO_CUENTAS_REPARTIDOR } from "@/lib/despacho/permiso-cuentas";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { avisoTrasClaveNueva, avisoTrasSuspender, detalleSalida } from "@/lib/seguridad/sesiones";
import { bloquearIngreso, cerrarSesionesDe, sacarDelSistema } from "@/lib/seguridad/sesiones-cuenta";
import { createServiceClient } from "@/lib/supabase/server";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { nombreDeLista } from "@/lib/espacios/listas";

// Panel del repartidor (24 nov 2026, migración 0362), lo que hace Envíos Delivery:
//   * Las cuentas de los repartidores (solo un administrador): crear con una clave temporal que se muestra una vez, darle una nueva o desactivarla,
//     igual que las cuentas del portal del proveedor. Cada cuenta va unida a su nombre de repartidor en Envíos Delivery.
//   * Los cierres del día: Soporte (edición de Envíos Delivery) valida o devuelve con una nota.

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const claveTemporal = (largo = 14) => Array.from({ length: largo }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
const CORREO = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const SIN_MIGRACION = "Falta correr en Supabase la migración 0362 (panel del repartidor).";

/** Quien maneja las cuentas: un administrador o quien edita `despacho-ciudad-cuentas` (31 dic 2026, Yiletsi), de toda la empresa. */
async function exigirGestorCuentas() {
  const usuario = await getUsuarioActual();
  if (!usuario) return null;
  if (esAdministrador(usuario)) return usuario;
  const acceso = await exigirAcceso({ modulo: MODULO_CUENTAS_REPARTIDOR, escritura: true, todaLaEmpresa: true });
  return acceso.usuario ?? null;
}

const SIN_PERMISO = "No tienes permiso para manejar las cuentas de los deliverys.";

/** Los repartidores del Espacio 1: la lista de Monday y los registrados en Control de envíos. */
async function repartidoresDelPrincipal(): Promise<string[]> {
  const { data } = await createServiceClient().from("despacho_deliverys").select("couriers").eq("activo", true).limit(500);
  return repartidoresParaCuenta(ETIQUETAS.courier.opciones.map((o) => o.nombre), (data ?? []).flatMap((d) => (d.couriers as string[] | null) ?? []));
}

export interface CuentaRepartidorFila {
  id: string;
  courier: string;
  nombre: string;
  email: string;
  activo: boolean;
  ultimoIngreso: string | null;
}

/** Crea la cuenta de un repartidor (unida a su nombre en Envíos Delivery) y devuelve su clave temporal. */
export async function crearCuentaRepartidor(courierElegido: string, nombre: string, email: string): Promise<{ error?: string; clave?: string; cuenta?: CuentaRepartidorFila }> {
  const admin = await exigirGestorCuentas();
  if (!admin) return { error: SIN_PERMISO };
  // Las listas de Monday son del Espacio 1; en otro espacio el repartidor se escribe y queda en la lista de ese espacio.
  const { principal, repartidores } = await listasDelEspacio();
  const courier = principal ? courierElegido : nombreDeLista(courierElegido);
  if (principal ? !(await repartidoresDelPrincipal()).includes(courier) : !courier) return { error: principal ? "Elige el repartidor de la lista." : "Escribe el nombre del repartidor en Envíos Delivery." };
  const correo = String(email ?? "").trim().toLowerCase();
  const nombreLimpio = String(nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!CORREO.test(correo)) return { error: "Escribe un correo válido." };
  if (!nombreLimpio) return { error: "Falta el nombre." };
  const supabase = createServiceClient();
  const { error: sinTabla } = await supabase.from("despacho_repartidores").select("id").limit(1);
  if (sinTabla) return { error: SIN_MIGRACION };
  const { count: esDelEquipo } = await supabase.from("perfiles").select("id", { count: "exact", head: true }).ilike("email", correo);
  if ((esDelEquipo ?? 0) > 0) return { error: "Ese correo es de una persona del equipo. Usa otro para el repartidor." };

  const clave = claveTemporal();
  const { data: creado, error } = await supabase.auth.admin.createUser({ email: correo, password: clave, email_confirm: true, app_metadata: { clave_temporal: true } });
  if (error || !creado.user) return { error: error?.message.includes("already") ? "Ya existe una cuenta con ese correo." : "No se pudo crear la cuenta." };
  const { data: fila, error: errorCuenta } = await supabase
    .from("despacho_repartidores")
    .insert({ usuario_id: creado.user.id, courier, nombre: nombreLimpio, email: correo, creado_por: admin.id })
    .select("id")
    .single();
  if (errorCuenta || !fila) {
    await supabase.auth.admin.deleteUser(creado.user.id);
    return { error: "No se pudo crear la cuenta." };
  }
  // En el Espacio 1 los deliverys (con su tarifa) vienen cargados; en otro se crean con la primera cuenta, para que salgan en Control de envíos.
  if (!principal && !repartidores.includes(courier)) await supabase.from("despacho_deliverys").insert({ nombre: nombreLimpio, couriers: [courier] });
  await registrarAuditoria({ accion: "crear_usuario", entidad: "despacho_repartidores", entidadId: creado.user.id, detalle: `Cuenta del panel del repartidor: ${nombreLimpio} (${courier}) <${correo}>` });
  revalidatePath("/despacho-ciudad/repartidores");
  return { clave, cuenta: { id: fila.id as string, courier, nombre: nombreLimpio, email: correo, activo: true, ultimoIngreso: null } };
}

/** Clave temporal nueva (la olvidó o nunca entró); cierra sus sesiones abiertas. */
export async function nuevaClaveRepartidor(cuentaId: string): Promise<{ error?: string; clave?: string; aviso?: string }> {
  if (!(await exigirGestorCuentas())) return { error: SIN_PERMISO };
  if (!esUuid(cuentaId)) return { error: "Cuenta no válida." };
  const supabase = createServiceClient();
  const { data } = await supabase.from("despacho_repartidores").select("usuario_id, nombre").eq("id", cuentaId).maybeSingle();
  if (!data) return { error: "La cuenta ya no existe." };
  const clave = claveTemporal();
  const { error } = await supabase.auth.admin.updateUserById(data.usuario_id as string, { password: clave, app_metadata: { clave_temporal: true } });
  if (error) return { error: "No se pudo cambiar la clave." };
  const fallaSesiones = (await cerrarSesionesDe(data.usuario_id as string)).error ?? null;
  await registrarAuditoria({
    accion: "generar_contrasena_temporal",
    entidad: "despacho_repartidores",
    entidadId: data.usuario_id as string,
    detalle: `Clave temporal nueva para ${data.nombre} (repartidor); ${fallaSesiones ? `no se pudieron cerrar sus sesiones (${fallaSesiones})` : "se cerraron sus sesiones abiertas"}`,
  });
  const aviso = avisoTrasClaveNueva(fallaSesiones);
  return aviso ? { clave, aviso } : { clave };
}

/**
 * Corrige el nombre, el repartidor o el correo de una cuenta (31 dic 2026). El correo nuevo cambia también el de entrada (la clave sigue igual) y se
 * cierran sus sesiones; no puede ser de alguien del equipo ni de otro delivery.
 */
export async function editarCuentaRepartidor(cuentaId: string, courierElegido: string, nombre: string, email: string): Promise<{ error?: string; aviso?: string }> {
  if (!(await exigirGestorCuentas())) return { error: SIN_PERMISO };
  if (!esUuid(cuentaId)) return { error: "Cuenta no válida." };
  const { principal } = await listasDelEspacio();
  const courier = principal ? String(courierElegido ?? "") : nombreDeLista(courierElegido);
  const correo = String(email ?? "").trim().toLowerCase();
  const nombreLimpio = String(nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!nombreLimpio) return { error: "Falta el nombre." };
  if (!CORREO.test(correo)) return { error: "Escribe un correo válido." };
  const supabase = createServiceClient();
  const { data: antes } = await supabase.from("despacho_repartidores").select("usuario_id, courier, nombre, email").eq("id", cuentaId).maybeSingle();
  if (!antes) return { error: "La cuenta ya no existe." };
  // El repartidor: el de la lista (o el mismo que ya tenía, aunque ya no salga en ella).
  if (courier !== antes.courier && (principal ? !(await repartidoresDelPrincipal()).includes(courier) : !courier)) return { error: principal ? "Elige el repartidor de la lista." : "Escribe el nombre del repartidor en Envíos Delivery." };
  const cambiaCorreo = correo !== String(antes.email).toLowerCase();
  if (cambiaCorreo) {
    const { count: esDelEquipo } = await supabase.from("perfiles").select("id", { count: "exact", head: true }).ilike("email", correo);
    if ((esDelEquipo ?? 0) > 0) return { error: "Ese correo es de una persona del equipo. Usa otro para el repartidor." };
    const { count: otraCuenta } = await supabase.from("despacho_repartidores").select("id", { count: "exact", head: true }).ilike("email", correo).neq("id", cuentaId);
    if ((otraCuenta ?? 0) > 0) return { error: "Ese correo ya es de otro delivery." };
    const { error } = await supabase.auth.admin.updateUserById(antes.usuario_id as string, { email: correo, email_confirm: true });
    if (error) return { error: error.message.toLowerCase().includes("already") ? "Ya existe una cuenta con ese correo." : "No se pudo cambiar el correo." };
  }
  const { error } = await supabase.from("despacho_repartidores").update({ courier, nombre: nombreLimpio, email: correo }).eq("id", cuentaId);
  if (error) return { error: cambiaCorreo ? "El correo de entrada ya cambió, pero no se pudo guardar el resto. Vuelve a guardar." : "No se pudo guardar." };
  const fallaSesiones = cambiaCorreo ? ((await cerrarSesionesDe(antes.usuario_id as string)).error ?? null) : null;
  await registrarAuditoria({
    accion: "editar_usuario",
    entidad: "despacho_repartidores",
    entidadId: antes.usuario_id as string,
    detalle: `Cuenta del panel del repartidor: ${nombreLimpio}`,
    antes: { Nombre: antes.nombre, Repartidor: antes.courier, Correo: antes.email },
    despues: { Nombre: nombreLimpio, Repartidor: courier, Correo: correo },
  });
  revalidatePath("/despacho-ciudad/repartidores");
  return fallaSesiones ? { aviso: `Quedó, pero no se pudieron cerrar sus sesiones abiertas (${fallaSesiones}).` } : {};
}

/** Desactiva o reactiva la cuenta: desactivada, queda fuera del panel, se le bloquea el ingreso y se cierran sus sesiones. */
export async function cambiarCuentaRepartidorActiva(cuentaId: string, activo: boolean): Promise<{ error?: string; aviso?: string }> {
  if (!(await exigirGestorCuentas())) return { error: SIN_PERMISO };
  if (!esUuid(cuentaId) || typeof activo !== "boolean") return { error: "Cuenta no válida." };
  const supabase = createServiceClient();
  if (activo) {
    const { data: cuenta } = await supabase.from("despacho_repartidores").select("usuario_id").eq("id", cuentaId).maybeSingle();
    if (!cuenta) return { error: "La cuenta ya no existe." };
    const desbloqueo = await bloquearIngreso(cuenta.usuario_id as string, false);
    if (desbloqueo.error) return { error: `No se pudo reactivar: ${desbloqueo.error}. Inténtalo de nuevo.` };
  }
  const { data, error } = await supabase.from("despacho_repartidores").update({ activo }).eq("id", cuentaId).select("usuario_id, nombre").maybeSingle();
  if (error || !data) return { error: "No se pudo cambiar la cuenta." };
  const salida = activo ? null : await sacarDelSistema(data.usuario_id as string);
  await registrarAuditoria({
    accion: activo ? "editar_usuario" : "suspender_usuario",
    entidad: "despacho_repartidores",
    entidadId: data.usuario_id as string,
    detalle: `Cuenta del panel del repartidor: ${data.nombre}${salida ? ` (${detalleSalida(salida)})` : ""}`,
    antes: { Estado: activo ? "Desactivada" : "Activa" },
    despues: { Estado: activo ? "Activa" : "Desactivada" },
  });
  revalidatePath("/despacho-ciudad/repartidores");
  const aviso = salida ? avisoTrasSuspender(salida) : null;
  return aviso ? { aviso } : {};
}

/** Soporte valida el cierre de un repartidor (o lo devuelve con una nota para que lo corrija y lo vuelva a enviar). */
export async function revisarCierre(cierreId: string, validar: boolean, nota: string): Promise<{ error?: string }> {
  // El cierre lleva el efectivo de todas las tiendas: solo quien ve toda la empresa, como Control de envíos (revisión de seguridad, 30 nov 2026).
  const acceso = await exigirAcceso({ modulo: "despacho-ciudad-control", escritura: true, todaLaEmpresa: true });
  if (!acceso.usuario) return { error: acceso.error };
  const { usuario } = acceso;
  if (!esUuid(cierreId)) return { error: "Cierre no válido." };
  const texto = String(nota ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!validar && !texto) return { error: "Escribe qué tiene que corregir." };
  const supabase = createServiceClient();
  const { data: c } = await supabase.from("despacho_cierres").select("id, courier, dia, estado").eq("id", cierreId).maybeSingle();
  if (!c) return { error: "Ese cierre ya no existe." };
  if (c.estado !== "enviado") return { error: c.estado === "validado" ? "Ese cierre ya está validado." : "Ese cierre está devuelto: espera que lo vuelva a enviar." };
  const { error } = await supabase
    .from("despacho_cierres")
    .update({ estado: validar ? "validado" : "devuelto", nota: validar ? null : texto, revisado_por: usuario.id, revisado_por_nombre: usuario.nombre ?? usuario.email, revisado_en: new Date().toISOString() })
    .eq("id", cierreId)
    .eq("estado", "enviado");
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: validar ? "validar_cierre_repartidor" : "devolver_cierre_repartidor", entidad: "despacho_cierres", entidadId: cierreId, detalle: `${c.courier} · ${c.dia}${validar ? "" : `: ${texto}`}` });
  revalidatePath("/despacho-ciudad");
  revalidatePath("/repartidor/cierre");
  return {};
}

/**
 * «El cliente pagó por adelantado» desde la app (31 dic 2026): el interruptor. Apagado (siguen con el grupo de WhatsApp), solo el usuario de prueba (los
 * avisos, solo a administradores) o todos (hacia el 18 ene 2027). Solo administradores.
 */
export async function cambiarModoAdelanto(modo: string): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || usuario.vistaPrevia || !esAdministrador(usuario)) return { error: "Solo un administrador lo cambia." };
  if (modo !== "apagado" && modo !== "prueba" && modo !== "todos") return { error: "Elige una opción." };
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("mon_config").update({ adelanto_app: modo }).eq("id", 1).select("id");
  if (error) return { error: "Falta correr en Supabase la migración 1276 (pago por adelantado)." };
  if (!data?.length) return { error: "No se encontró la configuración de Envíos Delivery." };
  await registrarAuditoria({ accion: "cambiar_pago_adelantado_app", entidad: "mon_config", entidadId: "1", detalle: `Pago por adelantado desde la app: ${modo}` });
  revalidatePath("/despacho-ciudad/repartidores");
  revalidatePath("/repartidor");
  return {};
}
