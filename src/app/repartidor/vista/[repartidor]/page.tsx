import { MiRuta } from "@/components/repartidor/mi-ruta";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { diaLargo, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../../dia";
import { cuentaDeVista } from "./cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Mi ruta: la misma pantalla del delivery, con su ruta real de Envíos Delivery. */
export default async function PaginaVistaRuta({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ dia?: string; ficha?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  const pedido = await searchParams;
  const { dia, hoy } = diaDelPanel(pedido.dia);
  const supabase = createServiceClient();
  const { fichas, ficha, cuenta: deFicha } = await cargarFichas(supabase, cuenta, dia, pedido.ficha ?? cuenta.courier);
  const ruta = await cargarRuta(supabase, deFicha, dia);
  if (ruta.faltaMigracion) return <p className="m-4 rounded-lg bg-white p-4 text-sm">Falta correr en Supabase la migración 0362 (panel del repartidor).</p>;
  return <MiRuta key={ficha?.courier} fichas={fichas} ficha={ficha} nombre={nombre} dia={dia} hoy={hoy} diaTexto={diaLargo(dia)} seMarca={puedeMarcar(dia, hoy)} pedidos={ruta.pedidos} resumen={ruta.resumen} />;
}
