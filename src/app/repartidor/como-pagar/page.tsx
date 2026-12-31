import { ComoPagar } from "@/components/repartidor/como-pagar";
import { cuentasConQr, usaMiposDe } from "@/lib/despacho/como-pagar-servidor";
import { leerConsultaComoPagar } from "@/lib/despacho/como-pagar-pagina";
import { requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cómo pagar" };

/** App del delivery › Cómo pagar (28 dic 2026, pedido de María José): el QR de Yappy y la cuenta de cada tienda, para mostrárselos al cliente. */
export default async function PaginaComoPagar({ searchParams }: { searchParams: Promise<{ g?: string; t?: string; volver?: string }> }) {
  const cuenta = await requireRepartidor();
  const supabase = createServiceClient();
  const { delPedido, volver } = leerConsultaComoPagar(await searchParams, "/repartidor");
  const [cuentas, puntoVenta] = await Promise.all([cuentasConQr(supabase), usaMiposDe(supabase, cuenta.courier)]);
  return <ComoPagar cuentas={cuentas} puntoVenta={puntoVenta} delPedido={delPedido} volver={volver} />;
}
