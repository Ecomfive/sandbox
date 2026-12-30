import { ElegirClave } from "@/components/repartidor/elegir-clave";
import { PlanearDia } from "@/components/repartidor/planear-dia";
import { consultaDia } from "@/components/repartidor/consulta-dia";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { diaLargo } from "@/lib/despacho/panel-repartidor";
import { repartidorConClaveTemporal, requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../dia";

export const dynamic = "force-dynamic";

/** Panel del repartidor › Planear mi día (4 dic 2026, pantalla 7 del prototipo aprobado): las llamadas de hoy a los clientes en ruta. */
export default async function PaginaLlamadas({ searchParams }: { searchParams: Promise<{ ficha?: string }> }) {
  const cuenta = await requireRepartidor({ conClaveTemporal: true });
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  if (await repartidorConClaveTemporal()) return <ElegirClave temporal nombre={nombre} />;
  const { hoy } = diaDelPanel(undefined);
  const supabase = createServiceClient();
  const { ficha, cuenta: deFicha } = await cargarFichas(supabase, cuenta, hoy, (await searchParams).ficha);
  const ruta = await cargarRuta(supabase, deFicha, hoy);
  return <PlanearDia consulta={consultaDia(hoy, hoy, ficha?.courier)} delivery={nombre} diaTexto={diaLargo(hoy)} pedidos={ruta.pedidos.filter((p) => p.seccion === "ruta")} ahora={new Date().toISOString()} />;
}
