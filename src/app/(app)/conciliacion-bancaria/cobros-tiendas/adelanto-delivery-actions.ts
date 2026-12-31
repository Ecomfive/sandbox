"use server";

// Cobros de tiendas › «Pagos por adelantado de los deliverys» (31 dic 2026, pedido de María José): Conciliación responde y el delivery lo ve al momento en
// la ficha y en Mi ruta. Responde quien edita Cobros de tiendas, el respaldo (`cobros-adelanto-delivery`, Gabriela) o un administrador. No acredita nada:
// solo dice si el dinero entró. Lo del fin de semana ya se entregó: se marca si entró o no (si no, queda señalado con el pedido y el delivery).

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual } from "@/lib/auth";
import { MODULO_COBROS } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { hrefAdelanto, quitarAvisoAdelanto } from "@/lib/despacho/adelanto-delivery-servidor";
import { MODULO_RESPALDO_ADELANTO, esEstadoAdelanto, leerRespuestaAdelanto } from "@/lib/despacho/pago-adelanto";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";

const edita = (u: { modulos: string[]; modulosSoloLectura: string[] }, m: string) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m);

const TEXTO: Record<string, string> = { confirmado: "Pago confirmado", no_cayo: "El dinero no ha caído", en_proceso: "Transferencia en proceso" };

export async function responderPagoDelivery(itemId: string, decision: string, observacion: string): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || usuario.vistaPrevia) return { error: "No tienes permiso para responder estos pagos." };
  if (!esAdministrador(usuario) && !edita(usuario, MODULO_COBROS) && !edita(usuario, MODULO_RESPALDO_ADELANTO)) return { error: "No tienes permiso para responder estos pagos." };
  if (!/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(itemId)) return { error: "Ese pedido no existe." };
  const supabase = createServiceClient();
  const { data: fila, error: eFila } = await supabase.from("mon_despachos").select("item_id, adelanto_estado, adelanto_monto, numero_pedido").eq("item_id", itemId).maybeSingle();
  if (eFila) return { error: "Falta correr en Supabase la migración 1276 (pago por adelantado)." };
  if (!fila || !esEstadoAdelanto(fila.adelanto_estado)) return { error: "Ese pago ya no está." };
  const leido = leerRespuestaAdelanto(decision, observacion, fila.adelanto_estado);
  if ("error" in leido) return leido;
  const nombre = usuario.nombre ?? usuario.email;
  const ahora = new Date().toISOString();
  // En proceso todavía espera: se guarda quién respondió, pero vuelve a responderse cuando caiga.
  const { data: hecho, error } = await supabase
    .from("mon_despachos")
    .update({ adelanto_estado: leido.estado, adelanto_observacion: leido.observacion, adelanto_resuelto_por_nombre: nombre, adelanto_resuelto_en: ahora })
    .eq("item_id", itemId)
    .eq("adelanto_estado", fila.adelanto_estado)
    .select("item_id");
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  if (!hecho?.length) return { error: "Alguien ya lo respondió: recarga la página." };
  const monto = Number(fila.adelanto_monto ?? 0).toFixed(2);
  await supabase.from("despacho_actividad").insert({
    item_id: itemId,
    texto: `Pago por adelantado ($${monto}): ${TEXTO[leido.estado]}${leido.observacion ? ` · ${leido.observacion}` : ""}.`.slice(0, 500),
    autor_id: usuario.id,
    autor_nombre: nombre,
  });
  // Ya hubo respuesta: el aviso grande se quita a todos (con «en proceso» también: el delivery ya sabe que espera).
  await quitarAvisoAdelanto(supabase, hrefAdelanto(itemId));
  await registrarAuditoria({ accion: "responder_pago_delivery", entidad: "mon_despachos", entidadId: itemId, detalle: `#${String(fila.numero_pedido ?? "").replace(/^#/, "")} · $${monto} · ${TEXTO[leido.estado]}${leido.observacion ? ` · ${leido.observacion}` : ""}` });
  revalidatePath("/conciliacion-bancaria/cobros-tiendas");
  revalidatePath("/repartidor");
  return {};
}
