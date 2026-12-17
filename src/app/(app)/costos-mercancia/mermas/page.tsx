import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { EstadoVacioAF4 } from "@/components/af4/estado-af4";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { cargarMermas } from "@/lib/finanzas/cargar-mermas";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { Mermas } from "./mermas";

export const metadata = { title: "Mermas y reclamos" };

export const dynamic = "force-dynamic";

/**
 * Costos de producto › Mermas y reclamos (migración 1035; regla de costeo del 16 dic 2026). Lo que anotaron Recepción y
 * Defectuosos, con su costo: el sistema marca cada caso como merma o reclamo según los mínimos de la regla, Compras anota
 * en qué quedó cada reclamo y Administración aprueba las mermas y las pasa al libro. Solo para quien abre Costos de
 * producto, ve toda la empresa y tiene Panamá: bodega y despacho no ven costos.
 */
export default async function MermasPage() {
  const usuario = await requireModulo("costos-mercancia");
  const limitado = !puedeVerPais(usuario.paisesPermitidos, "PA") || !!(await cargarTiendasPermitidas());
  const r = limitado ? { error: "Las mermas son de Panamá y de toda la empresa: tu usuario no las puede ver." } : await cargarMermas(createServiceClient(), { conPruebas: true });
  if ("error" in r) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Mermas y reclamos" imprimir={false} />
        <EstadoVacioAF4 titulo="No se pueden mostrar las mermas">{r.error}</EstadoVacioAF4>
      </Pagina>
    );
  }
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Mermas y reclamos" imprimir={false} />
      <Mermas casos={r.casos} puedeEscribir={!usuario.modulosSoloLectura.includes("costos-mercancia")} puedeLibro={usuario.modulos.includes("libro-movimientos") && !usuario.modulosSoloLectura.includes("libro-movimientos")} />
    </Pagina>
  );
}
