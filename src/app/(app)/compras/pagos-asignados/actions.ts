"use server";

import { revalidatePath } from "next/cache";
import { hoyPanama } from "@/lib/af4/fecha";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual } from "@/lib/auth";
import { esPagoFinanzas, revisarMarcarPagados } from "@/lib/compras/pagos-finanzas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { esUuid } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoACompras } from "../acceso-compras";
import { numeroOC } from "../def-compras";
import { permisosDePagos } from "./datos";

const RUTA = "/compras/pagos-asignados";
const dinero = (n: number) => `$${n.toLocaleString("es-PA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Finanzas (María José, Andreina o Yanixia) marca pagados uno o varios pagos de su lista (5 dic 2026, pedido de Hernán: «Majo lo marca pagado»): cada uno con su monto y todos el mismo día. Solo los que siguen asignados a
 * Finanzas; uno que ya estaba marcado no se repite. No cambia la etapa ni «Pagado a Proveedor» de la compra. Devuelve el error como valor.
 */
export async function marcarPagadosFinanzas(pagos: unknown, dia: unknown): Promise<{ error?: string; marcados?: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes marcar pagos." };
  const revisado = revisarMarcarPagados(pagos, dia, hoyPanama());
  if ("error" in revisado) return revisado;

  const ids = [...new Set(revisado.pagos.map((p) => p.compraId))];
  if (!permisos.todas) {
    const sinAcceso = await sinAccesoACompras(ids, usuario);
    if (sinAcceso) return { error: sinAcceso };
  }
  const { data: compras, error } = await supabase.from("wms_compras").select("id, numero, pago1_quien, pago2_quien, anulada_en").in("id", ids);
  if (error) return { error: "No se pudo leer las compras." };
  const porId = new Map(((compras ?? []) as { id: string; numero: number | null; pago1_quien: string | null; pago2_quien: string | null; anulada_en: string | null }[]).map((c) => [c.id, c]));
  for (const p of revisado.pagos) {
    const c = porId.get(p.compraId);
    if (!c || c.anulada_en) return { error: "Una de las compras ya no existe o está anulada." };
    if (!esPagoFinanzas(p.pago === 1 ? c.pago1_quien : c.pago2_quien)) return { error: `El ${p.pago === 1 ? "primer" : "segundo"} pago de ${c.numero == null ? "una compra" : numeroOC(c.numero)} ya no está asignado a Finanzas.` };
  }

  const nombre = usuario.nombre || usuario.email;
  const { data: guardados, error: errGuardar } = await supabase
    .from("compras_pagos_finanzas")
    .upsert(
      revisado.pagos.map((p) => ({ compra_id: p.compraId, pago: p.pago, monto: p.monto, dia: revisado.dia, pagado_por: usuario.id, pagado_por_nombre: nombre })),
      { onConflict: "compra_id,pago", ignoreDuplicates: true },
    )
    .select("compra_id, pago, monto");
  if (errGuardar) return { error: errGuardar.message.includes("compras_pagos_finanzas") ? "Falta correr la migración 1005 en Supabase." : "No se pudo guardar." };
  const nuevos = (guardados ?? []) as { compra_id: string; pago: number; monto: number | string }[];
  if (nuevos.length) {
    await registrarAuditoria({
      accion: "pago_finanzas_compras",
      entidad: "wms_compras",
      detalle: `Pagado por Finanzas el ${revisado.dia}: ${nuevos
        .map((n) => {
          const c = porId.get(n.compra_id);
          return `${c?.numero == null ? "OC" : numeroOC(c.numero)} (${n.pago === 1 ? "1.er pago" : "2.º pago"}, ${dinero(Number(n.monto))})`;
        })
        .join(", ")}`.slice(0, 2000),
    });
  }
  revalidatePath(RUTA);
  return { marcados: nuevos.length };
}

/** Quita la marca de pagado (se equivocó): quien la puso o un administrador. Vuelve a su lista. */
export async function deshacerPagoFinanzas(id: string): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "Vuelve a iniciar sesión." };
  if (!esUuid(id)) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const permisos = await permisosDePagos(supabase, usuario);
  if (!permisos.puedeMarcar) return { error: "No puedes cambiar pagos." };
  const { data: marca } = await supabase.from("compras_pagos_finanzas").select("id, compra_id, pago, monto, dia, pagado_por").eq("id", id).maybeSingle();
  if (!marca) return { error: "Ese pago ya no está marcado." };
  if (!esAdministrador(usuario) && marca.pagado_por !== usuario.id) return { error: "Solo quien lo marcó (o un administrador) puede deshacerlo." };
  const { error } = await supabase.from("compras_pagos_finanzas").delete().eq("id", id);
  if (error) return { error: "No se pudo deshacer." };
  const { data: c } = await supabase.from("wms_compras").select("numero").eq("id", marca.compra_id).maybeSingle();
  await registrarAuditoria({
    accion: "deshacer_pago_finanzas_compra",
    entidad: "wms_compras",
    entidadId: marca.compra_id,
    detalle: `Se quitó la marca de pagado por Finanzas: ${c?.numero == null ? "OC" : numeroOC(c.numero)}, ${marca.pago === 1 ? "1.er pago" : "2.º pago"} (${dinero(Number(marca.monto))} el ${marca.dia})`,
  });
  revalidatePath(RUTA);
  return {};
}

/** Cuántos pagos asignados a Finanzas esperan (el globo de la pestaña «Pagos asignados»). null si la persona no tiene Compras o no ve los montos. */
export async function contarPagosAsignados(): Promise<number | null> {
  const usuario = await getUsuarioActual();
  if (!usuario?.modulos.includes("compras")) return null;
  try {
    const { cargarPanelPagos } = await import("./datos");
    const panel = await cargarPanelPagos(createServiceClient(), usuario);
    return panel.verMontos ? panel.primeros.length + panel.recibida.length : null;
  } catch {
    return null;
  }
}
