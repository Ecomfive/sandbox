import { CierreDia } from "@/components/repartidor/cierre-dia";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { depositosGuardados } from "@/lib/despacho/depositos-servidor";
import { cargarFichas } from "@/lib/despacho/fichas-cuenta-servidor";
import { diaLargo, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../../../dia";
import { cuentaDeVista } from "../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Cierre del día: lo que tendría que depositar y su pago, sin enviar nada a Soporte. */
export default async function PaginaVistaCierre({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ dia?: string; ficha?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  const pedido = await searchParams;
  const { dia, hoy } = diaDelPanel(pedido.dia);
  const supabase = createServiceClient();
  const { fichas, ficha, cuenta: deFicha } = await cargarFichas(supabase, cuenta, dia, pedido.ficha ?? cuenta.courier);
  const ruta = await cargarRuta(supabase, deFicha, dia);
  if (ruta.faltaMigracion) return <p className="m-4 rounded-lg bg-white p-4 text-sm">Falta correr en Supabase la migración 0362 (panel del repartidor).</p>;
  const depositos = await depositosGuardados(supabase, deFicha, dia, ruta.resumen.efectivo.map((e) => e.tienda), ruta.cierre);
  return <CierreDia key={`${ficha?.courier ?? ""}|${dia}`} depositos={depositos} fichas={fichas} ficha={ficha} nombreCompleto={cuenta.nombre} nombre={nombre} dia={dia} hoy={hoy} seEnvia={puedeMarcar(dia, hoy)} diaTexto={diaLargo(dia)} resumen={ruta.resumen} cierre={ruta.cierre} principal={await esEspacioPrincipal()} />;
}
