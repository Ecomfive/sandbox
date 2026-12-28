import { CierreDia } from "@/components/repartidor/cierre-dia";
import { cargarRuta } from "@/lib/despacho/datos-repartidor";
import { diaLargo, puedeMarcar } from "@/lib/despacho/panel-repartidor";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { diaDelPanel } from "../../../dia";
import { cuentaDeVista } from "../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Cierre del día: lo que tendría que depositar y su pago, sin enviar nada a Soporte. */
export default async function PaginaVistaCierre({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ dia?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const nombre = cuenta.nombre.split(/\s+/)[0] || cuenta.nombre;
  const { dia, hoy } = diaDelPanel((await searchParams).dia);
  const ruta = await cargarRuta(createServiceClient(), cuenta, dia);
  if (ruta.faltaMigracion) return <p className="m-4 rounded-lg bg-white p-4 text-sm">Falta correr en Supabase la migración 0362 (panel del repartidor).</p>;
  return <CierreDia nombreCompleto={cuenta.nombre} nombre={nombre} dia={dia} hoy={hoy} seEnvia={puedeMarcar(dia, hoy)} diaTexto={diaLargo(dia)} resumen={ruta.resumen} cierre={ruta.cierre} principal={await esEspacioPrincipal()} />;
}
