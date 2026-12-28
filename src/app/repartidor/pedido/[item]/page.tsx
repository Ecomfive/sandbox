import { notFound } from "next/navigation";
import { FichaPedidoRepartidor } from "@/components/repartidor/ficha-pedido";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { esDeLaCuenta } from "@/lib/despacho/cuenta-repartidor";
import { fechasRapidas, inicioSemana, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Panel del repartidor › ficha del pedido (pantalla 2 del prototipo aprobado), con «Entregado», «Pospuesto» y «Fallido». Solo un pedido de su ruta. */
export default async function PaginaPedidoRepartidor({ params, searchParams }: { params: Promise<{ item: string }>; searchParams: Promise<{ dia?: string; marcar?: string }> }) {
  const cuenta = await requireRepartidor();
  const { item } = await params;
  if (!/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(item)) notFound();
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("courier, fecha_despacho, clase, archivado_en").eq("item_id", item).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || fila.archivado_en || !fila.fecha_despacho || !esDeLaCuenta(cuenta, fila.courier as string | null)) notFound();
  // Solo la semana en curso (de lunes a hoy): cada lunes empieza de nuevo.
  const hoy = rangoDespacho(1).hoy;
  const dia = fila.fecha_despacho as string;
  if (dia < inicioSemana(hoy) || dia > hoy) notFound();
  const ruta = await cargarRuta(supabase, cuenta, dia);
  const pedido = ruta.pedidos.find((p) => p.itemId === item);
  if (!pedido) notFound();
  const { marcar } = await searchParams;
  return (
    <FichaPedidoRepartidor
      pedido={pedido}
      fechas={fechasRapidas(hoy)}
      volver={dia === hoy ? "/repartidor" : `/repartidor?dia=${dia}`}
      seMarca={puedeMarcar(dia, hoy)}
      delivery={cuenta.nombre.split(/\s+/)[0] || cuenta.nombre}
      marcar={marcar === "POSPUESTO" || marcar === "FALLIDO" ? marcar : null}
    />
  );
}
