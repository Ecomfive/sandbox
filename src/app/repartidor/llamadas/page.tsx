import { ElegirClave } from "@/components/repartidor/elegir-clave";
import { PlanearDia } from "@/components/repartidor/planear-dia";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { diaLargo } from "@/lib/despacho/panel-repartidor";
import { repartidorConClaveTemporal, requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../dia";

export const dynamic = "force-dynamic";

/** Panel del repartidor › Planear mi día (4 dic 2026, pantalla 7 del prototipo aprobado): las llamadas de hoy a los clientes en ruta. */
export default async function PaginaLlamadas() {
  const cuenta = await requireRepartidor({ conClaveTemporal: true });
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  if (await repartidorConClaveTemporal()) return <ElegirClave temporal nombre={nombre} />;
  const { hoy } = diaDelPanel(undefined);
  const ruta = await cargarRuta(createServiceClient(), cuenta, hoy);
  return <PlanearDia delivery={nombre} diaTexto={diaLargo(hoy)} pedidos={ruta.pedidos.filter((p) => p.seccion === "ruta")} ahora={new Date().toISOString()} />;
}
