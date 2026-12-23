import { notFound } from "next/navigation";
import { DetalleSemana } from "@/components/repartidor/detalle-semana";
import { inicioSemanaPago, type ResumenDelivery } from "@/lib/despacho/control-envios";
import { datosPagos } from "../../../../pagos/datos";
import { cuentaDeVista } from "../../cuenta";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const dynamic = "force-dynamic";

/** Vista de demostración › Mis pagos › Detalle día por día. */
export default async function PaginaVistaDetalle({ params, searchParams }: { params: Promise<{ repartidor: string }>; searchParams: Promise<{ semana?: string }> }) {
  const cuenta = await cuentaDeVista(params);
  const pedido = (await searchParams).semana;
  if (typeof pedido !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(pedido)) notFound();
  const jueves = inicioSemanaPago(pedido);
  const datos = await datosPagos(cuenta);
  if (!datos) notFound();
  const mandada = datos.semanas.find((s) => s.semana === jueves)?.detalle;
  const resumen: ResumenDelivery | undefined = mandada ?? (datos.enCurso.jueves === jueves ? datos.enCurso.resumen : datos.porCerrar?.jueves === jueves ? datos.porCerrar.resumen : undefined);
  if (!resumen) notFound();
  return <DetalleSemana principal={await esEspacioPrincipal()} jueves={jueves} resumen={resumen} />;
}
