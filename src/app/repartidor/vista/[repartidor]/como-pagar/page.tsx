import { ComoPagar } from "@/components/repartidor/como-pagar";
import { cuentasConQr } from "@/lib/despacho/como-pagar-servidor";
import { leerConsultaComoPagar } from "@/lib/despacho/como-pagar-pagina";
import { createServiceClient } from "@/lib/supabase/server";
import { baseVista, cuentaDeVista } from "../cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración › Cómo pagar: lo mismo que ve el delivery. */
export default async function PaginaVistaComoPagar({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ g?: string; volver?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const { inicial, volver } = leerConsultaComoPagar(await searchParams, baseVista(cuenta.courier));
  return <ComoPagar cuentas={await cuentasConQr(createServiceClient())} inicial={inicial} volver={volver} />;
}
