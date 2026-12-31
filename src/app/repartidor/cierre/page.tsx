import { CierreDia } from "@/components/repartidor/cierre-dia";
import { ElegirClave } from "@/components/repartidor/elegir-clave";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { depositosGuardados } from "@/lib/despacho/depositos-servidor";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { diaLargo, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { repartidorConClaveTemporal, requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { diaDelPanel } from "../dia";

export const dynamic = "force-dynamic";

/** Panel del repartidor › Cierre del día (pantalla 5 del prototipo aprobado). */
export default async function PaginaCierreRepartidor({ searchParams }: { searchParams: Promise<{ dia?: string; ficha?: string }> }) {
  const cuenta = await requireRepartidor({ conClaveTemporal: true });
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  if (await repartidorConClaveTemporal()) return <ElegirClave temporal nombre={nombre} />;
  const pedido = await searchParams;
  const { dia, hoy } = diaDelPanel(pedido.dia);
  const supabase = createServiceClient();
  const { fichas, ficha, cuenta: deFicha } = await cargarFichas(supabase, cuenta, dia, pedido.ficha);
  const ruta = await cargarRuta(supabase, deFicha, dia);
  if (ruta.faltaMigracion) return <p className="m-4 rounded-lg bg-white p-4 text-sm">Falta correr en Supabase la migración 0362 (panel del repartidor).</p>;
  const depositos = await depositosGuardados(supabase, deFicha, dia, ruta.resumen.efectivo.map((e) => e.tienda), ruta.cierre);
  return <CierreDia key={`${ficha?.courier ?? ""}|${dia}`} depositos={depositos} fichas={fichas} ficha={ficha} nombreCompleto={cuenta.nombre} nombre={nombre} dia={dia} hoy={hoy} seEnvia={puedeMarcar(dia, hoy)} diaTexto={diaLargo(dia)} resumen={ruta.resumen} cierre={ruta.cierre} principal={await esEspacioPrincipal()} />;
}
