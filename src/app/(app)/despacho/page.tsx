import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { diaEnPanama } from "@/lib/dia-panama";
import { inicioPeriodo } from "@/lib/tienda/datos";
import { cargarPistoleo, DIAS_HISTORIAL } from "@/lib/despacho/pistoleo-datos";
import { Pistoleo } from "./pistoleo";

export const metadata = { title: "Despacho" };
export const dynamic = "force-dynamic";

// Despacho › pistoleo y guías de Servientrega (22 dic 2026, punto 13 del pedido de Reportería de pedidos). Alimenta la Reportería, pero vive aparte.
export default async function DespachoPage() {
  const usuario = await requireModulo("despacho");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas } = await tiendasDeLaPersona(supabase, pais.id, undefined);
  const hoy = diaEnPanama();
  const desde = inicioPeriodo(DIAS_HISTORIAL);
  const lista = tiendas.map((t) => ({ id: t.id, nombre: t.nombre }));
  const { lecturas, faltaMigracion } = await cargarPistoleo(supabase, pais.id, lista, desde);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("despacho");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Despacho" oculto />
      {faltaMigracion && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr la migración 1075 (pistoleo de despacho) en la base.
        </p>
      )}
      {lista.length === 0 ? (
        <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">No hay tiendas de {pais.nombre} que puedas pistolear.</p>
      ) : (
        <Pistoleo tiendas={lista} lecturas={lecturas} hoy={hoy} puedeEscribir={puedeEscribir} />
      )}
    </Pagina>
  );
}
