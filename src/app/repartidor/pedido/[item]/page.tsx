import { notFound } from "next/navigation";
import { consultaDia } from "@/components/repartidor/consulta-dia";
import { FichaPedidoRepartidor } from "@/components/repartidor/ficha-pedido";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { cuentaDeFicha } from "@/lib/despacho/fichas-cuenta";
import { rangoDespacho } from "@/lib/despacho/datos";
import { esDeLaCuenta } from "@/lib/despacho/cuenta-repartidor";
import { fechasRapidas, primerDiaVisible, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { modoAdelanto } from "@/lib/despacho/adelanto-delivery-servidor";
import { adelantoActivoPara, esFinDeSemana } from "@/lib/despacho/pago-adelanto";
import { esCuentaPrueba } from "@/lib/despacho/practica";

export const dynamic = "force-dynamic";

/** Panel del repartidor › ficha del pedido (pantalla 2 del prototipo aprobado), con «Entregado», «Pospuesto» y «Fallido». Solo un pedido de su ruta. */
export default async function PaginaPedidoRepartidor({ params, searchParams }: { params: Promise<{ item: string }>; searchParams: Promise<{ dia?: string; marcar?: string }> }) {
  const cuenta = await requireRepartidor();
  const { item } = await params;
  if (!/^([0-9]{1,20}|S[0-9a-f]{32})$/.test(item)) notFound();
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_despachos").select("courier, fecha_despacho, clase, archivado_en").eq("item_id", item).maybeSingle();
  if (!fila || fila.clase !== "ciudad" || fila.archivado_en || !fila.fecha_despacho || !esDeLaCuenta(cuenta, fila.courier as string | null)) notFound();
  // Los días que deja ver el selector de fecha; los que ya no se marcan salen en solo lectura.
  const hoy = rangoDespacho(1).hoy;
  const dia = fila.fecha_despacho as string;
  if (dia < primerDiaVisible(hoy) || dia > hoy) notFound();
  // Su carga (Deimibel: Ciudad o Zona 5): al volver, se queda en esa ficha.
  const deFicha = cuentaDeFicha(cuenta, fila.courier as string | null);
  const ruta = await cargarRuta(supabase, deFicha, dia);
  const pedido = ruta.pedidos.find((p) => p.itemId === item);
  if (!pedido) notFound();
  // «El cliente pagó por adelantado» (31 dic 2026): apagado hasta encenderlo en Cuentas de repartidores.
  const adelantoActivo = adelantoActivoPara(await modoAdelanto(supabase), esCuentaPrueba(cuenta));
  const { marcar } = await searchParams;
  return (
    <FichaPedidoRepartidor
      pedido={pedido}
      fechas={fechasRapidas(hoy)}
      volver={`/repartidor${consultaDia(dia, hoy, cuenta.couriers.length > 1 ? deFicha.courier : null)}`}
      seMarca={puedeMarcar(dia, hoy)}
      delivery={cuenta.nombre.split(/\s+/)[0] || cuenta.nombre}
      marcar={marcar === "POSPUESTO" || marcar === "FALLIDO" ? marcar : null}
      adelantoActivo={adelantoActivo}
      finDeSemana={esFinDeSemana(Date.now())}
    />
  );
}
