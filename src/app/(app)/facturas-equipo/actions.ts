"use server";

// Facturas del equipo (migración 1033). Cada persona con el módulo `facturas-equipo` conecta su Gmail y lee sus correos; quien
// tiene `revisar-facturas` (María José) verifica cada factura y la pasa al libro, la devuelve o la descarta, y maneja las
// suscripciones. Pasar al libro pide además poder modificar el Libro de movimientos y ver la tienda elegida.

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { sinAccesoAUnidades } from "@/lib/finanzas/acceso-tienda";
import { BUCKET_COMPROBANTES } from "@/lib/finanzas/comprobantes-servidor";
import { configGmail, desconectarGmail } from "@/lib/finanzas/facturas-gmail";
import { leerTandaDeCorreos, registrarFacturaEnLibro, type ResultadoLectura } from "@/lib/finanzas/facturas-procesar";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

const MODULO = "facturas-equipo";
const REVISA = "revisar-facturas";
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const nombreDe = (u: UsuarioActual) => u.nombre || u.email;
const revisa = (u: UsuarioActual) => u.modulos.includes(REVISA) && !u.modulosSoloLectura.includes(REVISA);
const revalidar = () => revalidatePath("/facturas-equipo", "layout");

/** «Leer mis correos» de uno de los correos de la persona: una tanda (la pantalla vuelve a llamar mientras queden). */
export async function leerMisCorreos(conexionId: string): Promise<ResultadoLectura | { error: string }> {
  try {
    const u = await requireModuloEscritura(MODULO);
    if (!esUuid(conexionId)) return { error: "Correo no válido." };
    const r = await leerTandaDeCorreos(createServiceClient(), { id: u.id, nombre: nombreDe(u) }, conexionId);
    if (!("error" in r) && (r.encontradas || r.registradasSolas)) {
      await registrarAuditoria({ accion: "leer_correos_facturas", entidad: "fac_facturas", detalle: `${r.revisados} correos revisados: ${r.encontradas} facturas nuevas${r.registradasSolas ? `, ${r.registradasSolas} entraron solas al libro` : ""}` });
    }
    revalidar();
    return r;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron leer los correos." };
  }
}

