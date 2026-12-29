import { TableroReprogramados } from "@/components/despacho/tablero-reprogramados";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { rangoDespacho } from "@/lib/despacho/datos";
import { cargarReprogramados } from "@/lib/despacho/reprogramados-servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { repartidoresAsignables } from "../asignacion-actions";

export const metadata = { title: "Reprogramados" };
export const dynamic = "force-dynamic";

/**
 * Envíos Delivery › Reprogramados (29 dic 2026, pedido de María José, pantalla 3): los pedidos que volvieron con fecha nueva («Reprogramó») o fuera de
 * ruta, por fecha como el estante. Despacho los saca a ruta con un delivery sin volver a pistolearlos; quedan en Realizados con quién salieron y cómo
 * terminaron. Migración 1251.
 */
export default async function ReprogramadosPage() {
  const usuario = await requireModulo("despacho-ciudad");
  const { hoy } = rangoDespacho(1);
  const supabase = createServiceClient();
  const [{ porSalir, realizados, faltaMigracion }, repartidores] = await Promise.all([cargarReprogramados(supabase, hoy), repartidoresAsignables()]);
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Reprogramados" oculto>
        Los pedidos que el cliente pidió para otro día o que quedaron fuera de ruta, por fecha. Márcalos, elige con quién se van y sácalos a ruta.
      </EncabezadoPagina>
      {faltaMigracion ? (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr en Supabase la migración 1251 (Reprogramados).
        </p>
      ) : (
        <TableroReprogramados porSalir={porSalir} realizados={realizados} hoy={hoy} repartidores={repartidores} puedeEscribir={!usuario.modulosSoloLectura.includes("despacho-ciudad")} />
      )}
    </Pagina>
  );
}
