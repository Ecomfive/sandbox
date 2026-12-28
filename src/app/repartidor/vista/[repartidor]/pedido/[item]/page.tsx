import { notFound } from "next/navigation";
import { FichaPedidoRepartidor } from "@/components/repartidor/ficha-pedido";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { rangoDespacho } from "@/lib/despacho/datos";
import { esDeLaCuenta } from "@/lib/despacho/cuenta-repartidor";
import { fechasRapidas, inicioSemana, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { baseVista, cuentaDeVista } from "../../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › ficha del pedido: las hojas de Entregado, Pospuesto y Fallido se abren, pero no guardan. */
export default async function PaginaVistaPedido({ params, searchParams }: { params: Promise<{ repartidor: string; item: string }>; searchParams: Promise<{ marcar?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const { item } = await params;
  if (!/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(item)) notFound();
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("courier, fecha_despacho, clase, archivado_en").eq("item_id", item).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || fila.archivado_en || !fila.fecha_despacho || !esDeLaCuenta(cuenta, fila.courier as string | null)) notFound();
  const hoy = rangoDespacho(1).hoy;
  const dia = fila.fecha_despacho as string;
  if (dia < inicioSemana(hoy) || dia > hoy) notFound();
  const ruta = await cargarRuta(supabase, cuenta, dia);
  const pedido = ruta.pedidos.find((p) => p.itemId === item);
  if (!pedido) notFound();
  const base = baseVista(cuenta.courier);
  const { marcar } = await searchParams;
  return (
    <FichaPedidoRepartidor
      pedido={pedido}
      fechas={fechasRapidas(hoy)}
      volver={dia === hoy ? base : `${base}?dia=${dia}`}
      seMarca={puedeMarcar(dia, hoy)}
      delivery={cuenta.nombre.split(/\s+/)[0] || cuenta.nombre}
      marcar={marcar === "POSPUESTO" || marcar === "FALLIDO" ? marcar : null}
    />
  );
}
