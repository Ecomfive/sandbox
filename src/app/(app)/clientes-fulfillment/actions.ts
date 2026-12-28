"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { guardarOrdenesShopify } from "@/lib/finanzas/sincronizar-shopify";
import { enlazarSinPedido } from "@/lib/monday/sincronizar";
import { puedeVerPaisId, SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { unidadesDeClientes } from "@/lib/tienda/clientes-fulfillment";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { letrasDePedido, ordenesDeCsv } from "@/lib/tienda/pedidos-csv";

const RUTA = "/clientes-fulfillment";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Supabase = ReturnType<typeof createServiceClient>;

/**
 * El cliente al que se le suben pedidos: tiene que poder modificar «Clientes de fulfillment», ver su país y su tienda, y la tienda tiene que ser de un
 * cliente (nunca una nuestra) sin su Shopify conectado: conectado, sus pedidos llegan solos y un archivo viejo los devolvería atrás.
 */
async function clientePorSubir(supabase: Supabase, tiendaId: string): Promise<{ nombre: string; unidades: string[] } | { error: string }> {
  let u;
  try {
    u = await requireModuloEscritura("clientes-fulfillment");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No tienes permiso para esto." };
  }
  if (!UUID.test(String(tiendaId))) return { error: "Cliente no válido." };
  const { data: t } = await supabase.from("tiendas").select("id, nombre, estado, pais_id").eq("id", tiendaId).maybeSingle();
  if (!t) return { error: "No se encontró el cliente." };
  if (!(await puedeVerPaisId(supabase, u.paisesPermitidos, t.pais_id as string))) return { error: SIN_ACCESO_PAIS };
  const sinAcceso = await sinAccesoATiendas(supabase, [t.id as string]);
  if (sinAcceso) return { error: sinAcceso };
  const nombre = t.nombre as string;
  const unidades = (await unidadesDeClientes(supabase)).filter((x) => mismaTiendaUnidad(nombre, x.nombre)).map((x) => x.id);
  if (!unidades.length) return { error: `${nombre} no está marcado como cliente de fulfillment.` };
  if (t.estado === "conectada") return { error: `El Shopify de ${nombre} ya está conectado: sus pedidos llegan solos.` };
  return { nombre, unidades };
}

/** Guarda un grupo de pedidos del archivo (la pantalla los manda de a `LOTE_PEDIDOS_CSV`) por el mismo camino que los de Shopify. No escribe en Shopify ni le escribe a nadie. */
export async function subirPedidosCliente(tiendaId: string, pedidos: unknown): Promise<{ nuevos: number; actualizados: number } | { error: string }> {
  const supabase = createServiceClient();
  const cliente = await clientePorSubir(supabase, tiendaId);
  if ("error" in cliente) return cliente;
  const { data: ultimo, error } = await supabase.from("ven_ordenes").select("numero").in("unidad_id", cliente.unidades).order("fecha", { ascending: false }).order("numero", { ascending: false }).limit(1);
  if (error) return { error: "No se pudieron revisar los pedidos del cliente. Vuelve a intentarlo." };
  const ordenes = ordenesDeCsv(cliente.nombre, pedidos, ultimo?.length ? letrasDePedido(String(ultimo[0].numero)) : null);
  if ("error" in ordenes) return ordenes;
  try {
    const r = await guardarOrdenesShopify(supabase, ordenes);
    return { nuevos: r.nuevas, actualizados: r.actualizadas + r.soloEstado };
  } catch (e) {
    console.error("[clientes-fulfillment] subir pedidos", e instanceof Error ? e.message : e);
    return { error: "No se pudo guardar este grupo de pedidos. Vuelve a subir el archivo: lo que ya entró no se repite." };
  }
}

/** Al terminar: une las entregas de Monday que estaban sin pedido y dice cuántas de los últimos 7 días lo tienen ya. */
export async function terminarSubidaCliente(tiendaId: string, nuevos: number, actualizados: number): Promise<{ conPedido: number; sinPedido: number } | { error: string }> {
  const supabase = createServiceClient();
  const cliente = await clientePorSubir(supabase, tiendaId);
  if ("error" in cliente) return cliente;
  const n = (v: number) => Math.max(0, Math.floor(Number(v) || 0));
  await registrarAuditoria({ accion: "subir_pedidos_cliente", entidad: "tiendas", entidadId: tiendaId, detalle: `${cliente.nombre}: archivo de pedidos de Shopify, ${n(nuevos)} nuevos y ${n(actualizados)} actualizados` });
  try {
    await enlazarSinPedido(supabase, 45);
  } catch (e) {
    console.error("[clientes-fulfillment] unir entregas", e instanceof Error ? e.message : e);
    return { error: "Los pedidos quedaron guardados, pero no se pudieron unir a sus entregas ahora. Se unen solos en la próxima lectura de Monday." };
  }
  const desde = new Date(Date.now() - 7 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const contar = () => supabase.from("mon_despachos").select("item_id", { count: "exact", head: true }).in("unidad_id", cliente.unidades).eq("clase", "ciudad").is("archivado_en", null).gte("fecha_despacho", desde);
  const [con, sin] = await Promise.all([contar().not("orden_id", "is", null), contar().is("orden_id", null)]);
  revalidatePath(RUTA);
  revalidatePath("/tienda-pedidos");
  revalidatePath("/despacho-ciudad");
  return { conPedido: con.count ?? 0, sinPedido: sin.count ?? 0 };
}
