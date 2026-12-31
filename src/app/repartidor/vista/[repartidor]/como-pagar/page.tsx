import { ComoPagar } from "@/components/repartidor/como-pagar";
import { cuentasConQr, usaMiposDe } from "@/lib/despacho/como-pagar-servidor";
import { leerConsultaComoPagar } from "@/lib/despacho/como-pagar-pagina";
import { createServiceClient } from "@/lib/supabase/server";
import { modoAdelanto } from "@/lib/despacho/adelanto-delivery-servidor";
import { adelantoActivoPara } from "@/lib/despacho/pago-adelanto";
import { esCuentaPrueba } from "@/lib/despacho/practica";
import { baseVista, cuentaDeVista } from "../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Cómo pagar: lo mismo que ve el delivery. */
export default async function PaginaVistaComoPagar({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ g?: string; t?: string; volver?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const { delPedido, volver } = leerConsultaComoPagar(await searchParams, baseVista(cuenta.courier));
  const supabase = createServiceClient();
  const [cuentas, puntoVenta] = await Promise.all([cuentasConQr(supabase), usaMiposDe(supabase, cuenta.courier)]);
  const reglasAdelanto = adelantoActivoPara(await modoAdelanto(supabase), esCuentaPrueba(cuenta));
  return <ComoPagar cuentas={cuentas} puntoVenta={puntoVenta} delPedido={delPedido} volver={volver} reglasAdelanto={reglasAdelanto} />;
}
