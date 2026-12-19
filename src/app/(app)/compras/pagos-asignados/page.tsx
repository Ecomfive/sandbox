import { ContadorPestana } from "@/components/migas/contador-pestana";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requirePestana } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarPanelPagos } from "./datos";
import { VistaPagos } from "./vista-pagos";

export const metadata = { title: "Pagos asignados · Compras" };

export const dynamic = "force-dynamic";

/**
 * Compras › Pagos asignados (5 dic 2026, pedido de Hernán). Francis cubre los pagos a proveedores de varias formas y en cada compra elige «Quién paga» el primer y el segundo pago; lo asignado a
 * Finanzas sale aquí (PA María José, MX Andreina, CR Yanixia desde el 9 dic 2026), en una lista y no compra por compra: «Primeros pagos» y «Mercancía recibida» (el segundo pago, cuando la
 * compra ya está en bodega). Cada una lo marca pagado ella misma. No cambia la etapa ni «Pagado a Proveedor» de la compra: eso sigue en Compras y en Llegadas.
 */
export default async function PagosAsignadosPage() {
  const usuario = await requirePestana("compras", "pagos-asignados");
  const panel = await cargarPanelPagos(createServiceClient(), usuario);
  return (
    <Pagina ancho="media" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Pagos asignados" oculto />
      <ContadorPestana href="/compras/pagos-asignados" cantidad={[...panel.primeros, ...panel.recibida].filter((f) => !f.soloVer).length} />
      {panel.sinMigracion ? (
        <p className="m-0 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">Para usar Pagos asignados falta correr la migración 1005 en Supabase.</p>
      ) : (
        <VistaPagos panel={panel} />
      )}
    </Pagina>
  );
}
