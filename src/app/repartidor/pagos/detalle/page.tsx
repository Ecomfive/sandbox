import { notFound } from "next/navigation";
import { DetalleSemana } from "@/components/repartidor/detalle-semana";
import { inicioSemanaPago, type ResumenDelivery } from "@/lib/despacho/control-envios";
import { requireRepartidor } from "@/lib/despacho/sesion-repartidor";
import { datosPagos } from "../datos";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Detalle día por día" };

/**
 * App del delivery › Mis pagos › Detalle día por día (25 nov 2026, pantalla 6 del prototipo aprobado): cada día con asignados, entregados, cambios y
 * complementos, fallidos, retiros y lo que suma, y cómo se calcula. `?semana=` es el jueves: una semana mandada (fija) o la en curso (en vivo).
 */
export default async function PaginaDetalleSemana({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const cuenta = await requireRepartidor();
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
