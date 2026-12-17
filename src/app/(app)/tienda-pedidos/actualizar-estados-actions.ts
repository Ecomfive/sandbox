"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { createServiceClient } from "@/lib/supabase/server";
import { actualizarMondayAhora } from "@/lib/monday/actualizar-ahora";

/** Sincroniza Monday desde la nube (con enfriamiento de 2 minutos) y actualiza las entregas en Pedidos de tienda. */
export async function actualizarMondayPedidos(): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await requireModuloEscritura("tienda-pedidos");
  const r = await actualizarMondayAhora(createServiceClient());
  if ("error" in r) return r;
  if (r.leido) {
    await registrarAuditoria({
      accion: "actualizar_monday_pedidos",
      entidad: "tiendas",
      entidadId: "monday",
      detalle: `Actualizó Monday desde Pedidos de tienda (${usuario.nombre || usuario.email})`,
    });
  }
  revalidatePath("/tienda-pedidos");
  return { ok: true, texto: r.texto };
}
