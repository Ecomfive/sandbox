import { PaginaRetiros } from "@/components/retiros-bodega/pagina-retiros";
import { requireModulo } from "@/lib/auth";

export const metadata = { title: "Retiros de bodega" };

export const dynamic = "force-dynamic";

/** Inventario despacho › Retiros de bodega (11 dic 2026, migración 1017): despacho ve y descarga las órdenes de retiro que se suben en Comunicación despacho. Solo lectura. */
export default async function RetirosDeBodegaDespachoPage() {
  await requireModulo("despacho-pedir-inventario");
  return <PaginaRetiros puedeSubir={false} />;
}