/** «Desconectar» uno de los correos de la persona: revoca el permiso en Google y lo borra; lo ya leído queda. */
export async function desconectarMiCorreo(conexionId: string): Promise<{ error?: string }> {
  try {
    const u = await requireModuloEscritura(MODULO);
    if (!esUuid(conexionId)) return { error: "Correo no válido." };
    const r = await desconectarGmail(createServiceClient(), configGmail(), u.id, conexionId);
    if (r.error) return { error: r.error };
    await registrarAuditoria({ accion: "desconectar_correo_facturas", entidad: "fac_gmail", entidadId: conexionId, detalle: `Desconectó ${r.correo ?? "un correo"} de Facturas del equipo` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo desconectar." };
  }
}

/** Ver el PDF de una factura (enlace de 5 minutos): quien la recibió o quien revisa. */
export async function verPdfFactura(id: string): Promise<{ url: string } | { error: string }> {
  try {
    const u = await getUsuarioActual();
    if (!u || !u.modulos.includes(MODULO)) return { error: "Sin acceso." };
    if (!esUuid(id)) return { error: "Factura no válida." };
    const supabase = createServiceClient();
    const { data: f } = await supabase.from("fac_facturas").select("usuario_id, archivo_ruta").eq("id", id).maybeSingle();
    if (!f || (f.usuario_id !== u.id && !revisa(u))) return { error: "Sin acceso a esa factura." };
    if (!f.archivo_ruta) return { error: "Esta factura llegó sin PDF." };
    const { data, error } = await supabase.storage.from(BUCKET_COMPROBANTES).createSignedUrl(f.archivo_ruta as string, 300);
    if (error || !data) return { error: "No se pudo abrir el PDF." };
    return { url: data.signedUrl };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo abrir el PDF." };
  }
}

export interface Verificacion {
  id: string;
  unidadId: string;
  tipoId: string;
  cuentaId: string | null;
  mes: string;
  fechaPago: string | null;
  monto: number;
  descripcion: string;
  enEerr: boolean;
  enFlujo: boolean;
  /** Encender «Registrar solas las próximas» de su suscripción. */
  registrarSolo: boolean;
}

/** «Verificar y pasar al libro»: crea el movimiento con el PDF de comprobante. */
export async function verificarFactura(v: Verificacion): Promise<{ aviso?: string } | { error: string }> {
  try {
    const u = await requireModuloEscritura(REVISA);
    await requireModuloEscritura("libro-movimientos");
    if (!esUuid(v.id) || !esUuid(v.unidadId) || !esUuid(v.tipoId) || (v.cuentaId !== null && !esUuid(v.cuentaId))) return { error: "Elige la tienda y el tipo." };
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.mes)) return { error: "Elige el mes." };
    if (v.fechaPago !== null && !FECHA.test(v.fechaPago)) return { error: "Fecha de pago inválida." };
    const monto = Math.round(Number(v.monto) * 100) / 100;
    if (!Number.isFinite(monto) || monto <= 0 || monto > 100_000_000) return { error: "El monto debe ser mayor a cero." };
    const descripcion = String(v.descripcion ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!descripcion) return { error: "Falta la descripción." };
    const acceso = await sinAccesoAUnidades([v.unidadId]);
    if (acceso) return { error: acceso };
    const supabase = createServiceClient();
    const [t, un] = await Promise.all([
      supabase.from("fin_tipos").select("nombre").eq("id", v.tipoId).maybeSingle(),
      supabase.from("fin_unidades").select("nombre").eq("id", v.unidadId).maybeSingle(),
    ]);
    if (!t.data || !un.data) return { error: "La tienda o el tipo no existen." };
    const r = await registrarFacturaEnLibro(
      supabase,
      v.id,
      { unidadId: v.unidadId, tipoId: v.tipoId, cuentaId: v.cuentaId, enEerr: v.enEerr === true, enFlujo: v.enFlujo === true, mes: v.mes, fechaPago: v.fechaPago, monto, descripcion },
      { id: u.id, nombre: nombreDe(u) },
    );
    if ("error" in r) return r;
    const { data: f } = await supabase.from("fac_facturas").select("suscripcion_id").eq("id", v.id).maybeSingle();
    if (f?.suscripcion_id) {
      await supabase.from("fac_suscripciones").update({ registrar_solo: v.registrarSolo === true, registrar_solo_por: v.registrarSolo ? u.id : null }).eq("id", f.suscripcion_id);
    }
    await registrarAuditoria({
      accion: "verificar_factura_equipo",
      entidad: "fin_movimientos",
      entidadId: r.movimientoId,
      detalle: `Factura verificada al libro: ${descripcion} · ${un.data.nombre} · ${t.data.nombre} · $${monto.toFixed(2)} (${v.mes})${v.registrarSolo ? " · las próximas entran solas" : ""}`,
    });
    revalidar();
    revalidatePath("/libro-movimientos", "layout");
    return r.aviso ? { aviso: r.aviso } : {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo verificar." };
  }
}

/** Devolver (a quien la recibió, con la nota de qué falta) o descartar (no es un gasto nuestro, repetida…). */
export async function decidirFactura(id: string, decision: "devolver" | "descartar" | "reabrir", nota: string): Promise<{ error?: string }> {
  try {
    const u = await requireModuloEscritura(REVISA);
    if (!esUuid(id)) return { error: "Factura no válida." };
    if (decision !== "devolver" && decision !== "descartar" && decision !== "reabrir") return { error: "Decisión no válida." };
    const texto = String(nota ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (decision === "devolver" && !texto) return { error: "Escribe qué falta para que la persona lo arregle." };
    const supabase = createServiceClient();
    const { data: f } = await supabase.from("fac_facturas").select("estado, servicio, total, suscripcion_id").eq("id", id).maybeSingle();
    if (!f) return { error: "La factura no existe." };
    if (f.estado === "en_libro") return { error: "Ya está en el libro: para quitarla, anula el movimiento en el libro." };
    const estado = decision === "devolver" ? "devuelta" : decision === "descartar" ? "descartada" : "por_revisar";
    const ahora = new Date().toISOString();
    const { error } = await supabase
      .from("fac_facturas")
      .update({ estado, nota: texto || null, revisado_por: u.id, revisado_por_nombre: nombreDe(u), revisado_en: ahora, actualizado_en: ahora })
      .eq("id", id);
    if (error) return { error: error.message };
    await registrarAuditoria({ accion: "decidir_factura_equipo", entidad: "fac_facturas", entidadId: id, detalle: `${f.servicio ?? "Factura"} · $${Number(f.total ?? 0).toFixed(2)}: ${estado}${texto ? ` («${texto}»)` : ""}` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Cambiar una suscripción: registrar solas las próximas, activa (se dio de baja) y una nota. */
export async function cambiarSuscripcion(id: string, cambio: { registrarSolo?: boolean; activa?: boolean; notas?: string }): Promise<{ error?: string }> {
  try {
    const u = await requireModuloEscritura(REVISA);
    if (!esUuid(id)) return { error: "Suscripción no válida." };
    const supabase = createServiceClient();
    const { data: s } = await supabase.from("fac_suscripciones").select("servicio, correo_cuenta, unidad_id, tipo_id").eq("id", id).maybeSingle();
    if (!s) return { error: "La suscripción no existe." };
    const fila: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
    if (typeof cambio.registrarSolo === "boolean") {
      if (cambio.registrarSolo && (!s.unidad_id || !s.tipo_id)) return { error: "Primero verifica una factura de este servicio: de ahí salen la tienda y el tipo." };
      fila.registrar_solo = cambio.registrarSolo;
      fila.registrar_solo_por = cambio.registrarSolo ? u.id : null;
    }
    if (typeof cambio.activa === "boolean") fila.activa = cambio.activa;
    if (typeof cambio.notas === "string") fila.notas = cambio.notas.replace(/\s+/g, " ").trim().slice(0, 500) || null;
    const { error } = await supabase.from("fac_suscripciones").update(fila).eq("id", id);
    if (error) return { error: error.message };
    await registrarAuditoria({ accion: "cambiar_suscripcion_equipo", entidad: "fac_suscripciones", entidadId: id, detalle: `${s.servicio} (${s.correo_cuenta}): ${JSON.stringify(cambio)}` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}
