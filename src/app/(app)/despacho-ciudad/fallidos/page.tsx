import Link from "next/link";
import { ListaFallidos } from "@/components/despacho/lista-fallidos";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { inicioSemanaPago } from "@/lib/despacho/control-envios";
import { rangoDespacho } from "@/lib/despacho/datos";
import { cargarFilasRango, cargarRevisiones } from "@/lib/despacho/datos-control";
import { fallidosPorDia } from "@/lib/despacho/fallidos";
import { sumarDias } from "@/lib/despacho/panel-repartidor";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata = { title: "Fallidos" };
export const dynamic = "force-dynamic";

/**
 * Envíos Delivery › Fallidos (30 dic 2026, pedido de María José): la auxiliar de despacho revisa que cada fallido tenga sus fotos antes de que el delivery se vaya. Solo se mira: se
 * aprueban en Control de envíos, que es donde está lo que se les paga. Esta semana de pago y la anterior.
 */
export default async function FallidosPage() {
  const usuario = await requireModulo("despacho-ciudad");
  const { hoy } = rangoDespacho(1);
  const desde = sumarDias(inicioSemanaPago(hoy), -7);
  const supabase = createServiceClient();
  const permitidas = await cargarTiendasPermitidas();
  const [todas, revisiones, suyas] = await Promise.all([
    cargarFilasRango(supabase, desde, hoy),
    cargarRevisiones(supabase, desde, hoy),
    // Con tiendas limitadas, solo los de las suyas.
    permitidas
      ? traerTodasLasFilas<{ item_id: string }>((a, b) =>
          supabase.from("mon_despachos").select("item_id").eq("clase", "ciudad").eq("estado", "FALLIDO").in("unidad_id", permitidas).gte("fecha_despacho", desde).lte("fecha_despacho", hoy).order("item_id").range(a, b),
        ).then((xs) => new Set(xs.map((x) => String(x.item_id))))
      : null,
  ]);
  const filas = suyas ? todas.filter((f) => suyas.has(f.itemId)) : todas;
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Fallidos" oculto>
        Revisa que cada fallido tenga sus fotos antes de que el delivery se vaya.
      </EncabezadoPagina>
      {usuario.modulos.includes("despacho-ciudad-control") && (
        <p className="m-0 text-sm">
          Se aprueban en <Link href="/despacho-ciudad/control" className="font-medium text-primario underline underline-offset-2">Control de envíos</Link>.
        </p>
      )}
      <ListaFallidos dias={fallidosPorDia(filas, revisiones)} hoy={hoy} />
    </Pagina>
  );
}
