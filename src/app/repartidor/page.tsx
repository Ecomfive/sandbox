import { ElegirClave } from "@/components/repartidor/elegir-clave";
import { MiRuta } from "@/components/repartidor/mi-ruta";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { diaLargo, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { repartidorConClaveTemporal, requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { avisosPendientes } from "@/lib/despacho/avisos-repartidor-servidor";
import { diaDelPanel } from "./dia";

export const dynamic = "force-dynamic";

/** Panel del repartidor › Mi ruta de hoy (24 nov 2026, pantalla 1 del prototipo aprobado). */
export default async function PaginaRepartidor({ searchParams }: { searchParams: Promise<{ dia?: string; ficha?: string }> }) {
  const cuenta = await requireRepartidor({ conClaveTemporal: true });
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  if (await repartidorConClaveTemporal()) return <ElegirClave temporal nombre={nombre} />;
  const pedido = await searchParams;
  const { dia, hoy } = diaDelPanel(pedido.dia);
  const supabase = createServiceClient();
  const { fichas, ficha, cuenta: deFicha } = await cargarFichas(supabase, cuenta, dia, pedido.ficha);
  const [ruta, avisos] = await Promise.all([cargarRuta(supabase, deFicha, dia), avisosPendientes(supabase, cuenta.couriers)]);
  if (ruta.faltaMigracion) return <p className="m-4 rounded-lg bg-white p-4 text-sm">Falta correr en Supabase la migración 0362 (panel del repartidor).</p>;
  return <MiRuta key={ficha?.courier} fichas={fichas} ficha={ficha} nombre={nombre} dia={dia} hoy={hoy} diaTexto={diaLargo(dia)} seMarca={puedeMarcar(dia, hoy)} pedidos={ruta.pedidos} resumen={ruta.resumen} avisos={avisos} />;
}
