import { PlanearDia } from "@/components/repartidor/planear-dia";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { diaLargo } from "@/lib/despacho/panel-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../../../dia";
import { cuentaDeVista } from "../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Planear mi día: las llamadas se ven, pero no se guarda nada ni se llama al cliente. */
export default async function PaginaVistaLlamadas({ params }: { params: Promise<{ repartidor: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  const { hoy } = diaDelPanel(undefined);
  const ruta = await cargarRuta(createServiceClient(), cuenta, hoy);
  return <PlanearDia delivery={nombre} diaTexto={diaLargo(hoy)} pedidos={ruta.pedidos.filter((p) => p.seccion === "ruta")} ahora={new Date().toISOString()} />;
}
