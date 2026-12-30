import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { accionBloqueada, requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { diaEnPanama } from "@/lib/dia-panama";
import { inicioPeriodo } from "@/lib/tienda/datos";
import { cargarPistoleo, cargarPorDesarmar, cargarPorRecoger, DIAS_HISTORIAL } from "@/lib/despacho/pistoleo-datos";
import { PaquetesPorDesarmar } from "@/components/despacho/por-desarmar";
import { Pistoleo } from "./pistoleo";
import { PreguntasReporteria } from "@/components/reporteria/preguntas";
import { observacionesAbiertas } from "@/lib/reporteria/datos";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

export const metadata = { title: "Despacho" };
export const dynamic = "force-dynamic";

// Despacho › pistoleo y guías de Servientrega (22 dic 2026, punto 13 del pedido de Reportería de pedidos). Alimenta la Reportería, pero vive aparte.
export default async function DespachoPage() {
  const usuario = await requireModulo("despacho");
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { tiendas } = await tiendasDeLaPersona(supabase, pais.id, undefined, true);
  const hoy = diaEnPanama();
  const desde = inicioPeriodo(DIAS_HISTORIAL);
  const lista = tiendas.map((t) => ({ id: t.id, nombre: t.nombre }));
  const [{ lecturas, faltaMigracion }, porRecoger] = await Promise.all([cargarPistoleo(supabase, pais.id, lista, desde), cargarPorRecoger(supabase, pais.id, lista)]);
  // Lo que la Reportería le pregunta a Despacho, de estas tiendas.
  const { data: unidades } = await supabase.from("fin_unidades").select("id, nombre").eq("pais_id", pais.id).eq("clase", "tienda");
  const mias = ((unidades ?? []) as { id: string; nombre: string }[]).filter((u) => lista.some((t) => mismaTiendaUnidad(t.nombre, u.nombre)));
  const preguntas = await observacionesAbiertas(supabase, mias.map((u) => u.id), "despacho");
  const porDesarmar = await cargarPorDesarmar(supabase, mias);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("despacho");
  const puede = (accion: string) => !accionBloqueada(usuario, "despacho", accion);
  // Sin las guías, sus datos (cliente, dirección, cobro) no se mandan al navegador.
  const conGuias = puede("guias-servientrega");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoPagina titulo="Despacho" oculto />
      {faltaMigracion && (
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          Falta correr la migración 1075 (pistoleo de despacho) en la base.
        </p>
      )}
      <PreguntasReporteria preguntas={preguntas} puedeResponder={puedeEscribir} conEnlace={usuario.modulos.includes("tienda-pedidos")} siempre />
      <PaquetesPorDesarmar paquetes={porDesarmar} puedeEscribir={puedeEscribir} />
      {lista.length === 0 ? (
        <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">No hay tiendas de {pais.nombre} que puedas pistolear.</p>
      ) : (
        <Pistoleo tiendas={lista} lecturas={conGuias ? lecturas : lecturas.map((l) => ({ ...l, datosGuia: null }))} porRecoger={puede("servientrega-recogio") ? porRecoger : null} hoy={hoy} puedeEscribir={puedeEscribir} conAsignacion={puede("asignacion-servientrega")} conGuias={conGuias} />
      )}
    </Pagina>
  );
}
