"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { createServiceClient } from "@/lib/supabase/server";
import { enlazarSinPedido, sincronizarMonday } from "@/lib/monday/sincronizar";
import { sincronizarTablerosExtra } from "@/lib/monday/tableros-extra";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";

const ENFRIAMIENTO_MS = 2 * 60_000;
let ultimaSyncMonday = 0;

/** Sincroniza Monday desde la nube (con enfriamiento de 2 minutos) y actualiza las entregas en Pedidos de tienda. */
export async function actualizarMondayPedidos(): Promise<{ ok: true; texto: string } | { error: string }> {
  const usuario = await requireModuloEscritura("tienda-pedidos");
  const ahora = Date.now();
  if (ahora - ultimaSyncMonday < ENFRIAMIENTO_MS) {
    const seg = Math.max(1, Math.ceil((ENFRIAMIENTO_MS - (ahora - ultimaSyncMonday)) / 1000));
    revalidatePath("/tienda-pedidos");
    return {
      ok: true,
      texto: `Monday ya se actualizó hace menos de 2 minutos (espera ${seg} s para volver a consultar).`,
    };
  }

  ultimaSyncMonday = ahora;
  const supabase = createServiceClient();
  const limite = Date.now() + 25_000;

  try {
    const r = await sincronizarMonday(supabase, limite, null);
    if (!r.pendiente) {
      await sincronizarTablerosExtra(supabase, limite).catch(() => "");
      await enlazarSinPedido(supabase).catch(() => 0);
      await actualizarEntregas(supabase, "Pedidos de tienda", Math.max(limite, Date.now() + 8_000)).catch(() => null);
      if (Date.now() < limite + 4_000) {
        await completarDatosEntrega(supabase, Math.max(limite, Date.now() + 4_000)).catch(() => 0);
      }
    }
    await registrarAuditoria({
      accion: "actualizar_monday_pedidos",
      entidad: "tiendas",
      entidadId: "monday",
      detalle: `Actualizó Monday desde Pedidos de tienda (${usuario.nombre || usuario.email})`,
    });
    revalidatePath("/tienda-pedidos");
    return {
      ok: true,
      texto: r.pendiente ? "Monday actualizado parcialmente (el resto sigue en la próxima lectura)." : "Monday actualizado.",
    };
  } catch (e) {
    ultimaSyncMonday = 0;
    return { error: e instanceof Error ? e.message : "No se pudo actualizar Monday." };
  }
}
