import "server-only";

import type { UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El pedido y su tienda, solo si la persona puede verlos (sus tiendas y sus países). El módulo lo revisa antes quien llama. */
export async function pedidoVisible(usuario: UsuarioActual, ordenId: string) {
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." } as const;
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, etiquetas, estado_pago, estado_entrega, pago_anticipado_en, acreditado_en, total, unidad_id, fin_unidades(nombre, pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." } as const;
  // Cada persona solo en sus tiendas (17 nov 2026): un pedido de otra tienda es como si no existiera.
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." } as const;
  // Y solo en sus países (revisión semanal de seguridad, 23 nov 2026): un pedido de otro país tampoco existe.
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, unidad.pais_id))) return { error: "No se encontró el pedido." } as const;

  const { data: tiendas, error: eT } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify").eq("pais_id", unidad.pais_id);
  if (eT) return { error: /escribe_shopify/.test(eT.message) ? "Falta correr en Supabase la migración 0337 (escribir etiquetas en Shopify)." : "No se pudo leer la tienda." } as const;
  const tienda = (tiendas ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre));
  return { supabase, o, unidad, tienda } as const;
}
