"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { alcanceInventario, SOLO_A_CARGO } from "@/lib/permisos/inventario";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { RESERVA_AL_CONFIRMAR_HABILITADA } from "@/lib/wms/wms-activo";
import { conciliarSalidasVenta, tiendasConBodega, type ResumenConciliacion } from "@/lib/wms/salidas-venta-servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResultadoSalidas = { error?: string; mensaje?: string };

async function tiendaPermitida(unidadId: unknown) {
  const usuario = await requireModuloEscritura("inventario");
  if (alcanceInventario(usuario) !== "total") return { error: SOLO_A_CARGO } as const;
  if (typeof unidadId !== "string" || !UUID.test(unidadId)) return { error: "Tienda no válida." } as const;
  const supabase = createServiceClient();
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === unidadId);
  if (tienda && !puedeVerUnidad(usuario.tiendasPermitidas, tienda.unidadId)) return { error: "No tienes acceso a esa tienda." } as const;
  if (!tienda) return { error: "Esa tienda todavía no tiene bodega en el WMS." } as const;
  if (!(await puedeVerBodega(supabase, usuario.paisesPermitidos, tienda.bodegaId))) return { error: "No tienes acceso al país de esa bodega." } as const;
  return { usuario, supabase, tienda } as const;
}

function textoResumen(r: ResumenConciliacion, modo: "sombra" | "activo"): string {
  const partes = modo === "activo" ? [`${r.descontadas} descontados`, `${r.liberadas} reservas liberadas`, `${r.simuladas} sin contar`] : [`${r.descontadas} descontados`, `${r.simuladas} sin contar, solo anotados`];
  if (r.reservadas) partes.push(`${r.reservadas} reservados al asignar`);
  partes.push(`${r.conProblema} con problema`);
  return partes.join(" · ");
}

/** Revisa ahora los pedidos que salieron de esa tienda (lo ya contado se descuenta; lo que no se ha contado solo se anota). */
export async function revisarSalidasAhora(unidadId: unknown): Promise<ResultadoSalidas> {
  const a = await tiendaPermitida(unidadId);
  if ("error" in a) return { error: a.error };
  const r = await conciliarSalidasVenta(a.supabase, a.tienda.unidadId);
  revalidatePath("/inventario/salidas-venta");
  if (r.errores.length) return { error: `Revisé, pero ${r.errores.length} fallaron: ${r.errores[0]}`.slice(0, 300) };
  return { mensaje: `Revisado. ${textoResumen(r, a.tienda.modo)}.` };
}

/**
 * Pasa una tienda de «sombra» a «activo» (además de descontar lo contado, reserva al confirmar y libera al cancelar) o la devuelve a «sombra».
 * Al activar corre la revisión en el momento, para que el inventario quede al día.
 */
export async function cambiarModoSalidas(unidadId: unknown, modo: unknown): Promise<ResultadoSalidas> {
  if (modo !== "sombra" && modo !== "activo") return { error: "Modo no válido." };
  // Apagado hasta que termine la reportería (24 dic 2026): reservar al confirmar no se puede encender todavía. Volver a «sombra» siempre se puede.
  if (modo === "activo" && !RESERVA_AL_CONFIRMAR_HABILITADA) return { error: "Reservar al confirmar todavía no se puede activar: está apagado hasta que termine la reportería." };
  const a = await tiendaPermitida(unidadId);
  if ("error" in a) return { error: a.error };
  if (a.tienda.modo === modo) return { mensaje: "Ya estaba así." };
  const { error } = await a.supabase.from("wms_tienda_bodega").update({ modo, actualizado_en: new Date().toISOString() }).eq("unidad_id", a.tienda.unidadId);
  if (error) return { error: "No se pudo cambiar el modo." };
  await registrarAuditoria({ accion: modo === "activo" ? "activar_salidas_venta" : "pausar_salidas_venta", entidad: "wms_tienda_bodega", entidadId: a.tienda.unidadId, detalle: `${a.tienda.nombre} → ${a.tienda.bodega}: ${modo === "activo" ? "reserva al confirmar y descuenta lo contado" : "descuenta lo contado, sin reservar al confirmar"}, desde ${a.tienda.desde}` });
  let texto = modo === "activo" ? "Reserva al confirmar activada." : "Sin reserva al confirmar: se sigue descontando lo contado.";
  if (modo === "activo") {
    const r = await conciliarSalidasVenta(a.supabase, a.tienda.unidadId);
    texto = `Reserva al confirmar activada. ${textoResumen(r, "activo")}.`;
    if (r.errores.length) {
      revalidatePath("/inventario/salidas-venta");
      return { error: `Quedó activo, pero ${r.errores.length} pedidos fallaron: ${r.errores[0]}`.slice(0, 300) };
    }
  }
  revalidatePath("/inventario/salidas-venta");
  return { mensaje: texto };
}
