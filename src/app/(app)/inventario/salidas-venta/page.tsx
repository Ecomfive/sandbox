import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { alcanceInventario } from "@/lib/permisos/inventario";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { tiendasConBodega } from "@/lib/wms/salidas-venta-servidor";
import { PanelSalidasVenta, type FilaSalida, type TiendaVista } from "./panel-salidas";

export const metadata = { title: "Salidas por venta" };

export const dynamic = "force-dynamic";

/**
 * Inventario › Salidas por venta (21 dic 2026, pedido de Hernán: que el inventario se cuente desde el WMS y no tienda por tienda). Por cada tienda con bodega:
 * cuántos pedidos ya salieron del inventario, cuántos todavía no se pueden descontar porque sus productos no se han contado y cuáles no se pueden descontar y por qué
 * (línea sin SKU, SKU sin producto). Migración 1063.
 */
export default async function SalidasVentaPage() {
  const usuario = await requireModulo("inventario");
  const supabase = createServiceClient();

  const todas = await tiendasConBodega(supabase);
  const visibles: typeof todas = [];
  for (const t of todas) if (puedeVerUnidad(usuario.tiendasPermitidas, t.unidadId) && (await puedeVerBodega(supabase, usuario.paisesPermitidos, t.bodegaId))) visibles.push(t);

  const unidades = visibles.map((t) => t.unidadId);
  const control = unidades.length
    ? await traerTodasLasFilas<{ orden_id: string; unidad_id: string; estado: FilaSalida["estado"]; detalle: string | null; revisada_en: string; ven_ordenes: { numero: string } | { numero: string }[] | null }>((a, b) =>
        supabase.from("wms_venta_control").select("orden_id, unidad_id, estado, detalle, revisada_en, ven_ordenes(numero)").in("unidad_id", unidades).order("revisada_en", { ascending: false }).range(a, b),
      ).catch(() => [])
    : [];

  const nombreDe = new Map(visibles.map((t) => [t.unidadId, t.nombre]));
  const tiendas: TiendaVista[] = visibles.map((t) => {
    const propias = control.filter((c) => c.unidad_id === t.unidadId);
    return {
      unidadId: t.unidadId,
      nombre: t.nombre,
      bodega: t.bodega,
      desde: t.desde,
      modo: t.modo,
      descontadas: propias.filter((c) => c.estado === "descontada").length,
      simuladas: propias.filter((c) => c.estado === "simulada").length,
      conProblema: propias.filter((c) => c.estado === "con_problema").length,
    };
  });
  // Primero los problemas (hay que resolverlos), luego lo más reciente.
  const filas: FilaSalida[] = control
    .map((c) => ({ ordenId: c.orden_id, numero: (Array.isArray(c.ven_ordenes) ? c.ven_ordenes[0]?.numero : c.ven_ordenes?.numero) ?? "—", tienda: nombreDe.get(c.unidad_id) ?? "Tienda", estado: c.estado, detalle: c.detalle, revisadaEn: c.revisada_en }))
    .sort((a, b) => Number(b.estado === "con_problema") - Number(a.estado === "con_problema") || b.revisadaEn.localeCompare(a.revisadaEn))
    .slice(0, 300);

  return (
    <Pagina>
      <EncabezadoPagina titulo="Salidas por venta" oculto>
        Lo que sale de cada tienda se anota aquí. El descuento automático está apagado hasta que termine la reportería; entonces cada producto empezará a descontarse con su primer conteo.
      </EncabezadoPagina>
      <PanelSalidasVenta tiendas={tiendas} filas={filas} puedeCambiar={alcanceInventario(usuario) === "total"} />
    </Pagina>
  );
}
